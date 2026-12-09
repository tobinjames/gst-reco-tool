// Purchase invoices from a GL dump (no purchase register), then matched to 2B. Synthetic vouchers, in the Tally voucher-dump layout.
import assert from 'assert/strict';
import { BookLine } from '../src/flow/types';
import { parseBooks } from '../src/flow/books';
import { effectiveAccMap, parseLedgerMaster, purchasesFromGl } from '../src/glpurchases';
import { reconPurchases } from '../src/recon';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
type L = [string, string, string, string, string, string, number];
// [id, type, date, no, party, account, amount] (Tally dump: debit negative)
const lines: L[] = [
  // purchase journal with TDS: supplier credited net of TDS
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Professional Fees', -10000],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'CGST Receivable', -900],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'SGST Receivable', -900],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'TDS Payable', 200],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Alpha Services', 11600],
  // interstate purchase, typo in the ledger name
  ['v2', 'Journal', '2025-04-05', '11', 'Beta Traders', 'Office Expenses', -5000],
  ['v2', 'Journal', '2025-04-05', '11', 'Beta Traders', 'IGST Recievable', -900],
  ['v2', 'Journal', '2025-04-05', '11', 'Beta Traders', 'Beta Traders', 5900],
  // bank charges: no party ledger, the bank is named on the voucher
  ['v3', 'Payment', '2025-04-06', '12', 'Test Bank', 'Bank Charges', -100],
  ['v3', 'Payment', '2025-04-06', '12', 'Test Bank', 'CGST Receivable', -9],
  ['v3', 'Payment', '2025-04-06', '12', 'Test Bank', 'SGST Receivable', -9],
  ['v3', 'Payment', '2025-04-06', '12', 'Test Bank', 'Test Bank', 118],
  // a sales voucher that credits a GST receivable ledger: not a purchase
  ['v4', 'Sales-New', '2025-04-07', '13', 'Buyer', 'Buyer', -118],
  ['v4', 'Sales-New', '2025-04-07', '13', 'Buyer', 'IGST Recievable', 18],
  ['v4', 'Sales-New', '2025-04-07', '13', 'Buyer', 'Sales', 100],
  // debit note: tax credited, supplier debited
  ['v5', 'Journal', '2025-04-09', '14', 'Alpha Services', 'Alpha Services', -1180],
  ['v5', 'Journal', '2025-04-09', '14', 'Alpha Services', 'Professional Fees', 1000],
  ['v5', 'Journal', '2025-04-09', '14', 'Alpha Services', 'CGST Receivable', 90],
  ['v5', 'Journal', '2025-04-09', '14', 'Alpha Services', 'SGST Receivable', 90],
  // tax set-off journal: GST ledgers only, no supplier
  ['v6', 'Journal', '2025-04-10', '15', '', 'IGST Payable', -50],
  ['v6', 'Journal', '2025-04-10', '15', '', 'IGST Recievable', 50],
  // salary payable on the other side: not a supplier
  ['v7', 'Journal', '2025-04-11', '16', 'Staff - Salary Payable', 'Staff Welfare', -1000],
  ['v7', 'Journal', '2025-04-11', '16', 'Staff - Salary Payable', 'CGST Receivable', -90],
  ['v7', 'Journal', '2025-04-11', '16', 'Staff - Salary Payable', 'SGST Receivable', -90],
  ['v7', 'Journal', '2025-04-11', '16', 'Staff - Salary Payable', 'Staff - Salary Payable', 1180],
];
const rows = [H, ...lines.map(l => [l[0], l[1], l[2], l[3], l[4], l[5], l[6], ''])];
const bf = parseBooks('gl.csv', rows);
assert.equal(bf.format, 'tally-dump');

