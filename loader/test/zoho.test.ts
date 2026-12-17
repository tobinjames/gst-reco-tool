// Zoho Books exports: Bills and Expenses are recognised by their headings and the register mapping is pre-filled; Manual Journals
// are read as a books ledger. Rows are synthetic (made up, same headings as a real Zoho export).
import assert from 'assert/strict';
import { Mapping, PURCHASE_FIELDS, colsOf, guessMappingFull, normalise } from '../src/engine/parse/register';
import { isAutoHeader, zohoKind, zohoPrepare } from '../src/engine/parse/zoho';
import { layoutOf, parseBooks } from '../src/engine/parse/flowbooks';

const GSTIN = '32AAAAA0000A1Z5';
const dflt = { noGstinZeroTax: 'EXEMPT', itcType: 'Inputs', status: 'Availed', claimFy: '2025-26', purNoGstin: 'RCM-UNREG' };
const mk = (hdr: string[], rows: Record<string, string>[]) => [hdr, ...rows.map(r => hdr.map(h => r[h] ?? ''))];
const apply = (rows: any[][]) => {
  const z = zohoPrepare(rows, 0)!;
  assert.ok(z, 'recognised');
  const map = { ...guessMappingFull(z.rows, 0, PURCHASE_FIELDS), ...z.map };
  return { z, map, n: normalise('purchases', z.rows, 0, map, dflt, '2025-26') };
};

// ---- Bills
const BILL = [
  'Bill Date',
  'Bill Number',
  'Vendor Name',
  'Item Total',
  'Tax Amount',
  'Item Type',
  'Source of Supply',
  'Destination of Supply',
  'GST Treatment',
  'GST Identification Number (GSTIN)',
  'HSN/SAC',
  'Usage unit',
  'Quantity',
  'Rate',
  'Tax Percentage',
  'Reference Invoice Type',
  'Supply Type',
  'ITC Eligibility',
  'Reverse Charge Tax Name',
  'Reverse Charge Tax Rate',
  'CGST',
  'SGST',
  'IGST',
  'CESS',
];
const bills = mk(BILL, [
  {
    'Bill Date': '2025-04-02',
    'Bill Number': 'A/1',
    'Vendor Name': 'Alpha',
    'Item Total': '1000',
    'Tax Amount': '180',
    'Item Type': 'goods',
    'Source of Supply': 'KL',
    'Destination of Supply': 'KL',
    'GST Treatment': 'business_gst',
    'GST Identification Number (GSTIN)': GSTIN,
    Rate: '500',
    'Tax Percentage': '18',
    'ITC Eligibility': 'eligible',
    CGST: '90',
    SGST: '90',
    IGST: '0',
    CESS: '0',
  },
  {
    'Bill Date': '2025-04-02',
    'Bill Number': 'A/1',
    'Vendor Name': 'Alpha',
    'Item Total': '500',
    'Tax Amount': '90',
    'Item Type': 'goods',
    'Source of Supply': 'KL',
    'Destination of Supply': 'KL',
    'GST Treatment': 'business_gst',
    'GST Identification Number (GSTIN)': GSTIN,
    Rate: '500',
    'Tax Percentage': '18',
    'ITC Eligibility': 'eligible',
    CGST: '45',
    SGST: '45',
    IGST: '0',
    CESS: '0',
  },
  // reverse charge on an unregistered supplier: Zoho has no tax amount, only the rate
  {
    'Bill Date': '2025-04-05',
    'Bill Number': 'R/9',
    'Vendor Name': 'Landlord',
    'Item Total': '10000',
    'Tax Amount': '0',
    'Item Type': 'service',
    'Source of Supply': 'KL',
    'Destination of Supply': 'KL',
    'GST Treatment': 'business_none',
    'Reverse Charge Tax Name': 'GST18',
    'Reverse Charge Tax Rate': '18',
    'ITC Eligibility': 'eligible',
  },
  {
    'Bill Date': '2025-04-06',
    'Bill Number': 'R/10',
    'Vendor Name': 'Out of state',
    'Item Total': '1000',
    'Tax Amount': '0',
    'Item Type': 'service',
    'Source of Supply': 'TN',
    'Destination of Supply': 'KL',
    'GST Treatment': 'business_none',
    'Reverse Charge Tax Name': 'IGST18',
    'Reverse Charge Tax Rate': '18',
    'ITC Eligibility': 'ineligible',
  },
]);
assert.equal(zohoKind(bills[0]), 'bill');
{
  const { z, n } = apply(bills);
  const hdr = z.rows[0];
  assert.equal(hdr.filter(isAutoHeader).length, 6, 'six worked-out columns added');
  const name = (id: string) => colsOf(z.map[id]).map(j => hdr[j]);
  assert.deepEqual(name('no'), ['[JJ] Invoice no.']);
  assert.deepEqual(name('date'), ['Bill Date']);
  assert.deepEqual(name('rate'), ['Tax Percentage'], 'item rate (Rate) is not the GST rate');
  assert.deepEqual(name('status'), ['ITC Eligibility']);
  assert.deepEqual(name('itctype'), ['Item Type']);
  assert.equal(z.map.dtype, undefined, '"Reference Invoice Type" is not a document type');
  const byNo = Object.fromEntries(n.rows.map(r => [r[1], r]));
  // columns: date, no, party, gstin, ptype, itc, status, claimFy, hsn, uqc, qty, rate, taxable, cgst, sgst, igst, cess
  assert.equal(n.rows.length, 3 + 1, 'one row per item line (added up later per invoice)');
  const r9 = byNo['R/9'];
  assert.equal(r9[4], 'RCM-UNREG');
  assert.deepEqual([r9[12], r9[13], r9[14], r9[15]], [10000, 900, 900, 0], 'RCM: CGST + SGST from the rate');
  const r10 = byNo['R/10'];
  assert.deepEqual([r10[12], r10[13], r10[14], r10[15]], [1000, 0, 0, 180], 'RCM across states: IGST');
  assert.equal(r10[6], 'Ineligible');
  assert.equal(byNo['A/1'][4], 'B2B');
  assert.equal(byNo['A/1'][11], 18);
}

