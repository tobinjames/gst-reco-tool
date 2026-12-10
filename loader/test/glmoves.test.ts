// "Change type" on the registers of the Ledger dump stage: a voucher can be given another type (purchase, debit note, sale, credit
// note, export…). With no choice the results are exactly those of the automatic rules; a choice changes only its own voucher.
import assert from 'assert/strict';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { GlCtl, effectiveAccMap, purchasesFromGl } from '../src/engine/books/glpurchases';
import { glDocs } from '../src/engine/books/revledgers';
import { kindOf } from '../src/engine/books/moves';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
// Tally dump: debit negative, credit positive
const L: [string, string, string, string, string, string, number][] = [
  // a purchase journal
  ['p1', 'Journal', '2025-04-02', '1', 'Alpha', 'Office Expenses', -1000],
  ['p1', 'Journal', '2025-04-02', '1', 'Alpha', 'IGST Receivable', -180],
  ['p1', 'Journal', '2025-04-02', '1', 'Alpha', 'Alpha', 1180],
  // a sales voucher
  ['s1', 'Sales', '2025-04-03', 'INV-1', 'Buyer', 'Buyer', -1180],
  ['s1', 'Sales', '2025-04-03', 'INV-1', 'Buyer', 'Sales', 1000],
  ['s1', 'Sales', '2025-04-03', 'INV-1', 'Buyer', 'IGST Output', 180],
];
const bf = parseBooks('gl.csv', [H, ...L.map(l => [...l, ''])]);
const acc = effectiveAccMap([bf], {
  'IGST Receivable': { type: 'input', head: 'IGST' },
  'IGST Output': { type: 'output', head: 'IGST' },
});
const classes = { Sales: 'taxable' as const };
const pur = (ctl: GlCtl = {}) => purchasesFromGl([bf], '2025-26', [], acc, ctl);
const sal = (ctl: GlCtl = {}) => glDocs([bf], classes, '2025-26', { acc, ctl });
const key = (type: string, no: string, date: string) => `${type}|${no}|${date}`;
const P1 = key('Journal', '1', '02-04-2025');
const S1 = key('Sales', 'INV-1', '03-04-2025');

// no choice, or choices of the older kinds: identical to the automatic rules
const p0 = pur(),
  s0 = sal();
assert.equal(p0.rows.length, 1);
assert.equal(s0.docs.length, 1);
assert.deepEqual(pur({ vouchers: {} }).rows, p0.rows);
assert.deepEqual(sal({ vouchers: {} }).docs, s0.docs);
assert.deepEqual(pur({ vouchers: { [P1]: 'include' } }).rows, p0.rows, 'old "include" decision');
assert.deepEqual(pur({ vouchers: { [P1]: { supplier: 'Alpha' } } }).rows, p0.rows, 'old supplier pick');
assert.equal(kindOf('include'), null);
assert.equal(kindOf({ supplier: 'X' }), null);
assert.equal(kindOf({ as: 'nonsense' }), null);

// purchase → debit note: every amount turns round, the purchase register keeps one line
const dn = pur({ vouchers: { [P1]: { as: 'debit_note' } } });
assert.equal(dn.rows.length, 1);
assert.equal(dn.rows[0][12], -1000, 'taxable');
assert.equal(dn.rows[0][15], -180, 'IGST');
assert.equal(dn.list.find(v => v.key === P1)!.outcome, 'debit');

// purchase → sale: leaves the purchase register, appears in the sales one as a taxable sale to the party
const moved = { [P1]: { as: 'sale' as const } };
assert.equal(pur({ vouchers: moved }).rows.length, 0);
assert.match(pur({ vouchers: moved }).list.find(v => v.key === P1)!.reason, /sales register/);
const s1 = sal({ vouchers: moved });
assert.equal(s1.docs.length, 2, 'the sale and the moved purchase');
const mv = s1.docs.find(d => d.row[2] === 'Alpha')!;
assert.equal(mv.row[11], 1000, 'taxable value');
assert.equal(mv.row[14], 180, 'IGST');
assert.equal(mv.cls, 'taxable');

// sale → purchase: leaves the sales register, appears in the purchase one with the output tax as input tax
const back = { [S1]: { as: 'purchase' as const } };
assert.equal(sal({ vouchers: back }).docs.length, 0);
const p2 = pur({ vouchers: back });
assert.equal(p2.rows.length, 2);
const mp = p2.rows.find(r => r[2] === 'Buyer')!;
assert.equal(mp[12], 1000);
assert.equal(mp[15], 180);

// sale → export / exempt / credit note: class and document type of that voucher
assert.equal(sal({ vouchers: { [S1]: { as: 'export' } } }).docs[0].cls, 'export');
assert.equal(sal({ vouchers: { [S1]: { as: 'exempt' } } }).docs[0].cls, 'exempt');
assert.equal(sal({ vouchers: { [S1]: { as: 'credit_note' } } }).docs[0].row[6], 'CN');

// exclude as a type
assert.equal(pur({ vouchers: { [P1]: { as: 'exclude' } } }).rows.length, 0);
assert.equal(sal({ vouchers: { [S1]: { as: 'exclude' } } }).docs.length, 0);

// the other voucher is never touched by a choice on one
assert.deepEqual(sal({ vouchers: { [P1]: { as: 'debit_note' } } }).docs, s0.docs);
assert.deepEqual(pur({ vouchers: { [S1]: { as: 'credit_note' } } }).rows, p0.rows);

// the reconciliation still ties with moves: dump tax = invoices + left out
const tie = (r: typeof p2) => {
  const made = r.list.filter(v => ['invoice', 'review', 'debit'].includes(v.outcome)).reduce((a, v) => a + v.tax, 0);
  const left = r.list.filter(v => !['invoice', 'review', 'debit'].includes(v.outcome)).reduce((a, v) => a + v.tax, 0);
  return Math.round((r.dumpInput - made - left) * 100) / 100;
};
assert.equal(tie(p2), 0);
assert.equal(tie(pur({ vouchers: moved })), 0);
assert.equal(s1.dumpOutput, 360, 'dump output tax includes the moved voucher, so the sales reconcile ties');
console.log('glmoves ok');
