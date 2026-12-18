// A voucher with several expense ledgers and no supplier (bank payment, journal to "Expenses Payable") is skipped; confirming it
// ("Make it an invoice", or a purchase type on the registers) must bring it into the purchase register.
import assert from 'assert/strict';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { GlCtl, effectiveAccMap, purchasesFromGl } from '../src/engine/books/glpurchases';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
const L: [string, string, string, string, string, string, number][] = [
  ['a', 'Payment', '2025-04-02', '1', '', 'Office Expenses', -1000],
  ['a', 'Payment', '2025-04-02', '1', '', 'Telephone Charges', -500],
  ['a', 'Payment', '2025-04-02', '1', '', 'IGST Receivable', -270],
  ['a', 'Payment', '2025-04-02', '1', '', 'HDFC Bank', 1770],
  ['b', 'Journal', '2025-04-03', '2', '', 'Repairs', -1000],
  ['b', 'Journal', '2025-04-03', '2', '', 'Rent', -500],
  ['b', 'Journal', '2025-04-03', '2', '', 'IGST Receivable', -270],
  ['b', 'Journal', '2025-04-03', '2', '', 'Expenses Payable', 1770],
  // a tax-only voucher stays out even when confirmed
  ['c', 'Journal', '2025-04-04', '3', '', 'IGST Receivable', -90],
  ['c', 'Journal', '2025-04-04', '3', '', 'IGST Payable', 90],
];
const bf = parseBooks('gl.csv', [H, ...L.map(l => [...l, ''])]);
const acc = effectiveAccMap([bf], { 'IGST Receivable': { type: 'input', head: 'IGST' } });
const run = (ctl: GlCtl = {}) => purchasesFromGl([bf], '2025-26', [], acc, ctl);
const A = 'Payment|1|02-04-2025',
  B = 'Journal|2|03-04-2025',
  C = 'Journal|3|04-04-2025';

const p0 = run();
assert.equal(p0.rows.length, 0);
assert.equal(p0.list.find(v => v.key === A)!.outcome, 'skip');

for (const dec of ['include' as const, { as: 'purchase' as const }]) {
  const p = run({ vouchers: { [A]: dec, [B]: dec, [C]: dec } });
  assert.equal(p.rows.length, 2, 'both confirmed vouchers are in the register');
  for (const k of [A, B]) {
    const v = p.list.find(x => x.key === k)!;
    assert.equal(v.outcome, 'invoice');
    assert.match(v.reason, /confirmed by you/);
    assert.match(v.supplier, /^No supplier: /);
  }
  const r = p.rows.find(x => x[1] === '1')!;
  assert.equal(r[12], 1500, 'taxable');
  assert.equal(r[15], 270, 'IGST');
  assert.equal(p.list.find(v => v.key === C)!.outcome, 'skip', 'GST ledgers only: still not an invoice');
}
console.log('glconfirm ok');
