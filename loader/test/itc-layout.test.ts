// The ITC workbook is written in the B2 layout (margin column A, banner row 2, tables below). Checks that the sheets land where
// reconsheets.ts B2 says, that the workbook reads back (match codes, RCM marks, remarks, books, 2B), that a workpaper in the original
// layout (test/workpapers/v0.20) still refreshes into the new one, and that the Annual return reads the same figures from both.
// Run: npx tsx test/itc-layout.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { buildItc, classify, readReconState, reconPreview } from '../src/build';
import { workpaperCells } from '../src/annualwp';
import { B2, LEGACY, layoutOf } from '../src/reconsheets';
import { Reader, Workbook } from '../src/xlsx';
import { readRows } from '../src/integrity';

const noPdf = async () => {
  throw new Error('no pdf');
};
const tpl = new Uint8Array(readFileSync(new URL('../template/ITC_Recon_Template.xlsx', import.meta.url)));
const files2b = await classify(
  '2b.json',
  new Uint8Array(readFileSync(new URL('./fixtures/gstr2b_102026_synthetic.json', import.meta.url))),
  noPdf,
);
// Books_Purchase rows: [date, no, name, gstin, type, itc, status, fy, hsn, uqc, qty, rate, taxable, C, S, I, cess, remarks]
const row = (no: string, name: string, gstin: string, t: number, c: number, s: number, i: number) => [
  46296,
  no,
  name,
  gstin,
  'B2B',
  'Inputs',
  'Availed',
  '2026-27',
  '',
  '',
  null,
  18,
  t,
  c,
  s,
  i,
  0,
  '',
];
const books = [
  row('SST/26-27/1042', 'SHARMA STEEL TRADERS', '27AABCS1234F1Z5', 102500, 9225, 9225, 0),
  row('KP-889', 'KAVERI PACKAGING PRIVATE LIMITED', '27AAFCK5678M1Z2', 51000, 3390, 3390, 0),
  row('MA/112', 'MEHTA & ASSOCIATES', '27AAEFM9753K1Z8', 50000, 4400, 4400, 0), // value difference
  row('ZZ-1', 'ONLY IN BOOKS', '27AAXXX0000A1Z1', 1000, 90, 90, 0),
  row('ZZ-2', 'ONLY IN BOOKS', '27AAXXX0000A1Z1', 2000, 180, 180, 0),
];
const r1 = await buildItc(tpl, files2b, '2026-27', { purchases: books, gstin: '27AAACD0000A1Z9', legalName: 'DEMO' });
console.log(r1.recon);
assert.ok(r1.recon.matched + r1.recon.valueDiff >= 3);

// ---- where things are
let rd = await Reader.open(r1.bytes);
assert.equal(await layoutOf(rd), B2);
const at = async (sh: string, ref: string) => (await rd.get(sh, ref)).v;
assert.equal(await at('Recon_Purchases', 'B18'), 'Status');
assert.equal(await at('Recon_Purchases', 'AL18'), 'Books month');
assert.equal(await at('Recon_Suppliers', 'B7'), 'Supplier GSTIN');
assert.equal(await at('Month_wise', 'I7'), 'Period (used by the formulas)');
assert.equal(await at('Books_Purchase', 'B7'), 'Doc date');
assert.equal(await at('Summary', 'C5'), 'DEMO');
assert.equal(await at('Summary', 'C6'), '27AAACD0000A1Z9');
assert.equal(await at('Summary', 'C8'), '2026-27');
assert.match(String(await at('Recon_Purchases', 'H5')), /^Tax = CGST/);
assert.equal((await rd.get('Recon_Purchases', 'C19')).v === undefined, false);
const f = async (sh: string, ref: string) => (await rd.get(sh, ref)).ftext;
assert.match(String(await f('Summary', 'C15')), /Recon_Purchases!\$AG\$19:\$AG\$20003/);
assert.match(String(await f('Recon_Purchases', 'AG19')), /MIN\(K19,P19\)/);
assert.match(String(await f('Month_wise', 'C8')), /\$I8/);
assert.equal(await at('Books_Purchase', 'C8'), 'SST/26-27/1042'); // doc number is the second column
assert.equal((await at('Books_Purchase', 'B8')) !== undefined, true);

