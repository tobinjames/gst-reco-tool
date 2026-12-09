// Flow links: every line gets exactly one link type, derived from its bucket (no figure moves)
// Run: npx tsx test/flow-links.test.ts (or npm test)
import assert from 'assert/strict';
import { BUCKETS, INTERNAL, UNMAPPED } from '../src/engine/ledgers/types';
import { isResidual, linkOfBucket, linksOf } from '../src/engine/ledgers/links';

for (const b of BUCKETS) assert.notEqual(linkOfBucket(b.id).type, 'unclassified', b.id + ' has a link type');
assert.equal(linkOfBucket(INTERNAL).type, 'internal');
assert.equal(linkOfBucket(UNMAPPED).type, 'unclassified');
assert.equal(linkOfBucket('something-new').type, 'unclassified', 'unknown bucket never throws');
// the residual labels are the ones Tobin named
assert.equal(linkOfBucket('paid_cash').label, 'Payment of tax');
assert.equal(linkOfBucket('paid_itc').label, 'Set-off');
assert.equal(linkOfBucket('itc_refund').label, 'Refund');
// sales and ITC link to a reco, residuals do not
for (const b of BUCKETS) {
  const l = linkOfBucket(b.id);
  assert.equal(l.linkable, !!l.reco, b.id);
  if (l.type === 'sales' || l.type === 'itc') assert.ok(l.against.length >= 2, b.id + ' compares with register and return');
  if (isResidual(l.type)) assert.equal(l.reco, '', b.id);
}
// on the demo company: one link per entry, none unclassified
const { r } = await import('./flow-links.fixture');
const m = linksOf(r);
assert.equal(m.size, r.books.length + r.portal.length);
console.log('flow links ok:', m.size, 'entries');
assert.ok(
  [...linksOf(r).values()].every(l => l.type !== 'unclassified') ||
    r.books.concat(r.portal as any).some(e => e.bucket === 'unmapped'),
  'unclassified only where the engine could not place the line',
);

// ---- invoice links and tie-out
import { buildLinks } from '../src/engine/ledgers/links';
const { inp, itc } = await import('./flow-links.fixture');
const L = buildLinks(r, inp, { itc, g1: null, salesReg: null, purReg: null });
assert.equal(L.byId.size, r.books.length + r.portal.length, 'every entry has a link');
const itcBooks = r.books.filter(e => e.bucket === 'itc_availed' && e.where === 'in');
assert.ok(itcBooks.length > 0);
const linked = itcBooks.filter(e => L.byId.get(e.id)!.status === 'Linked');
assert.ok(linked.length > 0, 'purchase vouchers are linked to 2B invoices');
for (const e of linked) assert.ok(L.byId.get(e.id)!.key, 'a linked line names its invoice');
// residuals carry their label
const pay = r.portal.find(p => p.bucket === 'paid_cash' || p.bucket === 'cash_used');
if (pay) assert.equal(L.byId.get(pay.id)!.status, 'Payment of tax');
// tie-out: ITC rows exist and the 2B column is filled
const itcRows = L.tie.rows.filter(x => x.section === 'ITC');
assert.ok(itcRows.length > 0 && itcRows.every(x => x.ret !== null));
// sales: GSTR-1 built from the books' own sales vouchers links every one of them
const sales = r.books.filter(e => e.bucket === 'out_tax' && e.where === 'in' && e.head !== 'ALL');
const g1 = [...new Set(sales.map(e => `${e.line.file}|${e.line.vkey}`))].map(k => {
  const es = sales.filter(e => `${e.line.file}|${e.line.vkey}` === k);
  const t = (h: string) => es.filter(e => e.head === h).reduce((s, e) => s + e.effect, 0);
  const l = es[0].line;
  return [
    '4A',
    0,
    t('CGST'),
    t('SGST'),
    t('IGST'),
    t('CESS'),
    '2025-26',
    '042025',
    'B2B',
    'INV',
    l.ref || l.vchNo,
    l.date,
    '2025-26',
  ];
});
const L2 = buildLinks(r, inp, { itc, g1, salesReg: null, purReg: null });
const sl = sales.map(e => L2.byId.get(e.id)!.status);
assert.ok(
  sl.length > 0 && sl.every(s => s === 'Linked'),
  'sales vouchers link to the GSTR-1 invoice: ' + [...new Set(sl)].join(),
);
// a missing GSTR-1 invoice is reported
const L3 = buildLinks(r, inp, { itc, g1: g1.slice(1), salesReg: null, purReg: null });
assert.ok(sales.some(e => L3.byId.get(e.id)!.status === 'Not found in GSTR-1'));
console.log('flow invoice links ok', L.tie.counts, L.tie.rows.length, 'tie rows');