// ---- Expenses
const EXP = [
  'Expense Date',
  'Expense Account',
  'Paid Through',
  'Vendor',
  'GST Treatment',
  'Source of Supply',
  'Destination of Supply',
  'GST Identification Number (GSTIN)',
  'Entry Number',
  'Is Inclusive Tax',
  'Tax Percentage',
  'CGST',
  'SGST',
  'IGST',
  'CESS',
  'Tax Amount',
  'ITC Eligibility',
  'Expense Type',
  'Expense Amount',
  'Total',
  'Reference#',
  'Reverse Charge Tax Name',
  'Reverse Charge Tax Rate',
  'HSN/SAC',
];
const exps = mk(EXP, [
  {
    'Expense Date': '2025-04-06',
    'Paid Through': 'Bank',
    'GST Treatment': 'out_of_scope',
    'Entry Number': '1',
    'Is Inclusive Tax': 'false',
    'Expense Amount': '3387',
    Total: '3387',
    'Expense Type': 'service',
  },
  {
    'Expense Date': '2025-12-01',
    'Paid Through': 'Bank',
    'GST Treatment': 'business_gst',
    'Entry Number': '2',
    'Is Inclusive Tax': 'true',
    'Tax Percentage': '18',
    'GST Identification Number (GSTIN)': GSTIN,
    'Reference#': 'INV-77',
    CGST: '4.5',
    SGST: '4.5',
    'Tax Amount': '9',
    'Expense Amount': '59',
    Total: '59',
    'ITC Eligibility': 'eligible',
    'Expense Type': 'service',
  },
  {
    'Expense Date': '2025-12-03',
    'Paid Through': 'Bank',
    'GST Treatment': 'business_gst',
    'Entry Number': '4',
    'Is Inclusive Tax': 'false',
    'Tax Percentage': '18',
    'GST Identification Number (GSTIN)': GSTIN,
    IGST: '18',
    'Tax Amount': '18',
    'Expense Amount': '118',
    Total: '118',
    'ITC Eligibility': 'eligible',
    'Expense Type': 'goods',
  },
  {
    'Expense Date': '2025-12-02',
    'Paid Through': 'Bank',
    'GST Treatment': 'business_gst',
    'Entry Number': '3',
    'Is Inclusive Tax': 'true',
    'Tax Percentage': '18',
    'GST Identification Number (GSTIN)': GSTIN,
    IGST: '18',
    'Tax Amount': '18',
    'Expense Amount': '118',
    Total: '118',
    'ITC Eligibility': 'eligible',
    'Expense Type': 'goods',
  },
]);
assert.equal(zohoKind(exps[0]), 'expense');
{
  const { n } = apply(exps);
  assert.equal(n.rows.length, 3, 'the expense outside GST is left out');
  const a = n.rows.find(r => r[1] === 'INV-77')!;
  assert.deepEqual([a[12], a[13], a[14], a[15]], [50, 4.5, 4.5, 0], 'Expense Amount is the invoice value: tax taken out');
  const b = n.rows.find(r => r[1] === '3')!;
  assert.ok(b, 'no supplier invoice no.: Zoho entry number');
  assert.deepEqual([b[12], b[15]], [100, 18]);
  assert.equal(n.stats.grossOff, 0, 'taxable + tax = Expense Amount');
  assert.deepEqual([n.rows.find(r => r[1] === '4')![12]], [100], 'also when Is Inclusive Tax is false');
}
// a normal register is left alone, and preparing twice does nothing
assert.equal(zohoPrepare(mk(['Date', 'Invoice No', 'Taxable Value'], [{ Date: '2025-04-01' }]), 0), null);
assert.equal(zohoPrepare(apply(bills).z.rows, 0), null);

