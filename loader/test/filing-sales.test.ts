// filing/sales: section code and return period proposals, tax split, register upload, manual entry, validation, saving
// without duplicates, locked periods. Run: npx tsx test/filing-sales.test.ts (or npm test for all)
import assert from 'assert/strict';
import { MemoryStore, gstinCheckChar, gstinOk, periodOfDate, withCheckChar } from '../src/filing/common';
import {
  applySales,
  blocking,
  deriveSection,
  fillRows,
  manualRows,
  planSales,
  salesFromRegister,
  validateSales,
} from '../src/filing/sales';
import { guessMappingFull, detectHeader, SALES_FIELDS } from '../src/register';

// ---- GSTIN check digit (27AAPFU0939F1ZV is the sample GSTIN used in GSTN's own documents)
assert.equal(gstinCheckChar('27AAPFU0939F1Z'), 'V');
assert.ok(gstinOk('27AAPFU0939F1ZV'));
assert.ok(!gstinOk('27AAPFU0939F1ZW'), 'wrong check digit');
assert.ok(!gstinOk('27AAPFU0939F1Z'), 'too short');
const OWN = withCheckChar('32AAACJ1234K1Z'); // client in Kerala
const KA = withCheckChar('29AAAAA0000A1Z'); // customer in Karnataka
const KL = withCheckChar('32BBBBB1111B1Z'); // customer in Kerala
assert.ok(gstinOk(OWN) && gstinOk(KA) && gstinOk(KL));
assert.equal(periodOfDate('2026-10-05'), '102026');
assert.equal(periodOfDate('2026-11-05', 'QRMP'), '122026');
assert.equal(periodOfDate('2027-01-31', 'QRMP'), '032027');

const ctx = { gstin: OWN, frequency: 'Monthly' as const };
const today = '2026-12-01';

// ---- section codes and tax split from a manual invoice
const mk = (o: any) =>
  manualRows({ docNo: 'INV1', docDate: '2026-10-05', lines: [{ rate: 18, taxable: 1000, hsn: '9983' }], ...o }, ctx, 'Anu', 't');
let [r] = mk({ partyGstin: KL, partyName: 'Local Co' });
assert.equal(r['Section Code'], 'b2b');
assert.deepEqual(
  [r.CGST, r['SGST/UTGST'], r.IGST, r['Supply Type'], r['Return Period'], r['Invoice Value']],
  [90, 90, 0, 'Intra', '102026', 1180],
);
[r] = mk({ partyGstin: KA, pos: '29' });
assert.deepEqual([r['Section Code'], r.IGST, r.CGST, r['Supply Type']], ['b2b', 180, 0, 'Inter']);
[r] = mk({ pos: '29', lines: [{ rate: 18, taxable: 200000, hsn: '9983' }] });
assert.equal(r['Section Code'], 'b2cl', 'inter-state, unregistered, above the limit');
[r] = mk({ pos: '29' });
assert.equal(r['Section Code'], 'b2cs', 'small inter-state sale to an unregistered customer');
[r] = mk({});
assert.equal(r['Section Code'], 'b2cs');
[r] = mk({ docType: 'Credit note', partyGstin: KA, pos: '29', originalDocNo: 'INV0' });
assert.equal(r['Section Code'], 'cdnr');
[r] = mk({ docType: 'Credit note' });
assert.equal(r['Section Code'], 'cdnur');
[r] = mk({ docType: 'Advance' });
assert.equal(r['Section Code'], 'at');
[r] = mk({ section: 'exp_wp', pos: '96', lines: [{ rate: 18, taxable: 500, hsn: '9983' }] });
assert.deepEqual([r['Section Code'], r['Supply Type'], r.IGST], ['exp_wp', 'Inter', 90], 'an export is IGST');
[r] = mk({ lines: [{ rate: 0, taxable: 300, hsn: '1001' }] });
assert.equal(r['Section Code'], 'nil');
assert.equal(deriveSection({ 'Doc Type': 'Invoice' }, 'SEZ-WP').code, 'sez_wp');
// two rate lines of one invoice: the invoice value is the value of the whole invoice and B2CL looks at that
const two = mk({
  pos: '29',
  lines: [
    { rate: 18, taxable: 60000, hsn: '9983' },
    { rate: 5, taxable: 30000, hsn: '9983' },
  ],
});
assert.equal(two.length, 2);
assert.equal(two[0]['Invoice Value'], 60000 * 1.18 + 30000 * 1.05);
assert.equal(two[0]['Section Code'], 'b2cl', 'together above the limit');

// ---- register upload
const reg: any[][] = [
  [
    'Invoice No',
    'Date',
    'Customer',
    'GSTIN',
    'Place of Supply',
    'Taxable Value',
    'CGST',
    'SGST',
    'IGST',
    'Rate',
    'HSN',
    'Section',
    'Return Period',
  ],
  ['A-1', '05-10-2026', 'Local Co', KL, '32', 1000, 90, 90, 0, 18, '9983', '', ''],
  ['A-2', '06-10-2026', 'Far Co', KA, '29', 500, 0, 0, 90, 18, '9983', '', ''],
  ['A-3', '07-10-2026', 'Walk-in', '', '32', 100, 2.5, 2.5, 0, 5, '1001', 'b2cs', '112026'],
  ['Total', '', '', '', '', 1600, 92.5, 92.5, 90, '', '', '', ''],
  ['A-4', '08-10-2026', 'Zero', '', '32', 0, 0, 0, 0, '', '', '', ''],
];
const header = detectHeader(reg, SALES_FIELDS);
const map = guessMappingFull(reg, header, SALES_FIELDS);
const res = salesFromRegister(reg, header, map, { ...ctx, fy: '2026-27', source: 'sales_oct.xlsx' });
assert.equal(res.rows.length, 3, 'the total line and the empty line are skipped');
assert.deepEqual(
  res.rows.map(x => x['Section Code']),
  ['b2b', 'b2b', 'b2cs'],
);
assert.deepEqual(
  res.rows.map(x => x['Return Period']),
  ['102026', '102026', '112026'],
  'a period given in the register is kept',
);
assert.equal(res.rows[0]['Doc Date'], '2026-10-05');
assert.equal(res.rows[0].Source, 'sales_oct.xlsx');
assert.ok(res.extras.includes('Section Code') && res.extras.includes('Return Period'));

