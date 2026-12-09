// ITC summary vs 3B (Dec 2026, Tobin): the "Correct position" column on Recon_Purchases (suggested from the treatment and the 2B match,
// yours to change, kept on refresh), the helper columns the summary reads, and the ITC_Summary sheet. GSTR-9 never reads the position.
// Run: npx tsx test/itcsummary.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { buildItc, classify, readReconState } from '../src/engine/annual/build';
import { CatFacts, POS, defaultCategory, posByLabel } from '../src/engine/purchases/gstr9cat';
import { B2, layoutOf } from '../src/reports/reconsheets';
import { Reader, Workbook } from '../src/io/xlsx';

const facts = (o: Partial<CatFacts> = {}): CatFacts => ({
  gstin: '27AABCS1234F1Z5',
  name: 'SHARMA STEEL TRADERS',
  type: 'B2B',
  itcType: 'Inputs',
  status: 'Availed',
  claimFy: '2026-27',
  date: '15-10-2026',
  hasBooks: true,
  ...o,
});
const dc = (o: Partial<CatFacts> = {}) => defaultCategory(facts(o), '2026-27', '2027-28');

// ---- suggestions
assert.equal(dc().pos, POS.OK, 'credit taken, nothing wrong: eligible');
assert.equal(dc({ no2b: true }).pos, POS.NOT2B, 'taken, regular supplier, not in 2B');
assert.match(dc({ no2b: true }).why ?? '', /not in 2B/);
assert.equal(dc({ no2b: true, type: 'IMPG' }).pos, POS.OK, 'imports are not tested against 2B here');
assert.equal(dc({ name: 'GRAND HOTEL' }).pos, POS.BLOCKED, 'keyword: blocked');
assert.equal(dc({ elig: 'INELIG' }).pos, POS.INELIG);
assert.equal(dc({ hasBooks: false, avl: 'Y' }).pos, '', 'credit not taken: no position');
assert.equal(dc({ status: 'Reversed-Rule37' }).pos, '', 'already reversed: no exposure');
assert.equal(posByLabel(POS.BLOCKED)?.line, '1');
assert.equal(posByLabel(POS.NOT2B)?.line, '2');

// ---- in the workbook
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
  row('HT-1', 'GRAND HOTEL AND RESORTS', '27AAXXX0000A1Z1', 4000, 360, 360, 0),
  row('AT-9', 'ACME TOOLS', '27AAACA1234A1Z1', 10000, 900, 900, 0),
];
const r1 = await buildItc(tpl, files2b, '2026-27', { purchases: books, gstin: '27AAACD0000A1Z9', legalName: 'DEMO' });
let rd = await Reader.open(r1.bytes);
assert.equal(await layoutOf(rd), B2);
const at = async (sh: string, ref: string) => (await rd.get(sh, ref)).v;
assert.equal(await at('Recon_Purchases', 'BA18'), 'Correct position');
assert.equal(await at('Recon_Purchases', 'BF18'), 'Interest u/s 50 (estimate)');
assert.ok(rd.has('ITC_Summary'));
assert.equal(await at('ITC_Summary', 'B42'), 'Apr 2026');
assert.equal(await at('ITC_Summary', 'C53'), '03/2027');
assert.equal(await at('ITC_Summary', 'C6'), 'All');
assert.equal(await at('ITC_Summary', 'C7'), 0.18);
assert.equal(await at('ITC_Summary', 'C8'), 46477, '31 March 2027');
const find = async (re: RegExp) => {
  for (let r = 19; r < 30; r++) if (re.test(String((await rd.get('Recon_Purchases', 'AD' + r)).v ?? ''))) return r;
  return 0;
};
const hotel = await find(/B\|27AAXXX0000A1Z1/),
  acme = await find(/B\|27AAACA1234A1Z1/),
  sharma = await find(/B\|27AABCS1234F1Z5/);
assert.ok(hotel && acme && sharma);
assert.equal(await at('Recon_Purchases', 'BA' + hotel), POS.BLOCKED);
assert.equal(await at('Recon_Purchases', 'BA' + acme), POS.NOT2B);
assert.match(String(await at('Recon_Purchases', 'AS' + acme)), /not in 2B/);
assert.equal(await at('Recon_Purchases', 'BA' + sharma), POS.OK);
assert.ok(
  String((await rd.get('Recon_Purchases', 'BE' + hotel)).ftext).includes('INDEX(Lists!'),
  'short-reversal line is a formula',
);
assert.ok(
  String((await rd.get('Recon_Purchases', 'BF' + hotel)).ftext).includes('ITC_Summary!$C$7'),
  'interest reads the rate cell',
);
assert.ok(rd.has('Lists'));

// ---- your change is read back and kept; the rate and date you set on the summary carry over
const edited = await (async () => {
  const wb = await Workbook.open(r1.bytes);
  await wb.setCells('Recon_Purchases', { ['BA' + acme]: POS.OK, ['BA' + sharma]: 'Unpaid 180 days (rule 37)' });
  await wb.setCells('ITC_Summary', { C6: 'IGST', C7: 0.12 });
  return wb.save();
})();
rd = await Reader.open(edited);
const st = await readReconState(rd);
const idOf = (re: RegExp) => [...st.cat.keys()].find(k => re.test(k));
assert.equal(st.cat.get(idOf(/27AAACA1234A1Z1/)!)?.position, POS.OK);
assert.equal(st.cat.get(idOf(/27AABCS1234F1Z5/)!)?.position, 'Unpaid 180 days (rule 37)');
assert.equal(st.cat.get(idOf(/27AABCS1234F1Z5/)!)?.treatment, undefined, 'only the position is a choice');
assert.equal(st.cat.size, 2, 'the hotel row stays a suggestion');
const [wbIn] = await classify('ITC_Recon_x.xlsx', edited, noPdf);
const r2 = await buildItc(tpl, [wbIn], '2026-27', {});
rd = await Reader.open(r2.bytes);
assert.equal(await at('Recon_Purchases', 'BA' + acme), POS.OK, 'kept on refresh');
assert.equal(await at('Recon_Purchases', 'BA' + sharma), 'Unpaid 180 days (rule 37)');
assert.equal(await at('ITC_Summary', 'C6'), 'IGST');
assert.equal(await at('ITC_Summary', 'C7'), 0.12);

// ---- a workpaper made before the column existed loads, with the suggestions
const old = await (async () => {
  const wb = await Workbook.open(r1.bytes);
  await wb.setCells('Recon_Purchases', { BA18: 'GSTR-9 something else', ['BA' + acme]: POS.OK });
  return wb.save();
})();
assert.equal((await readReconState(await Reader.open(old))).cat.size, 0, 'no header, no position choices');
console.log('itcsummary ok');
