// One set of GL dump choices drives both Input Reco (purchases) and Revenue reco (sales): a change made through the panel of either tab shows in both.
import assert from 'assert/strict';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { glApi, glVm, readCtl } from '../src/engine/books/glshared';
import { store } from '../src/lib/util';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
const L: [string, string, string, string, string, string, number][] = [
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'Alpha Ltd', -11800],
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'Sales', 10000],
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'CGST Output', 900],
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'SGST Output', 900],
  ['p1', 'Journal', '2025-04-03', '7', 'Vendor Co', 'Office Expenses', -1000],
  ['p1', 'Journal', '2025-04-03', '7', 'Vendor Co', 'CGST Receivable', -90],
  ['p1', 'Journal', '2025-04-03', '7', 'Vendor Co', 'SGST Receivable', -90],
  ['p1', 'Journal', '2025-04-03', '7', 'Vendor Co', 'Vendor Co', 1180],
];
const bf = parseBooks('gl.csv', [H, ...L.map(l => [...l, ''])]);
const G = '32AAACA1234A1Z5';
const src = { gstin: G, fy: '2025-26', books: [bf], master: [] };
let n = 0;
const api = () => glApi(src, () => n++);
const role = (vm: ReturnType<typeof glVm>, name: string) => vm.ledgers.find(l => l.name === name)!.role;

// the same ledger list on both tabs, with the role each tab's engine gives
let pv = glVm(src, 'purchase'),
  sv = glVm(src, 'sales');
assert.equal(pv.ledgers.length, sv.ledgers.length);
assert.equal(role(pv, 'Sales'), 'rev_taxable');
assert.equal(role(pv, 'CGST Receivable'), 'input');
assert.equal(role(pv, 'CGST Output'), 'output');
assert.equal(pv.vouchers.length, 1, 'purchase list: vouchers with input GST');
assert.equal(sv.vouchers.length, 1, 'sales list: vouchers with output GST or revenue');
assert.equal(pv.vouchers[0].outcome, 'invoice');
assert.equal(sv.vouchers[0].outcome, 'invoice');

// a role set on the purchase side (revenue class) is seen on the sales side, and the other way
api().setRole(['Office Expenses'], 'blocked');
pv = glVm(src, 'purchase');
sv = glVm(src, 'sales');
assert.equal(role(pv, 'Office Expenses'), 'blocked');
assert.equal(role(sv, 'Office Expenses'), 'blocked');
assert.equal(readCtl(G).roles!['Office Expenses'], 'blocked');
api().setRole(['Sales'], 'rev_exempt');
assert.equal(role(glVm(src, 'purchase'), 'Sales'), 'rev_exempt');
assert.equal(role(glVm(src, 'sales'), 'Sales'), 'rev_exempt');
assert.deepEqual(store.get(`jjrev:cls:${G}`), { Sales: 'exempt' });
// a GST account role goes to the shared GST account mapping
api().setRole(['CGST Receivable', 'SGST Receivable'], 'gst');
assert.equal(glVm(src, 'purchase').vouchers.length, 0, 'no longer input tax: no purchase voucher');
api().setRole(['CGST Receivable', 'SGST Receivable'], null);
assert.equal(glVm(src, 'purchase').vouchers.length, 1, 'back to automatic');

// a voucher excluded once is out of both lists' invoices
api().setVoucher(['Sales|INV-1|02-04-2025', 'Journal|7|03-04-2025'], 'exclude');
assert.equal(glVm(src, 'sales').vouchers[0].outcome, 'skip');
assert.equal(glVm(src, 'purchase').vouchers[0].outcome, 'skip');
api().setVoucher(['Sales|INV-1|02-04-2025', 'Journal|7|03-04-2025'], null);
// a voucher type switched off, period
api().setType('Journal', 'out');
assert.equal(glVm(src, 'purchase').vouchers[0].outcome, 'skip');
api().setType('Journal', null);
assert.equal(glVm(src, 'purchase').vouchers[0].outcome, 'invoice');
api().setPeriod('01-05-2025', '');
assert.equal(glVm(src, 'purchase').vouchers[0].reason, 'Outside the period you set');
assert.equal(glVm(src, 'sales').vouchers[0].reason, 'Outside the period you set');
// reconciliation lines tie when nothing is left out unexplained
api().resetAll();
for (const vm of [glVm(src, 'purchase'), glVm(src, 'sales')]) assert.ok(vm.recon.find(r => r.strong)!.ok, 'reconciliation ties');
assert.deepEqual(readCtl(G), {});
assert.ok(n > 8, 'every change asks the tab to refresh');
console.log('gl shared ok');
