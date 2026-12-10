// Supplier names and unregistered suppliers on the Purchases section: a books row with no GSTIN is suggested a 2B supplier, a
// confirmed name fills the GSTIN in (on a copy: the loaded rows are untouched) and the invoice then matches; "not in 2B" keeps it
// apart; a supplier tagged unregistered is taken out of the 2B comparison; setDecision records, replaces and takes back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDecision, newCase } from '../src/case/commands';
import { decisionsOf } from '../src/case/decisions';
import { purchasesSection } from '../src/app/purchases/section';
import { suppliersPanel } from '../src/app/purchases/panels';
import { classify } from '../src/engine/annual/build/classify';
import { row } from '../src/engine/annual/build/shared';
import { process2b } from '../src/engine/parse/gstr2b';
import { derivePurchases } from '../src/engine/purchases/section';
import { nameKey } from '../src/engine/purchases/suppliers';
import type { Gstn2bFile } from '../src/types/gstn2b';

const T = '2026-12-09T10:00:00Z';
const fy = '2026-27';
const f2b = await classify(
  '2b.json',
  new Uint8Array(readFileSync(new URL('./fixtures/gstr2b_102026_synthetic.json', import.meta.url))),
  async () => {
    throw new Error('no pdf');
  },
);
const rows2b = process2b(
  f2b.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  '2025-26',
  '2027-28',
  [],
).rows.map(row);
const book = (no: string, name: string, gstin: string, t: number, c: number, s: number) => [
  46296,
  no,
  name,
  gstin,
  gstin ? 'B2B' : '',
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
  0,
  0,
  '',
];
// the invoice is in 2B under SHARMA STEEL TRADERS as SST/26-27/1042; the books call the supplier "Sharma Steel", carry no GSTIN and number it SST-1042
const bookRows = [book('SST-1042', 'Sharma Steel', '', 102500, 9225, 9225)];
const copy = JSON.stringify(bookRows);
let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.21', 'tobin', T);
const run = () => derivePurchases(purchasesSection.inputs(c, { bookRows, rows2b }));

let r = run();
const sug = r.names.find(n => n.key === nameKey('Sharma Steel'));
assert.ok(sug, 'the GSTIN-less name is listed');
assert.equal(sug!.cands[0]?.gstin, '27AABCS1234F1Z5', 'and the 2B supplier is suggested first');
assert.ok(r.suppliers2b.some(s => s.gstin === '27AABCS1234F1Z5'));
assert.ok(!r.items.some(i => i.status.startsWith('Matched')), 'not matched while the GSTIN is unknown');

// confirm the name: the GSTIN fills in, the invoice matches, the loaded rows are untouched
c = setDecision(c, { section: 'purchases', kind: 'supplier-alias', key: sug!.key }, '27AABCS1234F1Z5', 'tobin', T);
r = run();
assert.ok(
  r.items.some(i => i.status.startsWith('Matched') && i.gstin === '27AABCS1234F1Z5'),
  'matched once confirmed',
);
assert.equal(JSON.stringify(bookRows), copy, 'the loaded rows are not changed');
assert.ok(
  r.names.some(n => n.key === sug!.key),
  'the name stays listed (so it can be undone)',
);
assert.match(suppliersPanel(c, r), /Confirmed: 27AABCS1234F1Z5/);

// the same choice again changes nothing; null takes it back
assert.equal(setDecision(c, { section: 'purchases', kind: 'supplier-alias', key: sug!.key }, '27AABCS1234F1Z5', 'tobin', T), c);
c = setDecision(c, { section: 'purchases', kind: 'supplier-alias', key: sug!.key }, null, 'tobin', T);
assert.equal(decisionsOf(c, 'purchases', 'supplier-alias').length, 0);
assert.ok(!run().items.some(i => i.status.startsWith('Matched')), 'unmatched again');
assert.equal(
  setDecision(c, { section: 'purchases', kind: 'supplier-alias', key: 'x' }, null, 'tobin', T),
  c,
  'nothing to take back',
);
// "not in 2B" is a value of its own ('')
c = setDecision(c, { section: 'purchases', kind: 'supplier-alias', key: sug!.key }, '', 'tobin', T);
assert.equal(decisionsOf(c, 'purchases', 'supplier-alias')[0].value, '');
assert.match(suppliersPanel(c, run()), /Not in 2B/);

// an unregistered supplier: tagged by GSTIN, taken out of the comparison
const regd = [book('SST/26-27/1042', 'SHARMA STEEL TRADERS', '27AABCS1234F1Z5', 102500, 9225, 9225)];
let c2 = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.21', 'tobin', T);
const run2 = () => derivePurchases(purchasesSection.inputs(c2, { bookRows: regd, rows2b }));
assert.ok(run2().items.some(i => i.status.startsWith('Matched')));
c2 = setDecision(c2, { section: 'purchases', kind: 'urd', key: '27AABCS1234F1Z5' }, 'URDN', 'tobin', T);
assert.ok(
  !run2().items.some(i => i.gstin === '27AABCS1234F1Z5' && i.status.startsWith('Matched')),
  'not compared with 2B any more',
);
assert.match(suppliersPanel(c2, run2()), /selected>Unregistered: no reverse charge/);
console.log('purchases-suppliers ok');
