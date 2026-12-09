// Purchases as a section: results equal today's reconPurchases, the summary and exceptions agree with the items, a decision made
// through the case commands changes the result, the cache recomputes only when the inputs change, and the status line follows the case.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { purchasesSection } from '../src/app/purchases/section';
import { addFiles, decide, markReviewed, newCase } from '../src/case/commands';
import { createCache } from '../src/case/section';
import { process2b } from '../src/engine/parse/gstr2b';
import { classify } from '../src/engine/annual/build';
import { row } from '../src/engine/annual/build/shared';
import { DEFAULT_KW } from '../src/engine/purchases/gstr9cat';
import { DEFAULT_MATCH, reconPurchases, type ReconRow } from '../src/engine/purchases/recon';
import { derivePurchases, purchasesExceptions, purchasesItems, purchasesSummary } from '../src/engine/purchases/section';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { hashOf } from '../src/lib/hash';

const T = '2026-12-09T10:00:00Z';
const fy = '2026-27';
const noPdf = async () => {
  throw new Error('no pdf');
};
const f2b = await classify(
  '2b.json',
  new Uint8Array(readFileSync(new URL('./fixtures/gstr2b_102026_synthetic.json', import.meta.url))),
  noPdf,
);
const warns: never[] = [];
const rows2b: ReconRow[] = process2b(
  f2b.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  '2025-26',
  '2027-28',
  warns,
).rows.map(row);
assert.ok(rows2b.length > 3, 'the fixture has 2B rows');

const book = (no: string, name: string, gstin: string, t: number, c: number, s: number, i: number) => [
  46296,
  no,
  name,
  gstin,
  'B2B',
  'Inputs',
  'Availed',
  fy,
  '',
  '',
  null,
  18,
  t,
  c,
  s,
  i,
  0,
  '',
];
const bookRows = [
  book('SST/26-27/1042', 'SHARMA STEEL TRADERS', '27AABCS1234F1Z5', 102500, 9225, 9225, 0),
  book('AT-9', 'ACME TOOLS', '27AAACA1234A1Z1', 10000, 900, 900, 0),
  book('ZZ-1', 'NOT IN TWO B LTD', '27AAZZZ1234A1Z1', 5000, 450, 450, 0),
];

let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.21', 'tobin', T);
const inp = () => purchasesSection.inputs(c, { bookRows, rows2b });

// ---- equals today's engine call
const r = derivePurchases(inp());
const direct = reconPurchases(
  bookRows,
  rows2b,
  fy,
  '2027-28',
  new Map(),
  undefined,
  [],
  DEFAULT_MATCH,
  undefined,
  undefined,
  undefined,
  DEFAULT_KW,
);
assert.deepEqual(
  r.items.map(i => i.row),
  direct.rows,
  'same rows as reconPurchases',
);
assert.deepEqual(r.stats, direct.stats);
assert.ok(r.items.some(i => i.status === 'In books, not in 2B' && i.supplier === 'NOT IN TWO B LTD'));

// ---- summary and exceptions agree with the items
const sum = purchasesSummary(r);
const fig = (id: string) => sum.find(f => f.id === id)!.value;
assert.equal(fig('docs'), r.items.length);
assert.equal(fig('books-only'), r.stats.booksOnly);
assert.equal(fig('two-b-only'), r.stats.twoBOnly);
assert.equal(fig('matched'), r.stats.matched);
const ex = purchasesExceptions(r);
assert.equal(ex.find(e => e.code === 'P-BOOKS-ONLY')?.count, r.stats.booksOnly);
const tbl = purchasesItems(r);
assert.equal(tbl.rows.length, r.items.length);
assert.equal(tbl.rows[0].cells.length, tbl.columns.length);
for (const e of ex)
  assert.equal(
    tbl.rows.filter(x => e.drill.status!.includes(x.status)).length,
    e.count,
    'an exception drills to exactly its items',
  );
const month = r.items.find(i => i.month)!.month;
assert.ok(purchasesItems(r, month).rows.length <= tbl.rows.length);
assert.equal(purchasesItems(r, '1999-01').rows.length, 0);

