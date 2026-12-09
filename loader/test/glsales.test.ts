// Sales invoices from a GL dump (no sales register): output tax from the shared GST account mapping, customer = party ledger,
// GSTIN from the ledger master, journals to unclassed ledgers counted and flagged. Synthetic vouchers, Tally voucher-dump layout.
import assert from 'assert/strict';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { parseLedgerMaster } from '../src/engine/books/glpurchases';
import { glDocs } from '../src/engine/books/revledgers';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
// [id, type, date, no, party, account, amount] (Tally dump: debit negative, credit positive)
const L: [string, string, string, string, string, string, number][] = [
  // normal sales voucher
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'Alpha Ltd', -11800],
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'Sales', 10000],
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'CGST Output', 900],
  ['s1', 'Sales', '2025-04-02', 'INV-1', 'Alpha Ltd', 'SGST Output', 900],
  // sale booked as a journal to a ledger nobody classed, output IGST in a ledger named like an input one
  ['j1', 'Journal', '2025-04-05', '21', 'Beta Traders', 'Beta Traders', -5900],
  ['j1', 'Journal', '2025-04-05', '21', 'Beta Traders', 'Consulting Charges', 5000],
  ['j1', 'Journal', '2025-04-05', '21', 'Beta Traders', 'IGST Recievable', 900],
  // credit note
  ['c1', 'Credit Note', '2025-04-09', 'CN-1', 'Alpha Ltd', 'Alpha Ltd', 1180],
  ['c1', 'Credit Note', '2025-04-09', 'CN-1', 'Alpha Ltd', 'Sales', -1000],
  ['c1', 'Credit Note', '2025-04-09', 'CN-1', 'Alpha Ltd', 'CGST Output', -90],
  ['c1', 'Credit Note', '2025-04-09', 'CN-1', 'Alpha Ltd', 'SGST Output', -90],
  // tax set-off journal: GST ledgers only
  ['t1', 'Journal', '2025-04-10', '22', '', 'IGST Recievable', -50],
  ['t1', 'Journal', '2025-04-10', '22', '', 'IGST Payable', 50],
  // a payment with output tax (not a sale)
  ['p1', 'Payment', '2025-04-11', '23', '', 'Misc', -100],
  ['p1', 'Payment', '2025-04-11', '23', '', 'CGST Output', 9],
  // same voucher number in another voucher type
  ['j2', 'Journal', '2025-04-12', 'INV-1', 'Gamma', 'Gamma', -1180],
  ['j2', 'Journal', '2025-04-12', 'INV-1', 'Gamma', 'Sales', 1000],
  ['j2', 'Journal', '2025-04-12', 'INV-1', 'Gamma', 'CGST Output', 90],
  ['j2', 'Journal', '2025-04-12', 'INV-1', 'Gamma', 'SGST Output', 90],
];
const bf = parseBooks('gl.csv', [H, ...L.map(l => [l[0], l[1], l[2], l[3], l[4], l[5], l[6], ''])]);
const master = parseLedgerMaster([
  ['Ledger', 'Under', 'GSTIN/UIN'],
  ['Alpha Ltd', 'Sundry Debtors', '32AAACA1234A1Z5'],
  ['Beta Traders', 'Sundry Debtors', ''],
])!;

// this client posts output IGST to "IGST Recievable": the saved mapping (shared with the flow tab) says so
const acc = { 'IGST Recievable': { type: 'output' as const, head: 'IGST' as const } };
const g = glDocs([bf], { Sales: 'taxable' }, '2025-26', { master, acc });
const by = (no: string) => g.docs.find(d => d.row[1] === no)!;
// normal sale: GSTIN from the master, tax from the output accounts
assert.deepEqual(
  [by('INV-1').row[2], by('INV-1').row[3], by('INV-1').row[11], by('INV-1').row[12], by('INV-1').row[13]],
  ['Alpha Ltd', '32AAACA1234A1Z5', 10000, 900, 900],
);
assert.equal(by('INV-1').row[20], '');
// journal to an unclassed ledger: counted as taxable, flagged; the mapping makes "IGST Recievable" output tax
const j = g.docs.find(d => d.row[2] === 'Beta Traders')!;
assert.deepEqual([j.row[1], j.row[5], j.row[11], j.row[14]], ['21', 'B2B', 5000, 900]);
assert.match(String(j.row[20]), /Consulting Charges/);
assert.equal(g.unclassed, 1);
// classing the ledger clears the flag
const g2 = glDocs([bf], { Sales: 'taxable', 'Consulting Charges': 'taxable' }, '2025-26', { master, acc });
assert.equal(g2.docs.find(d => d.row[2] === 'Beta Traders')!.row[20], '');
// credit note
const cn = by('CN-1');
assert.deepEqual([cn.row[6], cn.row[11], cn.row[12]], ['CN', 1000, 90]);
// tax set-off journal and payment are not sales
assert.equal(g.docs.length, 4);
assert.ok(g.taxOnly >= 1);
// same voucher number in two voucher types stays two invoices
assert.equal(g.docs.filter(d => /INV-1$/.test(String(d.row[1]))).length, 2);
// customers without GSTIN in the master
assert.equal(g.noGstin, 2);
console.log('glsales ok');

// ---- the shared GL dump control: every voucher gets an outcome, and the user's choices change what is built
const gc = (ctl: any) => glDocs([bf], { Sales: 'taxable' }, '2025-26', { master, acc, ctl });
const v = (r: ReturnType<typeof gc>, no: string, type?: string) =>
  r.list.find(x => x.vchNo === no && (!type || x.vchType === type))!;
const base = gc({});
assert.equal(v(base, 'INV-1', 'Sales').outcome, 'invoice');
assert.equal(v(base, 'CN-1').outcome, 'credit');
assert.equal(v(base, '21').outcome, 'review');
assert.equal(v(base, '22').outcome, 'reversal');
assert.match(v(base, '22').reason, /nets to nil/);
assert.equal(v(base, '23').outcome, 'skip');
// the list adds up: output GST of the dump = sales lines + what was left out
const left = base.list.filter(x => x.outcome === 'skip' || x.outcome === 'reversal').reduce((a, x) => a + x.tax, 0);
const made = base.docs.reduce((a, d) => a + (d.row[6] === 'CN' ? -1 : 1) * (d.row[12] + d.row[13] + d.row[14] + d.row[15]), 0);
assert.equal(Math.round((base.dumpOutput - left) * 100), Math.round(made * 100));
// a voucher type switched off, a single voucher excluded, a period
assert.equal(gc({ types: { 'Credit Note': 'out' } }).docs.length, 3);
assert.equal(v(gc({ types: { 'Credit Note': 'out' } }), 'CN-1').outcome, 'skip');
assert.equal(gc({ vouchers: { 'Sales|INV-1|02-04-2025': 'exclude' } }).docs.length, 3);
const per = gc({ from: '01-04-2025', to: '08-04-2025' });
assert.equal(per.docs.length, 2);
assert.equal(v(per, 'CN-1').reason, 'Outside the period you set');
// a journal type switched on brings a voucher in that is a tax journal by default: the payment with output tax has no revenue line, still none
assert.equal(gc({ types: { Payment: 'in' } }).docs.length, 4);
// every ledger and voucher type is listed
assert.ok(base.all.some(l => l.name === 'Sales' && l.vouchers === 3));
assert.ok(base.types.some(t => t.type === 'Journal' && t.vouchers === 3));