// ---- Manual Journals are a books ledger (GST set-off entry)
const JH = [
  'Journal Number',
  'Journal Date',
  'Journal ID',
  'Journal Entity Type',
  'Reference Number',
  'Notes',
  'Debit',
  'Credit',
  'Account',
  'Contact Name',
];
const jrows = mk(JH, [
  {
    'Journal Number': '76',
    'Journal Date': '2025-09-23',
    'Journal ID': 'J1',
    'Journal Entity Type': 'Journal',
    Notes: 'GST setoff',
    Debit: '100',
    Credit: '0',
    Account: 'Output CGST',
  },
  {
    'Journal Number': '76',
    'Journal Date': '2025-09-23',
    'Journal ID': 'J1',
    'Journal Entity Type': 'Journal',
    Notes: 'GST setoff',
    Debit: '0',
    Credit: '100',
    Account: 'Input CGST',
  },
]);
assert.equal(layoutOf(jrows)?.fmt, 'zoho-gl');
const b = parseBooks('Journal.xlsx', jrows);
assert.equal(b.lines.length, 2);
assert.deepEqual(
  [b.lines[0].account, b.lines[0].dr, b.lines[0].date, b.lines[0].vchNo],
  ['Output CGST', 100, '23-09-2025', '76'],
);
assert.equal(b.lines[1].cr, 100);
console.log('zoho ok');

// ---- a bill saved without a Bill Number is still a purchase (numbered from date and supplier)
{
  const hdr = [
    'Bill Date',
    'Bill ID',
    'Bill Number',
    'Vendor Name',
    'Item Total',
    'Tax Amount',
    'Item Type',
    'Source of Supply',
    'Destination of Supply',
    'GST Treatment',
    'GST Identification Number (GSTIN)',
    'ITC Eligibility',
    'CGST',
    'SGST',
    'IGST',
    'CESS',
  ];
  const base = {
    'Vendor Name': 'Landlord',
    'Item Total': '31500',
    'Tax Amount': '5670',
    'Item Type': 'service',
    'Source of Supply': 'KL',
    'Destination of Supply': 'KL',
    'GST Treatment': 'business_gst',
    'GST Identification Number (GSTIN)': GSTIN,
    'ITC Eligibility': 'eligible',
    CGST: '2835',
    SGST: '2835',
    IGST: '0',
    CESS: '0',
  };
  const rows = mk(hdr, [
    { ...base, 'Bill Date': '03-04-2025', 'Bill ID': '1001' },
    { ...base, 'Bill Date': '03-05-2025', 'Bill ID': '1002' },
    { ...base, 'Bill Date': '02-10-2025', 'Bill ID': '1003', 'Bill Number': 'Rent Oct' },
  ]);
  const { n } = apply(rows);
  assert.equal(n.rows.length, 3, 'all three bills read, blank Bill Number or not');
  assert.deepEqual(n.rows.map(r => String(r[1])).sort(), [
    'NO-NUMBER 03-04-2025 Landlord',
    'NO-NUMBER 03-05-2025 Landlord',
    'Rent Oct',
  ]);
}

// ---- any register: a row with amounts, date and party but no invoice no. is kept and counted
{
  const hdr = ['Date', 'Invoice no', 'Supplier', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST'];
  const rows = [
    hdr,
    ['03-04-2025', '', 'Landlord', GSTIN, 31500, 2835, 2835, 0],
    ['03-04-2025', 'X/1', 'Beta', GSTIN, 100, 9, 9, 0],
    ['', '', '', '', 131600, 2844, 2844, 0],
  ];
  const map: Mapping = { date: 0, no: 1, party: 2, gstin: 3, taxable: 4, cgst: 5, sgst: 6, igst: 7 };
  const n = normalise('purchases', rows, 0, map, dflt, '2025-26');
  assert.equal(n.rows.length, 2, 'blank-number row kept, totals line (no date/party) not');
  assert.equal(n.stats.noNumber, 1);
}