// ---- a decision through the case commands changes the result
const bo = r.items.find(i => i.status === 'In books, not in 2B' && i.supplier === 'NOT IN TWO B LTD')!;
const c1 = decide(c, { section: 'purchases', kind: 'ineligible', key: bo.key }, 'tobin', T);
const r1 = derivePurchases(purchasesSection.inputs(c1, { bookRows, rows2b }));
assert.notDeepEqual(r1.items.find(i => i.key === bo.key)!.row, bo.row, 'marking it ineligible changes its row');
assert.equal(r.items.find(i => i.key === bo.key)!.status, 'In books, not in 2B', 'the first result is untouched');

// ---- a credit note keeps its engine id (`...|CN`), so a decision made on it reaches the engine
{
  const cn = book('CN-7', 'CREDIT NOTE CO', '27AACCC1234A1Z1', -2000, -180, -180, 0);
  const withCn = [...bookRows, cn];
  const base = derivePurchases({ ...inp(), bookRows: withCn });
  const note = base.items.find(i => i.booksNo === 'CN-7')!;
  assert.ok(note.key.endsWith('|CN'), 'the item key is the id the engine uses: ' + note.key);
  const marked = decide(c, { section: 'purchases', kind: 'ineligible', key: note.key }, 'tobin', T);
  const after = derivePurchases({ ...purchasesSection.inputs(marked, { bookRows: withCn, rows2b }) });
  assert.notDeepEqual(
    after.items.find(i => i.booksNo === 'CN-7')!.row,
    note.row,
    'marking the credit note ineligible changes its row',
  );
}

// ---- cache: same inputs hit, changed inputs recompute, stale is known before running
const cache = createCache(hashOf, derivePurchases);
const a = cache.get(inp());
assert.equal(a.hit, false);
assert.equal(cache.get(inp()).hit, true, 'a new but equal input object is a hit');
assert.equal(cache.stale(inp()), false);
const changed = purchasesSection.inputs(c1, { bookRows, rows2b });
assert.equal(cache.stale(changed), true);
assert.equal(cache.get(changed).hit, false);
assert.notEqual(hashOf(new Set(['a', 'b'])), hashOf(new Set(['a', 'c'])));
assert.equal(hashOf(new Set(['a', 'b'])), hashOf(new Set(['b', 'a'])), 'order does not matter');

// ---- needs and status follow the case
assert.deepEqual(
  purchasesSection.needs(c).map(n => n.what),
  ['GSTR-2B', 'Purchase register'],
);
assert.equal(purchasesSection.status(null, c, false).state, 'missing-files');
let full = c;
const periods = [
  '042026',
  '052026',
  '062026',
  '072026',
  '082026',
  '092026',
  '102026',
  '112026',
  '122026',
  '012027',
  '022027',
  '032027',
];
full = addFiles(
  full,
  periods.map(p => ({
    name: `2b_${p}.json`,
    kind: 'GSTR-2B',
    source: 'portal',
    periods: [p],
    hash: 'h' + p,
    where: 'folder' as const,
  })),
  'tobin',
  T,
);
full = addFiles(
  full,
  [{ name: 'purchases.xlsx', kind: 'GSTR-2B', source: 'purchase-register', periods: [], hash: 'hp', where: 'folder' }],
  'tobin',
  T,
);
assert.deepEqual(purchasesSection.needs(full), []);
assert.equal(purchasesSection.status(null, full, false).state, 'not-run');
assert.equal(purchasesSection.status(r, full, true).state, 'out-of-date');
assert.equal(purchasesSection.status(r, full, false).state, 'has-exceptions');
const clean = { ...r, items: r.items.filter(i => i.status.startsWith('Matched')) };
assert.equal(purchasesSection.status(clean, full, false).state, 'ready-for-review');
assert.equal(
  purchasesSection.status(clean, markReviewed(full, 'purchases', undefined, true, 'tobin', T), false).state,
  'reviewed',
);
console.log('  section purchases: ok');
