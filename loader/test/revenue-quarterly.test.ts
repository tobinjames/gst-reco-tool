// Quarterly (QRMP) filer in the Revenue reconciliation: comparison periods are quarters. Same demo company as revenue.test.ts.
// Run: npx tsx test/revenue-quarterly.test.ts (or npm test for all)
// (header of revenue.test.ts follows) Revenue reconciliation on the synthetic demo company (test/fixtures/revenue, made by make_revenue_fixtures.py):
// sales register route and GL dump route, both statements, user reasons, B2CS months, workbook formulas and read-back.
// Run: npx tsx test/revenue.test.ts (or npm test for all)
import { readFileSync, readdirSync } from 'fs';
import assert from 'assert/strict';
import { SALES_FIELDS, detectHeader, guessMappingFull, normalise, readTable } from '../src/register';
import { processGstr1 } from '../src/gstr1';
import { parseBooks } from '../src/flow/books';
import type { ThreeB } from '../src/gstr3b';
import { RevResult, emptyUser, runRevenue } from '../src/revenue/engine';
import { glDocs, guessRevenue } from '../src/revenue/ledgers';
import {
  applyCustomerAliases,
  customerSuggestions,
  customersFromG1,
  parseCustomerList,
  resolveCustomers,
} from '../src/revenue/customers';
import { nameKey } from '../src/suppliers';
import { classify } from '../src/build';
import { ITEMS_SHEET, readItemsSheet, revenueWorkbook } from '../src/revenue/workbook';
import { Reader } from '../src/xlsx';
import { readRows } from '../src/integrity';

const dir = new URL('./fixtures/revenue/', import.meta.url);
const fx = (f: string) => new Uint8Array(readFileSync(new URL(f, dir)));
const FY = '2025-26';

// ---- inputs
const g1Files = readdirSync(dir)
  .filter(f => f.startsWith('demo_rev_gstr1_'))
  .map(f => ({ name: f, json: JSON.parse(readFileSync(new URL(f, dir), 'utf8')) }));
const g1 = processGstr1(g1Files, FY, '2026-27', []).rows;
const tbJson = JSON.parse(readFileSync(new URL('demo_rev_3b.json', dir), 'utf8'));
const threeB: ThreeB[] = Object.entries(tbJson).map(([period, rows]: [string, any]) => ({
  gstin: '32AAACJ1234K1Z5',
  legalName: 'DEMO',
  year: FY,
  month: '',
  period,
  arn: '',
  arnDate: '',
  rows: Object.entries(rows).map(([key, v]: [string, any]) => ({
    key,
    amt: [v[0], v[2], v[3], v[1], v[4]],
    info: [FY, period, '', key, 'demo'],
  })),
  pay: [],
  problems: [],
}));
const sh = (await readTable('demo_rev_sales_register.xlsx', fx('demo_rev_sales_register.xlsx')))[0];
const hdr = detectHeader(sh.rows, SALES_FIELDS);
const map = guessMappingFull(sh.rows, hdr, SALES_FIELDS);
const reg = normalise('sales', sh.rows, hdr, map, { noGstinZeroTax: 'EXEMPT' } as any, FY).rows;
assert.ok(reg.length > 40, 'register read');

const run = (tb: ThreeB[]) => runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB: tb, user: emptyUser() });
const monthly = run(threeB);
assert.equal(monthly.quarterly, false);
assert.equal(monthly.periods.length, 12);
assert.equal(monthly.periods[0].label, 'Apr-25');

const qOnly = threeB.filter(t => ['062025', '092025', '122025', '032026'].includes(t.period));
const q = run(qOnly);
assert.equal(q.quarterly, true);
assert.deepEqual(
  q.periods.map(p => p.label),
  ['Apr-Jun 25', 'Jul-Sep 25', 'Oct-Dec 25', 'Jan-Mar 26'],
);
assert.deepEqual(q.periods[0].yms, ['2025-04', '2025-05', '2025-06']);
// quarters add up to the months, nothing is lost or split differently
for (const k of [0, 1] as const) {
  assert.ok(Math.abs(q.periods.reduce((a, p) => a + p.books[k], 0) - q.months.reduce((a, m) => a + m.books[k], 0)) < 0.02);
  assert.ok(Math.abs(q.periods.reduce((a, p) => a + p.g1[k], 0) - q.months.reduce((a, m) => a + m.g1[k], 0)) < 0.02);
}
// every quarter has its 3B, so GSTR-1 of the two other months of a quarter is not dropped as "no 3B loaded"
assert.ok(!q.st2.some(l => l.code === 'notb'), 'no month dropped for a quarterly filer');
assert.ok(q.st2.find(l => l.kind === 'end')!.label.includes('4 quarter(s)'));
// the same 3B months read as a monthly filer's would drop the other months' GSTR-1: the old behaviour for monthly clients is kept
assert.equal(q.months.length, monthly.months.length);
// a single quarter-end 3B is not enough to call a filer quarterly, unless its PDF said so
assert.equal(run(qOnly.slice(0, 1)).quarterly, false);
assert.equal(run([{ ...qOnly[0], quarterly: true }]).quarterly, true);
console.log('revenue-quarterly ok');
