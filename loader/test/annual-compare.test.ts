// The Annual return fills its Revenue_Compare sheet from the same sales statements as the Sales screen (the old tab only did after
// the Revenue tab had been run). Everything else the build gives stays as the golden snapshot has it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newCase, setDecision } from '../src/case/commands';
import { annualSection, upstreamNote, type AnnualParsed } from '../src/app/annual/section';
import { processGstr1, type G1File } from '../src/engine/parse/gstr1';
import { deriveAnnual } from '../src/engine/annual/section';
import { deriveStatement, revenueCompare } from '../src/engine/sales/section';
import { fyShift } from '../src/lib/util';
import { plain } from './golden/dump';
import { classifyDir, readRegisters } from './helpers';
import { salesSection } from '../src/app/sales/section';

const T = '2026-12-09T10:00:00Z';
const dir = new URL('./cases/annual-synthetic/', import.meta.url).pathname;
const def = JSON.parse(readFileSync(dir + 'case.json', 'utf8')) as { fy: string; gstin?: string };
const { files, regs } = await readRegisters(await classifyDir(dir), { mode: 'annual', fy: def.fy });
const template = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
const gst1 = files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json as G1File['json'] }));
const g1 = processGstr1(gst1, def.fy, fyShift(def.fy, 1), []).rows;
const parsed: AnnualParsed = {
  files: files.filter(f => f.kind !== 'Register'),
  purchases: regs.purchases ?? [],
  sales: regs.sales ?? [],
  template,
  g1,
  threeB: files.filter(f => f.kind === 'GSTR-3B' && f.threeB).map(f => f.threeB!),
};
let c = newCase({ gstin: def.gstin ?? '27AAACD0000A1Z9', fy: def.fy }, '0.21', 'tobin', T);
const inp = annualSection.inputs(c, parsed);
assert.ok(inp.revenue, 'the Annual return carries what the statements need');
const r = await deriveAnnual({ ...inp, legalName: '' });
const snap = JSON.parse(readFileSync(new URL('./golden/snapshots/annual-synthetic.json', import.meta.url), 'utf8')) as {
  counts: unknown;
  summary: unknown;
};
assert.deepEqual(plain(r.build.counts), snap.counts, 'same counts as the Annual return tab');
assert.deepEqual(plain(r.build.summary), snap.summary, 'same build summary');

// the sheet is the Sales screen's statements, one row per compared document
const st = deriveStatement(
  salesSection.inputs(c, { bookRows: parsed.sales as never, rows1: [], g1, threeB: parsed.threeB }),
).statement!;
const cmp = revenueCompare(st);
assert.ok(cmp.rows.length > 0);
assert.ok(
  cmp.rows.every(x => x.length === 22),
  'a row has the 22 columns of the sheet',
);
const { dumpBook } = await import('./golden/dump');
const sheet = (plain((await dumpBook(r.bytes)).sheets) as Record<string, string[]>).Revenue_Compare;
assert.ok(sheet.length >= cmp.rows.length, 'the sheet holds the compared documents');

// a reason chosen on the Sales screen reaches the sheet
const item = st.items.find(i => i.reason === 'NOT_REPORTED') ?? st.items[0];
c = setDecision(c, { section: 'sales', kind: 'reason', key: item.id }, { r: 'CANCELLED', note: 'by hand' }, 'tobin', T);
const r2 = await deriveAnnual({ ...annualSection.inputs(c, parsed), legalName: '' });
const sheet2 = (plain((await dumpBook(r2.bytes)).sheets) as Record<string, string[]>).Revenue_Compare;
assert.notDeepEqual(sheet2, sheet, 'the reason is on the Revenue_Compare sheet');
console.log('annual-compare ok');

// the status says when the sections the return is worked from have not been reviewed
{
  const { markReviewed } = await import('../src/case/commands');
  let k = newCase({ gstin: '27AAACD0000A1Z9', fy: def.fy }, '0.21', 'tobin', T);
  const text = () => upstreamNote(k);
  assert.match(text(), /Not yet reviewed: Purchases, Sales, GST ledgers\./);
  for (const s of ['purchases', 'sales', 'ledgers'] as const) k = markReviewed(k, s, undefined, true, 'tobin', T);
  assert.doesNotMatch(text(), /Not yet reviewed/);
}