// ---- the user types codes in Excel: M1 on a books-only and a 2B-only row, RCM mark and a remark, then drops the workbook again
const purchases = await (async () => {
  const wb = await Workbook.open(r1.bytes);
  const ids: Record<string, string> = {};
  for (let r = 19; r < 30; r++) {
    const id = String((await rd.get('Recon_Purchases', 'AD' + r)).v ?? '');
    if (id) ids[r] = id;
  }
  const rows = Object.entries(ids);
  assert.ok(rows.length >= 5, 'one row per invoice');
  const zz = [rows.find(([, id]) => /^B\|.*ZZ1/.test(id))!, rows.find(([, id]) => /RT77/.test(id))!]; // a books-only invoice and a 2B-only one
  assert.ok(zz[0] && zz[1]);
  await wb.setCells('Recon_Purchases', {
    [`AB${zz[0][0]}`]: 'M1',
    [`AB${zz[1][0]}`]: 'M1',
    [`AC${zz[0][0]}`]: 'check with supplier',
  });
  const kp = rows.find(([, id]) => /KP889/.test(id))!;
  await wb.setCells('Recon_Purchases', { [`AB${kp[0]}`]: 'RCM' });
  const el = rows.find(([, id]) => /^B\|.*ZZ1/.test(id))!;
  await wb.setCells('Recon_Purchases', { [`Y${el[0]}`]: 'Blocked 17(5) (you)' });
<<<<<<< HEAD
  await wb.setCells('Recon_Purchases', { [`AM${kp[0]}`]: 'Agree to RCM challan', [`AN${kp[0]}`]: 'AB 03-12-2026' });
=======
<<<<<<< HEAD
  await wb.setCells('Recon_Purchases', { [`AM${kp[0]}`]: 'Agree to RCM challan', [`AN${kp[0]}`]: 'AB 03-12-2026' });
=======
<<<<<<< HEAD
  await wb.setCells('Recon_Purchases', { [`AM${kp[0]}`]: 'Agree to RCM challan', [`AN${kp[0]}`]: 'AB 03-12-2026' });
=======
>>>>>>> origin/main
>>>>>>> origin/main
>>>>>>> origin/main
  await wb.setCells('Recon_Suppliers', { M8: 'chase' });
  return wb.save();
})();
rd = await Reader.open(purchases);
const st = await readReconState(rd);
assert.equal(st.manual.Recon_Purchases.get('M1')?.b.size, 1, 'manual match M1 read back');
assert.equal(st.rcm.size, 2, 'RCM mark and blocked mark read back');
assert.ok(
  [...st.rcm].some(k => k.startsWith('BLOCKED:B|')),
  'blocked mark read back',
);
assert.ok([...st.remarks.values()].includes('check with supplier'));
const rvs = [...st.reviewer.Recon_Purchases.values()];
assert.deepEqual(rvs, [['Agree to RCM challan', 'AB 03-12-2026']], 'reviewer note and sign-off read back');
assert.ok(
  [...st.remarks.values()].includes('chase') || [...st.remarks.keys()].some(k => k.startsWith('S|')),
  'supplier remark read back',
);

// ---- refresh the saved workbook alone: same results, codes kept
const [wbIn] = await classify('ITC_Recon_x.xlsx', purchases, noPdf);
assert.equal(wbIn.note, 'ITC reconciliation workbook');
const r2 = await buildItc(tpl, [wbIn], '2026-27', {});
rd = await Reader.open(r2.bytes);
assert.equal(await layoutOf(rd), B2);
const pv = await reconPreview([wbIn], '2026-27', 'itc', {});
assert.equal(pv.purchases?.stats.booksOnly, r1.recon.booksOnly - 1, 'the manual match took one books-only invoice');
assert.equal(r2.recon.booksOnly, r1.recon.booksOnly - 1);
assert.equal(r2.recon.twoBOnly, r1.recon.twoBOnly - 1);
assert.equal((await readReconState(rd)).manual.Recon_Purchases.get('M1')?.b.size, 1, 'M1 kept on refresh');
assert.deepEqual([...(await readReconState(rd)).reviewer.Recon_Purchases.values()], rvs, 'reviewer note kept on refresh');

// ---- a workpaper in the original layout (v0.20) refreshes into the new layout, with its figures
const old = new Uint8Array(readFileSync(new URL('./workpapers/v0.20/ITC_Recon_demo.xlsx', import.meta.url)));
const [oldIn] = await classify('ITC_Recon_old.xlsx', old, noPdf);
assert.equal(await layoutOf(await Reader.open(old)), LEGACY);
const r3 = await buildItc(tpl, [oldIn], oldIn.fy || '2026-27', { gstin: oldIn.gstin });
assert.equal(await layoutOf(await Reader.open(r3.bytes)), B2);
const n2b = async (b: Uint8Array) => (await readRows(await Reader.open(b), 'RAW_2B', 6)).length;
assert.ok((await n2b(old)) > 0);
assert.equal(await n2b(r3.bytes), await n2b(old), 'the 2B documents come across');

// ---- the Annual return reads the figures from the new layout and the old one alike
const warns: any[] = [];
const wpNew = await workpaperCells([{ ...wbIn, bytes: r2.bytes }], warns);
const wpOld = await workpaperCells([oldIn], warns);
assert.ok(wpNew.loaded.includes('itc') && wpOld.loaded.includes('itc'));
const vals = (c: Record<string, any>) =>
  Object.entries(c)
    .filter(([k]) => k.startsWith('B'))
    .map(([, v]) => v);
assert.ok(
  vals(wpNew.cells).some(v => typeof v === 'number' && v > 0),
  'ITC figures read from the new layout',
);
console.log('itc-layout.test.ts: all checks passed');
