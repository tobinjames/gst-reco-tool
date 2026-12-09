// A General Ledger export with Posting Date / Account / Debit (INR) / Credit (INR) is a GL dump, not a purchase register (synthetic rows).
import assert from 'assert/strict';
import { layoutOf, looksLikeBooks, parseBooks } from '../src/engine/parse/flowbooks';

const rows = [
  ['Query Report'],
  [
    'Posting Date',
    'Account',
    'Debit (INR)',
    'Credit (INR)',
    'Balance (INR)',
    'Voucher Type',
    'Voucher No',
    'Against Account',
    'Party',
    'Supplier Invoice No',
  ],
  ["'Opening'", '', 0, 0, 100],
  ['2025-04-16', '222003 - Output Tax SGST - JR', 0, 90, 10, 'Sales Invoice', 'SI1', 'C1', '', ''],
  ['2025-04-20', '353204 - GST Cash Ledger - JR', 50, 0, 60, 'Journal Entry', 'JV1', 'Bank', '', ''],
  ['2025-04-21', '353201 - Input Tax CGST - JR', 20, 0, 80, 'Purchase Invoice', 'PI1', 'Vendor', 'Vendor', 'INV9'],
];
assert.equal(layoutOf(rows)?.fmt, 'zoho-gl');
assert.ok(looksLikeBooks(rows));
const b = parseBooks('gl.xlsx', rows);
assert.equal(b.lines.length, 3);
assert.deepEqual(
  b.lines.map(l => [l.account.slice(0, 6), l.dr, l.cr]),
  [
    ['222003', 0, 90],
    ['353204', 50, 0],
    ['353201', 20, 0],
  ],
);
// a purchase register has no Debit / Credit pair, so it is still not taken for a ledger
assert.ok(!looksLikeBooks([['Date', 'Supplier', 'GSTIN', 'Taxable', 'CGST']]));
console.log('erpnext gl ok');
