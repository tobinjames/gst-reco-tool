// Parity: the Annual return section, reading the case, gives the same GSTR-9 workbook figures as today's Annual return tab on the
// golden synthetic company: the counts and summary of the build, and the summary the tab shows (read with the tool's own formula reader).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { annualSection, type AnnualParsed } from '../src/app/annual/section';
import { addFiles, decide, newCase } from '../src/case/commands';
import { generate9 } from '../src/engine/annual/gen9';
import { jsonName, jsonPanel } from '../src/app/annual/json';
import { createAsyncCache } from '../src/case/section';
import { annualExceptions, annualHash, annualItems, annualSummary, deriveAnnual } from '../src/engine/annual/section';
import { classifyDir, readRegisters } from './helpers';

const T = '2026-12-09T10:00:00Z';
const dir = new URL('./cases/annual-synthetic/', import.meta.url).pathname;
const def = JSON.parse(readFileSync(dir + 'case.json', 'utf8')) as { fy: string; gstin?: string };
const { files, regs } = await readRegisters(await classifyDir(dir), { mode: 'annual', fy: def.fy });
const template = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
const parsed: AnnualParsed = {
  files: files.filter(f => f.kind !== 'Register'),
  purchases: regs.purchases ?? [],
  sales: regs.sales ?? [],
  template,
};

let c = newCase({ gstin: def.gstin ?? '27AAACD0000A1Z9', fy: def.fy }, '0.21', 'tobin', T);
const inp = annualSection.inputs(c, parsed);
const r = await deriveAnnual({ ...inp, legalName: '' });

// the old tab's result, as the golden snapshot holds it
const snap = JSON.parse(readFileSync(new URL('./golden/snapshots/annual-synthetic.json', import.meta.url), 'utf8')) as {
  counts: unknown;
  summary: unknown;
  summaryOnScreen: unknown;
};
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
assert.deepEqual(plain(r.build.counts), snap.counts, 'same counts as the Annual return tab');
assert.deepEqual(plain(r.build.summary), snap.summary, 'same build summary');
assert.deepEqual(plain(r.dash), snap.summaryOnScreen, 'same summary on screen');

// the GSTR-9 JSON from the workbook as built (formulas not calculated yet) is the golden gstr9Json: same function, same file
const g = await generate9(r.bytes, template);
const goldJson = (
  snap as unknown as { gstr9Json: { gstin: string; fy: string; messages: string[]; lines: unknown; text: string } }
).gstr9Json;
assert.deepEqual(
  { gstin: g.gstin, fy: g.fy, messages: g.msgs.map(m => `${m.level}: ${m.msg}`), lines: plain(g.lines) as unknown, text: g.text },
  goldJson,
  'same JSON result as the Annual return tab',
);
// errors block the download: an uncalculated workbook has none to offer
const blocked = jsonPanel(g);
assert.equal(blocked.download, null);
assert.match(blocked.html, /no calculated value/);

// summary, exceptions, items agree with it
const sum = annualSummary(r);
assert.equal(sum.find(f => f.id === 'ok')!.value, r.dash.ok);
const tbl = annualItems(r);
assert.equal(tbl.rows.length, r.dash.rows.length + r.dash.issues.length);
for (const e of annualExceptions(r))
  assert.equal(tbl.rows.filter(x => e.drill.status!.includes(x.status)).length, e.count, 'an exception drills to its rows');

// it reads the other sections' decisions from the case: its inputs change, and so does the hash that decides a re-run
const bo = decide(c, { section: 'purchases', kind: 'ineligible', key: 'B|27AAACX1111B1Z5|DM101' }, 'tobin', T);
assert.notEqual(annualHash(annualSection.inputs(bo, parsed)), annualHash(inp));
assert.equal(annualHash(annualSection.inputs(c, parsed)), annualHash(inp), 'same case, same hash');
const sale = decide(c, { section: 'sales', kind: 'keep-apart', key: 'B|I|X1' }, 'tobin', T);
assert.notEqual(annualHash(annualSection.inputs(sale, parsed)), annualHash(inp));

// the async cache runs the build once for equal inputs
let runs = 0;
const cache = createAsyncCache(annualHash, async (i: typeof inp) => (runs++, deriveAnnual(i)));
const a = cache.get(inp);
const b = cache.get(annualSection.inputs(c, parsed));
assert.equal(b.hit, true);
await Promise.all([a.r, b.r]);
assert.equal(runs, 1);
assert.equal(cache.stale(annualSection.inputs(bo, parsed)), true);

// needs and status
assert.ok(annualSection.needs(c).some(n => n.what === 'Sales register'));
c = addFiles(
  c,
  [{ name: 'p.xlsx', kind: 'Register', source: 'purchase-register', periods: [], hash: 'p', where: 'folder' }],
  'tobin',
  T,
);
assert.equal(annualSection.status(null, c, false).state, 'missing-files');
// the real workflow: the workbook opened and saved in a spreadsheet program, then the JSON is offered (LibreOffice stands in for Excel)
if (existsSync('/usr/bin/soffice')) {
  const d = mkdtempSync(join(tmpdir(), 'jjannual-'));
  writeFileSync(join(d, 'in.xlsx'), r.bytes);
  const res = spawnSync('soffice', ['--headless', '--convert-to', 'xlsx', '--outdir', join(d, 'out'), join(d, 'in.xlsx')], {
    encoding: 'utf8',
    timeout: 180000,
  });
  if (res.status === 0 && existsSync(join(d, 'out', 'in.xlsx'))) {
    const saved = await generate9(new Uint8Array(readFileSync(join(d, 'out', 'in.xlsx'))), template);
    const p = jsonPanel(saved);
    console.log(
      `  after a recalculation: ${saved.lines.length} entries, messages: ${saved.msgs.map(m => m.level).join(',') || 'none'}`,
    );
    assert.ok(saved.lines.length > 0, 'a calculated workbook gives entries');
    assert.equal(
      p.download === null,
      saved.msgs.some(m => m.level === 'error'),
    );
    if (p.download) assert.equal(p.download.name, jsonName(saved));
  } else console.log('LibreOffice conversion not available, skipped the recalculation check');
}
console.log(`  annual parity: ${r.dash.rows.length} rows, ${r.dash.issues.length} issues, ok ${r.dash.ok}`);
