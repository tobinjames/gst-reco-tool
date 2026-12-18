// Control over how a GL dump becomes purchases: ledger roles, voucher types, per-voucher decisions, outcomes and reconciliation.
import assert from 'assert/strict';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { GlCtl, effectiveAccMap, purchasesFromGl } from '../src/engine/books/glpurchases';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
type L = [string, string, string, string, string, string, number];
const lines: L[] = [
  // plain purchase journal
  ['a1', 'Journal', '2025-04-02', '1', 'Alpha', 'Office Expenses', -1000],
  ['a1', 'Journal', '2025-04-02', '1', 'Alpha', 'CGST Receivable', -90],
  ['a1', 'Journal', '2025-04-02', '1', 'Alpha', 'SGST Receivable', -90],
  ['a1', 'Journal', '2025-04-02', '1', 'Alpha', 'Alpha', 1180],
  // asset purchase
  ['a2', 'Journal', '2025-04-03', '2', 'Beta', 'Motor Car', -100000],
  ['a2', 'Journal', '2025-04-03', '2', 'Beta', 'IGST Receivable', -18000],
  ['a2', 'Journal', '2025-04-03', '2', 'Beta', 'Beta', 118000],
  // two parties on the credit side
  ['a3', 'Journal', '2025-04-04', '3', 'Gamma', 'Office Expenses', -2000],
  ['a3', 'Journal', '2025-04-04', '3', 'Gamma', 'IGST Receivable', -360],
  ['a3', 'Journal', '2025-04-04', '3', 'Gamma', 'Gamma', 1360],
  ['a3', 'Journal', '2025-04-04', '3', 'Gamma', 'Delta', 1000],
  // reverse charge: supplier credited the value, RCM payable credited the tax
  ['a4', 'Journal', '2025-04-05', '4', 'Epsilon', 'Legal Fees', -5000],
  ['a4', 'Journal', '2025-04-05', '4', 'Epsilon', 'IGST Receivable', -900],
  ['a4', 'Journal', '2025-04-05', '4', 'Epsilon', 'Epsilon', 5000],
  ['a4', 'Journal', '2025-04-05', '4', 'Epsilon', 'RCM Payable IGST', 900],
  // entry and its reversal in one voucher: nil
  ['a5', 'Journal', '2025-04-06', '5', 'Alpha', 'IGST Receivable', -100],
  ['a5', 'Journal', '2025-04-06', '5', 'Alpha', 'IGST Receivable', 100],
  // a sales voucher touching the input ledger
  ['a6', 'Sales', '2025-04-07', '6', 'Buyer', 'Buyer', -118],
  ['a6', 'Sales', '2025-04-07', '6', 'Buyer', 'IGST Receivable', 18],
  ['a6', 'Sales', '2025-04-07', '6', 'Buyer', 'Sales', 100],
  // payment voucher, outside a later period
  ['a7', 'Payment', '2026-05-10', '7', 'Zeta', 'Office Expenses', -500],
  ['a7', 'Payment', '2026-05-10', '7', 'Zeta', 'IGST Receivable', -90],
  ['a7', 'Payment', '2026-05-10', '7', 'Zeta', 'Zeta', 590],
];
const bf = parseBooks('gl.csv', [H, ...lines.map(l => [...l, ''])]);
const acc = effectiveAccMap([bf], { 'RCM Payable IGST': { type: 'rcm_payable', head: 'IGST' } });
const run = (ctl: GlCtl = {}) => purchasesFromGl([bf], '2025-26', [], acc, ctl);