const g = purchasesFromGl([bf], '2025-26');
const by = (name: string) => g.rows.filter(r => r[2] === name);
// Alpha: the invoice (taxable = the debit side, not the TDS-reduced credit) and the debit note
assert.deepEqual(
  by('Alpha Services').map(r => [r[0], r[12], r[13], r[14], r[15]]),
  [
    ['02-04-2025', 10000, 900, 900, 0],
    ['09-04-2025', -1000, -90, -90, 0],
  ],
);
// IGST ledger spelled "Recievable" is still input tax
assert.deepEqual([by('Beta Traders')[0][12], by('Beta Traders')[0][15]], [5000, 900]);
// bank charges: the bank is the supplier
assert.equal(by('Test Bank').length, 1);
// not invoices: the sales voucher is skipped, the set-off journal and the salary payable entry are listed without a supplier
assert.equal(g.rows.length, 4);
assert.equal(new Set(g.rows.map(r => r[1])).size, 4, 'every invoice has its own number');
assert.deepEqual(g.nonInvoice.map(x => x.voucher).sort(), ['Journal 15', 'Journal 16']);
assert.equal(g.noGstin, 4);

// ledger master: GSTIN, and a group that says who is a supplier
const master = parseLedgerMaster([
  ['Ledger Name', 'Parent', 'GSTIN/UIN', 'State'],
  ['Alpha Services', 'Sundry Creditors', '32AABCA1234F1Z5', 'Kerala'],
  ['Beta Traders', 'Sundry Creditors', '27AABCB1234F1Z5', 'Maharashtra'],
  ['Test Bank', 'Bank Accounts', '', ''],
  ['Staff - Salary Payable', 'Current Liabilities', '', ''],
])!;
assert.equal(master.length, 4);
const g2 = purchasesFromGl([bf], '2025-26', master);
assert.equal(by('Alpha Services')[0][3], '');
assert.equal(g2.rows.find(r => r[2] === 'Alpha Services')![3], '32AABCA1234F1Z5');
assert.equal(g2.rows.find(r => r[2] === 'Beta Traders')![3], '27AABCB1234F1Z5');
assert.equal(g2.noGstin, 1); // the bank
// a purchase register is not a ledger master
assert.equal(parseLedgerMaster([['Date', 'Supplier', 'GSTIN', 'Invoice No', 'Taxable']]), null);

// matched to 2B: tax and date within the tolerances, by GSTIN (no invoice number in the GL)
const tb = (no: string, date: string, t: number, c: number, s: number, i: number, g: string) => [
  '8A',
  t,
  c,
  s,
  i,
  0,
  '2B',
  '2025-26',
  '042025',
  'B2B',
  g,
  'X',
  'INV',
  no,
  date,
  '2025-26',
  'Y',
  'N',
  '',
];
const twob = [
  tb('AS/001', '02-04-2025', 10000, 900, 900, 0, '32AABCA1234F1Z5'),
  tb('BT-77', '05-04-2025', 5000, 0, 0, 900, '27AABCB1234F1Z5'),
];
const r = reconPurchases(g2.rows, twob, '2025-26', '2026-27', new Map(), new Map(), []);
assert.equal(r.stats.matched, 2);
assert.equal(r.stats.twoBOnly, 0);
// the account mapping decides what carries ITC (the same choices as the GST ledger flow tab)
const am = effectiveAccMap([bf]);
assert.equal(am['IGST Recievable'].type, 'input'); // the typo is guessed as input tax
assert.equal(am['IGST Payable'].type, 'output');
assert.ok(!am['Professional Fees']);
const noIgst = purchasesFromGl([bf], '2025-26', [], { ...am, 'IGST Recievable': { type: 'output', head: 'IGST' } });
assert.equal(noIgst.rows.filter(r => r[2] === 'Beta Traders').length, 0);
const other = purchasesFromGl([bf], '2025-26', [], { 'Office Expenses': { type: 'input', head: 'IGST' } });
assert.equal(other.rows.length, 1); // any ledger the user marks as input tax counts
console.log('gl purchases ok');
