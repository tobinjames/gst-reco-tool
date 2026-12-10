// Parity: the GST ledger flow workbook built from the case on the bundled demo company has the same sheets as the golden snapshot of
// today's GST ledger flow tab; and a line change made in the case reaches the workbook.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDecision, newCase } from '../src/case/commands';
import { flowWorkbookFromCase } from '../src/app/review/flow';
import { ledgersSection, type LedgersParsed } from '../src/app/ledgers/section';
import { row } from '../src/engine/annual/build/shared';
import { process2b } from '../src/engine/parse/gstr2b';
import { run, lineSig } from '../src/engine/ledgers/engine';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { dumpBook, freezeClock, plain } from './golden/dump';
import { classifyDir } from './helpers';

freezeClock();
const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/flow/', import.meta.url).pathname);
const parsed: LedgersParsed = {
  // the golden run reads the credit, cash and liability ledgers in that order; the line references in the workbook follow file order
  portal: ['demo_credit_ledger.csv', 'demo_cash_ledger.csv', 'demo_liability_register.csv'].map(n => {
    const f = files.find(x => x.name === n)!;
    return { file: f.name, ledger: f.portal! };
  }),
  books: files.filter(f => f.kind === 'Books ledger' && f.books).map(f => f.books!),
  threeB: [],
};
const raw2b = process2b(
  files.filter(f => f.kind === 'GSTR-2B' && f.json).map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  [],
).rows.map(row);
const gstin = files.find(f => f.gstin)?.gstin ?? '';
const used = files
  .filter(f => ['Portal ledger', 'Books ledger', 'GSTR-3B'].includes(f.kind))
  .map(f => ({ name: f.name, kind: f.kind, note: f.note || '' }));
const extras = { raw2b, files: used, builtAt: '09-12-2026 10:00' };

let c = newCase({ gstin, fy }, '0.21', 'tobin', T);
const inp = () => ledgersSection.inputs(c, parsed);
const mine = await flowWorkbookFromCase(c, inp(), extras);
const gold = JSON.parse(readFileSync(new URL('./golden/snapshots/flow-demo.json', import.meta.url), 'utf8')) as {
  workbook: { sheets: unknown };
};
assert.deepEqual(plain((await dumpBook(mine.bytes)).sheets), gold.workbook.sheets, 'same sheets as the GST ledger flow tab');
assert.match(mine.name, /^GST_Flow_.*\.xlsx$/);

// a line change made in the case changes the workbook
const e = run(inp()).books.find(x => x.block && !x.rule.startsWith('tax head'))!;
const to = e.bucket === 'itc_reversed' ? 'itc_availed' : 'itc_reversed';
const keys = (await import('../src/engine/ledgers/linekey')).lineKeys(parsed.books).keyOf;
c = setDecision(
  c,
  { section: 'ledgers', kind: 'line-change', key: keys.get(e.id)! },
  { bucket: to, sig: lineSig(e.line) },
  'tobin',
  T,
);
const changed = await flowWorkbookFromCase(c, inp(), extras);
assert.notDeepEqual(plain((await dumpBook(changed.bytes)).sheets), gold.workbook.sheets, 'the change reaches the workbook');
console.log('review-flow ok');
