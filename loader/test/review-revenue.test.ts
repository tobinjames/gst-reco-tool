// Parity: the Revenue reconciliation workbook built from the case on the bundled revenue demo company has the same sheets as the golden
// snapshot of today's Revenue reco tab; a reason chosen in the case reaches the workbook.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDecision, newCase } from '../src/case/commands';
import { revenueWorkbookFromCase } from '../src/app/review/revenue';
import { salesSection, type SalesParsed } from '../src/app/sales/section';
import { row } from '../src/engine/annual/build/shared';
import { processGstr1, type G1File } from '../src/engine/parse/gstr1';
import { salesRows } from '../src/engine/parse/regrows';
import { deriveSales } from '../src/engine/sales/section';
import { fyShift } from '../src/lib/util';
import { dumpBook, freezeClock, plain } from './golden/dump';
import { classifyDir } from './helpers';

freezeClock();
const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/revenue/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register' && /sales/i.test(f.name))!;
const books = await salesRows(reg.name, reg.bytes!, fy);
const g1 = processGstr1(
  files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json as G1File['json'] })),
  fy,
  fyShift(fy, 1),
  [],
).rows;
const parsed: SalesParsed = {
  bookRows: books.rows,
  rows1: g1.map(row),
  g1,
  threeB: [],
  customerList: files.find(f => f.kind === 'Customer list')?.customers,
};
const used = files.filter(f => f.kind !== 'Unknown').map(f => ({ name: f.name, kind: f.kind, note: f.note || '' }));
const extras = { files: used, builtAt: '09-12-2026 10:00' };
let c = newCase({ gstin: '32AAACJ1234K1Z5', fy }, '0.21', 'tobin', T);
c = { ...c, client: { ...c.client, name: 'DEMO' } };
const build = async () => {
  const inp = salesSection.inputs(c, parsed);
  return revenueWorkbookFromCase(c, inp, deriveSales(inp), extras);
};
const gold = JSON.parse(readFileSync(new URL('./golden/snapshots/revenue-demo.json', import.meta.url), 'utf8')) as {
  workbook: { sheets: unknown };
};
const mine = await build();
assert.deepEqual(plain((await dumpBook(mine.bytes)).sheets), gold.workbook.sheets, 'same sheets as the Revenue reco tab');
assert.match(mine.name, /^Revenue_Reco_.*\.xlsx$/);

const open = deriveSales(salesSection.inputs(c, parsed)).statement!.items.find(i => i.reason === 'NOT_REPORTED')!;
c = setDecision(c, { section: 'sales', kind: 'reason', key: open.id }, { r: 'CANCELLED', note: 'cancelled' }, 'tobin', T);
assert.notDeepEqual(
  plain((await dumpBook((await build()).bytes)).sheets),
  gold.workbook.sheets,
  'the reason reaches the workbook',
);
console.log('review-revenue ok');
