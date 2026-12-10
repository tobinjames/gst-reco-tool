// Books against 2B before matching: totals of both sides, the difference, the split by supplier (joined by GSTIN, by name, or one
// side only), a month filter, and the split by ledger account for books built from a ledger dump. The totals equal the sums of the
// rows, and the screen shows them with the design system's amount rules.
import assert from 'node:assert/strict';
import { purchasesSection } from '../src/app/purchases/section';
import { summaryPanel } from '../src/app/purchases/summary';
import { newCase } from '../src/case/commands';
import { purchasesFromGl } from '../src/engine/books/glpurchases';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { process2b } from '../src/engine/parse/gstr2b';
import { purchaseRows } from '../src/engine/parse/regrows';
import { row } from '../src/engine/annual/build/shared';
import { derivePurchases } from '../src/engine/purchases/section';
import { summarise } from '../src/engine/purchases/summary';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register')!;
const books = (await purchaseRows(reg.name, reg.bytes!, fy)).rows;
const rows2b = process2b(
  files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  [],
).rows.map(row);

const s = summarise(books, rows2b);
const sum = (rs: unknown[][], i: number) =>
  Math.round(rs.reduce((a: number, r) => a + (typeof r[i] === 'number' ? (r[i] as number) : 0), 0) * 100) / 100;
assert.equal(s.books.docs, books.length);
assert.equal(s.books.taxable, sum(books, 12));
assert.equal(s.books.igst, sum(books, 15));
assert.equal(s.twoB.docs, rows2b.length);
assert.equal(s.twoB.taxable, sum(rows2b, 1));
assert.equal(s.twoB.cgst, sum(rows2b, 2));
assert.equal(s.diff.taxable, Math.round((s.books.taxable - s.twoB.taxable) * 100) / 100);
// the supplier rows add up to the totals
for (const k of ['taxable', 'cgst', 'sgst', 'igst'] as const) {
  assert.equal(
    Math.round(s.suppliers.reduce((a, x) => a + x.books[k], 0) * 100) / 100,
    s.books[k],
    `suppliers add up: books ${k}`,
  );
  assert.equal(Math.round(s.suppliers.reduce((a, x) => a + x.twoB[k], 0) * 100) / 100, s.twoB[k], `suppliers add up: 2B ${k}`);
}
assert.ok(
  s.suppliers.some(x => x.join === 'GSTIN'),
  'suppliers on both sides are joined by GSTIN',
);
assert.ok(s.months.length >= 2);
// one month
const m = s.months[0];
const sm = summarise(books, rows2b, { month: m });
assert.ok(sm.books.docs < s.books.docs && sm.twoB.docs < s.twoB.docs, 'a month holds part of the year');
assert.equal(summarise(books, rows2b, { month: 'nonsense' }).books.docs, 0);
// a supplier without GSTIN in the books and the same name in 2B is one supplier
const b2 = books.map(r => r.slice());
const target = b2.find(r => r[3])!;
const tName = String(target[2]);
target[3] = '';
const s2 = summarise(b2, rows2b);
assert.ok(
  s2.suppliers.filter(x => x.name === tName).length <= 1 || s2.suppliers.some(x => x.join === 'Name'),
  'same name, no GSTIN: put together by name',
);

// from a ledger dump: split by ledger account
const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
const L: [string, string, string, string, string, string, number][] = [
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Professional Fees', -6000],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Office Expenses', -4000],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'CGST Receivable', -900],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'SGST Receivable', -900],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Alpha Services', 11800],
];
const gl = purchasesFromGl([parseBooks('gl.csv', [H, ...L.map(l => [...l, ''])])], fy);
const sg = summarise(gl.rows, [], { gl });
assert.deepEqual(
  sg.ledgers?.map(l => [l.account, l.taxable, l.tax]),
  [
    ['Professional Fees', 6000, 1080],
    ['Office Expenses', 4000, 720],
  ],
);
assert.equal(
  sg.ledgers!.reduce((a, l) => a + l.tax, 0),
  sg.books.cgst + sg.books.sgst,
);

// through the section and onto the screen
const c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.22', 'tobin', '2026-12-10T10:00:00Z');
const res = derivePurchases(purchasesSection.inputs(c, { bookRows: books, rows2b }));
assert.equal(res.summaries[''].books.docs, books.length);
assert.ok(res.summaries[m]);
const html = summaryPanel(res, '');
assert.ok(html.includes('Books and GSTR-2B at a glance') && html.includes('id="sumSuppliers"') && html.includes('Amount (₹)'));
assert.ok(html.includes('Total tax'));
assert.ok(!html.includes('sumLedgers'), 'no ledger split for a register');
assert.ok(summaryPanel(res, m).includes(m));
console.log(`purchases-summary: totals, suppliers (${s.suppliers.length}), months, ledger split, screen OK`);