// ---- validation
const ok = validateSales(res.rows, { ...ctx, today });
assert.deepEqual(blocking(ok), [], JSON.stringify(blocking(ok)));
const bad = (change: any, code: string, level: 'block' | 'warn' = 'block') => {
  const issues = validateSales([{ ...res.rows[0], ...change }], { ...ctx, today });
  assert.ok(
    issues.some(i => i.code === code && i.level === level),
    `${code}: ${JSON.stringify(issues.map(i => i.code))}`,
  );
  assert.ok(issues.find(i => i.code === code)!.fix.length > 5, 'every issue says how to fix it');
};
bad({ 'Party GSTIN': '32BBBBB1111B1ZZ' }, 'gstin-bad');
bad({ 'Party GSTIN': '' }, 'gstin-missing');
bad({ 'Party GSTIN': OWN }, 'gstin-self');
bad({ 'Doc No': 'INV/2026-27/0000001' }, 'doc-no-long');
bad({ 'Doc No': 'A 1#' }, 'doc-no-chars');
bad({ 'Doc Date': '2027-01-01' }, 'date-future');
bad({ 'Doc Date': 'x' }, 'date-bad');
bad({ POS: '99' }, 'pos-bad');
bad({ IGST: 90 }, 'heads-intra');
bad({ POS: '29' }, 'heads-inter');
bad({ 'Rate %': 17 }, 'rate-odd', 'warn');
bad({ CGST: 10 }, 'value-mismatch', 'warn');
bad({ 'Taxable Value': -5 }, 'negative');
bad({ 'Section Code': 'zzz' }, 'section-unknown');
bad({ 'Section Code': 'b2cs' }, 'gstin-in-b2c', 'warn');
bad({ 'Doc Date': '2026-11-05' }, 'period-differs', 'warn');
bad(
  {
    'Section Code': 'b2cs',
    'Party GSTIN': '',
    'Supply Type': 'Inter',
    POS: '29',
    CGST: 0,
    'SGST/UTGST': 0,
    IGST: 90,
    'Invoice Value': 200000,
  },
  'b2cl-limit',
);
const dup = validateSales([res.rows[0], res.rows[0]], { ...ctx, today });
assert.ok(dup.some(i => i.code === 'duplicate'));

// ---- saving: plan, apply, re-upload shows a diff, nothing is silently duplicated, locked periods refuse
const store = new MemoryStore(() => '2026-12-01T10:00:00Z');
let plan = await planSales(store, res.rows);
assert.deepEqual([plan.added.length, plan.changed.length, plan.unchanged, plan.missing.length], [3, 0, 0, 0]);
const done = await applySales(store, plan, { who: 'Anu', source: 'sales_oct.xlsx' }, '2026-12-01T10:00:00Z');
assert.equal(done.added, 3);
assert.equal((await store.readRows('Sales')).length, 3);
assert.ok((await store.readRows('SignOff')).length >= 2, 'one entry per period touched');
// the same file again: everything unchanged, nothing added
plan = await planSales(store, res.rows);
assert.deepEqual([plan.added.length, plan.unchanged], [0, 3]);
// a corrected file: one changed amount, one invoice gone, one new
const next = fillRows(
  [
    { ...res.rows[0], 'Taxable Value': 1100, CGST: 99, 'SGST/UTGST': 99, 'Invoice Value': 0 },
    res.rows[2],
    { ...res.rows[0], 'Doc No': 'A-9', 'Return Period': '102026', 'Invoice Value': 0 },
  ],
  ctx,
);
plan = await planSales(store, next);
assert.deepEqual(
  [plan.added.length, plan.changed.length, plan.unchanged, plan.missing.map(r => r['Doc No'])],
  [1, 1, 1, ['A-2']],
);
await applySales(store, plan, { who: 'Anu' });
assert.equal((await store.readRows('Sales')).length, 4, 'changes and voids only when asked');
await applySales(store, await planSales(store, next), { who: 'Anu', applyChanges: true, voidMissing: true });
const rows = await store.readRows('Sales');
assert.equal(rows.find(r => r['Doc No'] === 'A-1')!['Taxable Value'], 1100);
assert.equal(rows.find(r => r['Doc No'] === 'A-2')!.Status, 'Void');
assert.equal(rows.length, 4, 'rows are voided, never removed');
// a filed period refuses
await store.lockPeriod('102026', 'gstr1');
plan = await planSales(store, [{ ...next[2], 'Doc No': 'A-10' }]);
assert.deepEqual([plan.added.length, plan.locked.length], [0, 1]);
console.log('filing-sales tests passed');
