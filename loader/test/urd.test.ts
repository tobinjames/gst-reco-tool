// Supplier tagged as unregistered (URD): its invoices are left out of the 2B comparison, kept as the Match code URD / URDN on every
// row of the supplier, read back from the workpaper, and carried into the GSTR-9 category (6C with RCM; no-ITC treatment without).
// Run: npx tsx test/urd.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { buildItc, classify, readReconState } from '../src/engine/annual/build';
import { NATURES, TREAT, keysOf, natureOf } from '../src/engine/purchases/gstr9cat';
import { urdKeys, urdMarkOf } from '../src/engine/purchases/recon';
import { Reader } from '../src/io/xlsx';

// ---- keys
assert.deepEqual(urdKeys('', 'Ravi Kumar & Sons'), ['N:ravikumarsons']);
assert.deepEqual(urdKeys('27aabcs1234f1z5', 'Sharma'), ['27AABCS1234F1Z5', 'N:sharma']);
assert.equal(urdMarkOf(new Set(['URD:N:ravikumar']), '', 'RAVI  KUMAR'), 'URD');
assert.equal(urdMarkOf(new Set(['URDN:27AABCS1234F1Z5']), '27AABCS1234F1Z5', 'x'), 'URDN');
assert.equal(urdMarkOf(new Set(['RCM:B|x|1']), '', 'RAVI'), '');

// ---- the tags are kept per client and saved in the ITC and Annual workpapers
import { tabKeys } from '../src/case/state';
assert.ok(tabKeys('itc', '32aawfv0912e1z9', '2025-26').includes('jjurd:32AAWFV0912E1Z9'));
assert.ok(tabKeys('annual', '32AAWFV0912E1Z9', '2025-26').includes('jjurd:32AAWFV0912E1Z9'));
assert.ok(!tabKeys('flow', '32AAWFV0912E1Z9', '2025-26').some(k => k.startsWith('jjurd:')));

const noPdf = async () => {
  throw new Error('no pdf');
};
const tpl = new Uint8Array(readFileSync(new URL('../template/ITC_Recon_Template.xlsx', import.meta.url)));
const files2b = await classify(
  '2b.json',
  new Uint8Array(readFileSync(new URL('./fixtures/gstr2b_102026_synthetic.json', import.meta.url))),
  noPdf,
);
const row = (no: string, name: string, gstin: string, t: number, c: number, s: number, i: number) => [
  46296,
  no,
  name,
  gstin,
  '',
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
  row('R-1', 'RAVI KUMAR TRANSPORT', '', 10000, 450, 450, 0),
  row('R-2', 'RAVI KUMAR TRANSPORT', '', 20000, 900, 900, 0),
  row('F-9', 'FREELANCE ADVOCATE', '', 5000, 450, 450, 0),
];
const decisions = (marks: string[]) => ({
  purchases: { manual: new Map(), keepApart: new Set<string>(), rcm: new Set(marks), cat: new Map() },
});
const build = (marks: string[]) =>
  buildItc(tpl, files2b, '2026-27', {
    purchases: books,
    gstin: '27AAACD0000A1Z9',
    legalName: 'DEMO',
    decisions: decisions(marks),
  });

const r1 = await build(['URD:N:ravikumartransport', 'URDN:N:freelanceadvocate']);
let rd = await Reader.open(r1.bytes);
const at = async (sh: string, ref: string) => (await rd.get(sh, ref)).v;
const find = async (needle: string) => {
  needle = needle.replace(/[^A-Za-z0-9]/g, '');
  for (let r = 19; r < 40; r++)
    if (
      String((await rd.get('Recon_Purchases', 'AD' + r)).v ?? '')
        .replace(/[^A-Za-z0-9|]/g, '')
        .toUpperCase()
        .includes(needle.toUpperCase())
    )
      return r;
  return 0;
};
const [rv1, rv2, fl] = [await find('R-1'), await find('R-2'), await find('F-9')];
assert.ok(rv1 && rv2 && fl);
for (const r of [rv1, rv2, fl]) {
  assert.equal(await at('Recon_Purchases', 'B' + r), 'Not compared (RCM / ISD / imports)', 'not compared with 2B');
  assert.match(String(await at('Recon_Purchases', 'B' + r)), /^Not compared/);
}
assert.equal(await at('Recon_Purchases', 'AB' + rv1), 'URD');
assert.equal(await at('Recon_Purchases', 'AB' + rv2), 'URD');
assert.equal(await at('Recon_Purchases', 'AB' + fl), 'URDN');
assert.equal(await at('Recon_Purchases', 'C' + rv1), 'Unregistered supplier (tagged)');
// GSTR-9 category: RCM -> 6C, availed; no RCM -> no ITC taken, no Table 6 / 8 key
assert.equal(natureOf(String(await at('Recon_Purchases', 'AO' + rv1)))?.code, '6C-ip');
assert.equal(await at('Recon_Purchases', 'AP' + rv1), TREAT.AVAILED);
assert.equal(natureOf(String(await at('Recon_Purchases', 'AO' + fl)))?.code, '6B-ip');
assert.equal(await at('Recon_Purchases', 'AP' + fl), TREAT.NOITC);
assert.equal(keysOf({ nature: String(await at('Recon_Purchases', 'AO' + fl)), treatment: TREAT.NOITC }).key, '', 'no GSTR-9 key');
// the compared supplier is untouched
const sh = await find('SST/26-27/1042');
assert.doesNotMatch(String(await at('Recon_Purchases', 'B' + sh)), /^Not compared/);
assert.equal(natureOf(String(await at('Recon_Purchases', 'AO' + sh)))?.code, NATURES[0].code);

// ---- read back from the saved workpaper: the tag of every row, and no stray ineligible mark from the URDN status
const st = await readReconState(rd);
assert.ok(st.rcm.has('URD:N:ravikumartransport'));
assert.ok(st.rcm.has('URDN:N:freelanceadvocate'));
assert.ok(![...st.rcm].some(k => k.startsWith('INELIG:')), 'no stray ineligible mark');

// ---- refresh from the saved workpaper keeps the tags; removing a tag in the Loader puts the invoices back into the comparison
const [wbIn] = await classify('ITC_Recon_x.xlsx', r1.bytes, noPdf);
const r2 = await buildItc(tpl, [wbIn], '2026-27', {});
rd = await Reader.open(r2.bytes);
assert.equal(await at('Recon_Purchases', 'AB' + fl), 'URDN', 'kept on refresh');
assert.equal(await at('Recon_Purchases', 'AB' + rv1), 'URD', 'kept on refresh');
const st2 = new Set(st.rcm);
for (const k of ['URD:N:ravikumartransport', 'URDN:N:freelanceadvocate']) st2.delete(k);
const r3 = await buildItc(tpl, [wbIn], '2026-27', { decisions: decisions([...st2]) });
rd = await Reader.open(r3.bytes);
const back = await find('R-1');
assert.notEqual(await at('Recon_Purchases', 'AB' + back), 'URD', 'tag removed');
assert.equal(await at('Recon_Purchases', 'B' + back), 'In books, not in 2B', 'compared again');
console.log('urd ok');
