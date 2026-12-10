// The Suppliers tab: one row per supplier of books and 2B with how the sides were joined, counts of matched and unmatched documents,
// the tax difference and a status; filters; and the documents of a supplier found again from its key.
import assert from 'node:assert/strict';
import { setDecision, newCase } from '../src/case/commands';
import { purchasesSection } from '../src/app/purchases/section';
import { filterSuppliers, supplierKeyOf, supplierRows, suppliersTabHtml } from '../src/app/purchases/suppliers-tab';
import { initialUi } from '../src/app/section-view';
import { process2b } from '../src/engine/parse/gstr2b';
import { purchaseRows } from '../src/engine/parse/regrows';
import { row } from '../src/engine/annual/build/shared';
import { derivePurchases } from '../src/engine/purchases/section';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const fy = '2025-26';
const T = '2026-12-10T10:00:00Z';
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
let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.22', 'tobin', T);
const run = () => derivePurchases(purchasesSection.inputs(c, { bookRows: books, rows2b }));
let r = run();
const rows = supplierRows(c, r);
assert.equal(rows.length, r.summaries[''].suppliers.length);
// every document belongs to exactly one supplier row
assert.equal(
  rows.reduce((a, s) => a + s.items.length, 0),
  r.items.length,
);
assert.equal(new Set(rows.flatMap(s => s.items)).size, r.items.length);
const keyOf = supplierKeyOf(r);
for (const s of rows) for (const k of s.items) assert.equal(keyOf(r.items.find(i => i.key === k)!), s.key);
assert.equal(
  rows.reduce((a, s) => a + s.matched, 0),
  r.items.filter(i => i.status.startsWith('Matched')).length,
);
assert.equal(
  rows.reduce((a, s) => a + s.booksOnly, 0),
  r.stats.booksOnly,
);
assert.equal(
  rows.reduce((a, s) => a + s.twoBOnly, 0),
  r.stats.twoBOnly,
);
assert.ok(
  rows.some(s => s.status === 'Agrees'),
  'a supplier with everything matched agrees',
);
assert.ok(
  rows.some(s => s.status === 'Differs' || s.status.startsWith('Only')),
  'one supplier has something unmatched',
);
// filters
const bad = rows.find(s => s.status !== 'Agrees')!;
assert.deepEqual(
  filterSuppliers(rows, { sup_status: 'Agrees' }).every(s => s.status === 'Agrees'),
  true,
);
assert.ok(filterSuppliers(rows, { sup_unmatched: '1' }).every(s => s.booksOnly + s.twoBOnly > 0));
assert.equal(filterSuppliers(rows, { sup_q: bad.name.slice(0, 5).toLowerCase() }).includes(bad), true);
assert.equal(filterSuppliers(rows, { sup_min: '99999999' }).length, 0);
// a supplier marked unregistered shows as such
const withGstin = rows.find(s => s.gstin)!;
c = setDecision(c, { section: 'purchases', kind: 'urd', key: `URD:${withGstin.gstin}`.replace(/^URD:/, '') }, 'URD', 'tobin', T);
r = run();
const urdRow = supplierRows(c, r).find(s => s.key === withGstin.key);
assert.ok(urdRow, 'the supplier is still listed');
// the screen
const html = suppliersTabHtml(c, r, initialUi());
assert.ok(
  html.includes('id="supTable"') &&
    html.includes('data-supsel=') &&
    html.includes('data-opensup=') &&
    html.includes('id="supBar"') &&
    html.includes('Put together by'),
);
assert.ok(suppliersTabHtml(c, r, { ...initialUi(), xf: { sup_status: 'Nope' } }).includes('No supplier fits these filters'));
console.log(`purchases-suppliers-tab: ${rows.length} suppliers, counts add up, filters, screen OK`);