// no choices: today's automatic rules, plus a list saying what happened to every voucher with input GST
const g = run();
const o = (no: string) => g.list.find(v => v.vchNo === no)!;
assert.equal(g.list.length, 7);
assert.equal(o('1').outcome, 'invoice');
assert.equal(o('3').outcome, 'review', 'two parties: largest used but flagged');
assert.equal(o('3').supplier, 'Gamma');
assert.equal(o('5').outcome, 'reversal');
assert.equal(o('6').outcome, 'skip');
assert.match(o('6').reason, /not used for purchases/);
assert.equal(g.rows.length, 5, 'invoices: 1, 2, 3, 4, 7');
// RCM: purchase type RCM, not B2B
assert.equal(g.rows.find(r => r[2] === 'Epsilon')![4], 'RCM-UNREG');
assert.equal(o('4').rcm, true);
// asset by name: capital goods
assert.equal(g.rows.find(r => r[2] === 'Beta')![5], 'Capital Goods');
assert.equal(g.rows.find(r => r[2] === 'Alpha')![5], 'Inputs');
// totals: the dump's input GST = invoices + skipped + nil
const tax = (vs: typeof g.list, f: (v: (typeof g.list)[0]) => boolean) =>
  Math.round(vs.filter(f).reduce((a, v) => a + v.tax, 0) * 100) / 100;
assert.equal(
  g.dumpInput,
  tax(g.list, () => true),
);
assert.equal(
  g.dumpInput,
  tax(g.list, v => v.outcome === 'invoice' || v.outcome === 'review' || v.outcome === 'debit') +
    tax(g.list, v => v.outcome === 'skip' || v.outcome === 'reversal'),
);

// ledger list: role by group / name, GST on its vouchers
const L2 = (n: string) => g.ledgers.find(x => x.name === n)!;
assert.equal(L2('CGST Receivable').role, 'input');
assert.equal(L2('RCM Payable IGST').role, 'rcm');
assert.equal(L2('Motor Car').role, 'asset');
assert.equal(L2('Alpha').role, 'unmapped');
assert.equal(L2('Alpha').vouchers, 1);
assert.equal(L2('Office Expenses').gst, 90 + 90 + 360 + 90, 'input GST on the vouchers it is in');
// voucher types
assert.deepEqual(
  g.types.find(t => t.type === 'Sales'),
  { type: 'Sales', vouchers: 1, withGst: 1, out: true, ret: false },
);

// the user's choices
// 1. a ledger marked blocked: its vouchers are not claimable
const b = run({ roles: { 'Office Expenses': 'blocked' } });
assert.equal(b.rows.find(r => r[2] === 'Alpha' && r[1] === '1')![6], 'Ineligible');
assert.equal(b.ledgers.find(x => x.name === 'Office Expenses')!.overridden, true);
// 2. a ledger set to ignore is no longer taken as a supplier: voucher 3 has one party left
const ig = run({ roles: { Delta: 'ignore' } });
assert.equal(ig.list.find(v => v.vchNo === '3')!.outcome, 'invoice');
// 3. a voucher type switched off
const t = run({ types: { Payment: 'out' } });
assert.equal(t.rows.length, 4);
assert.equal(t.list.find(v => v.vchNo === '7')!.outcome, 'skip');
// 4. a sales-type voucher switched on, and a decision for one voucher
const d = run({ vouchers: { 'Journal|1|02-04-2025': 'exclude', 'Journal|3|04-04-2025': { supplier: 'Delta' } } });
assert.equal(d.list.find(v => v.vchNo === '1')!.reason, 'Excluded by you');
assert.equal(d.rows.find(r => r[1] === '3')![2], 'Delta');
assert.equal(d.list.find(v => v.vchNo === '3')!.outcome, 'invoice');
// 5. a period
const p = run({ from: '01-04-2025', to: '31-03-2026' });
assert.equal(p.list.find(v => v.vchNo === '7')!.reason, 'Outside the period you set');
assert.equal(p.rows.length, 4);
// 6. a decision to mark RCM / blocked on one voucher
const m = run({ vouchers: { 'Journal|1|02-04-2025': 'rcm', 'Journal|2|03-04-2025': 'blocked' } });
assert.equal(m.rows.find(r => r[1] === '1')![4], 'RCM-UNREG');
assert.equal(m.rows.find(r => r[1] === '2')![6], 'Ineligible');
console.log('gl control ok');
