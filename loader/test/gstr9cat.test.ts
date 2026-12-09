// GSTR-9 category of an ITC item (nature and treatment), independent of the 2B status: defaults, vendor-name keywords, what is written
// to Recon_Purchases, and that a value the user changes in Excel is read back as a choice and kept on refresh.
// Run: npx tsx test/gstr9cat.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { buildItc, classify, readReconState, reconPreview } from '../src/engine/annual/build';
import {
  CatFacts,
  NATURES,
  TREAT,
  TREATMENTS,
  booksColumns,
  defaultCategory,
  keysOf,
  keywordHit,
  natureByCode,
  natureOf,
} from '../src/engine/purchases/gstr9cat';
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

// ---- defaults
let c = dc();
assert.equal(natureOf(c.nature)?.code, '6B-ip');
assert.equal(c.treatment, TREAT.AVAILED);
assert.equal(natureOf(dc({ type: '', itcType: '', hsn: '998313' }).nature)?.code, '6B-is', 'SAC 99.. is a service');
assert.equal(dc({ type: '', itcType: '' }).nsrc, 'Assumed');
assert.equal(natureOf(dc({ type: 'IMPG', itcType: 'Capital Goods' }).nature)?.code, '6E-cg');
assert.equal(natureOf(dc({ type: 'IMPS' }).nature)?.code, '6F');
assert.equal(natureOf(dc({ type: 'ISD' }).nature)?.code, '6G');
assert.equal(natureOf(dc({ type: 'RCM-UNREG', gstin: '' }).nature)?.code, '6C-ip');
assert.equal(natureOf(dc({ rcmMarked: true }).nature)?.code, '6D-ip', 'RCM marked, registered supplier');
assert.equal(natureOf(dc({ type: '', hasBooks: false, section: 'IMPG' }).nature)?.code, '6E-ip', 'from the 2B section');
assert.equal(dc({ hasBooks: false }).treatment, TREAT.TOCLASS, 'only in 2B: to classify');
assert.equal(dc({ hasBooks: false, avl: 'N' }).treatment, TREAT.INELIG_NA);
assert.equal(dc({ status: 'Not availed' }).treatment, 'Not availed');
assert.equal(dc({ status: 'Reversed-Rule42' }).treatment, 'Reversed - rule 42');
assert.equal(dc({ status: 'Ineligible' }).treatment, TREAT.INELIG_NA);
assert.equal(dc({ claimFy: '2027-28' }).treatment, TREAT.NEXTFY);
assert.equal(dc({ date: '20-03-2026' }).treatment, TREAT.EARLIER, 'document of the previous FY');
assert.equal(dc({ elig: 'BLOCKED' }).treatment, TREAT.BLOCKED, 'the older mark');

// ---- vendor-name keywords
assert.equal(keywordHit('Grand Hotel & Resorts', ['hotel']), 'hotel');
assert.equal(keywordHit('Photel Industries', ['hotel']), undefined, 'a word, not a piece of one');
c = dc({ name: 'THE LEELA HOTELS PVT LTD' });
assert.equal(c.treatment, TREAT.BLOCKED);
assert.equal(c.tsrc, 'Keyword');
assert.match(c.why ?? '', /Keyword: hotel/);
assert.equal(dc({ name: 'ABC GIFT HOUSE' }).treatment, TREAT.INELIG);
assert.equal(
  dc({ name: 'GRAND HOTEL', status: 'Not availed' }).treatment,
  'Not availed',
  'the register says not availed: no keyword',
);
assert.equal(
  defaultCategory(facts({ name: 'GRAND HOTEL' }), '2026-27', '2027-28', { on: false, blocked: ['hotel'], ineligible: [] })
    .treatment,
  TREAT.AVAILED,
  'keywords switched off',
);

// ---- keys and the annual workbook's columns
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: 'Availed' }), { key: '6B-ip', t7: '' });
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: 'Reversed - rule 42' }), { key: '6B-ip', t7: '7C' });
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: 'Not availed' }), { key: '8E', t7: '' });
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: TREAT.BLOCKED_NA }), { key: '8F', t7: '' });
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: TREAT.NEXTFY }), { key: '8C', t7: '' });
// next-FY claims by nature (ICAI TG Nov 2026): imports -> 8H1, RCM / ISD / import of services -> 13 only
assert.deepEqual(keysOf({ nature: natureByCode('6E-ip')!.label, treatment: TREAT.NEXTFY }), { key: '8H1', t7: '' });
assert.deepEqual(keysOf({ nature: natureByCode('6D-is')!.label, treatment: TREAT.NEXTFY }), { key: '13', t7: '' });
assert.deepEqual(keysOf({ nature: natureByCode('6G')!.label, treatment: TREAT.NEXTFY }), { key: '13', t7: '' });
// availed and reversed this FY, reclaimed next FY: Table 6 + 7H (and 13 in the annual workbook, by ITC Status)
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: 'Reversed - other, reclaimed in next FY' }), {
  key: '6B-ip',
  t7: '7H',
});
assert.equal(
  booksColumns({ nature: NATURES[0].label, treatment: 'Reversed - other, reclaimed in next FY' }, '2026-27').status,
  'Reversed-Other, reclaimed next FY',
);
assert.deepEqual(keysOf({ nature: NATURES[0].label, treatment: 'Reversal of previous-year ITC (Table 12)' }), {
  key: '',
  t7: '12',
});
assert.deepEqual(booksColumns({ nature: NATURES[3].label, treatment: 'Reversed - rule 38' }, '2027-28'), {
  supply: 'RCM-UNREG',
  itcType: 'Inputs',
  status: 'Reversed-Rule38',
  claimFy: '',
});
assert.equal(new Set(TREATMENTS.map(t => t.label)).size, TREATMENTS.length, 'treatment labels are unique');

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
  row('KP-889', 'KAVERI PACKAGING PRIVATE LIMITED', '27AAFCK5678M1Z2', 51000, 3390, 3390, 0),
  row('HT-1', 'GRAND HOTEL AND RESORTS', '27AAXXX0000A1Z1', 4000, 360, 360, 0),
];
const r1 = await buildItc(tpl, files2b, '2026-27', { purchases: books, gstin: '27AAACD0000A1Z9', legalName: 'DEMO' });
let rd = await Reader.open(r1.bytes);
assert.equal(await layoutOf(rd), B2);
const at = async (sh: string, ref: string) => (await rd.get(sh, ref)).v;
assert.equal(await at('Recon_Purchases', 'AO18'), 'GSTR-9 nature');
assert.equal(await at('Recon_Purchases', 'AP18'), 'GSTR-9 treatment');
assert.equal(await at('Recon_Purchases', 'AW18'), 'Net ITC CGST');
assert.ok(rd.has('GSTR9_Bridge') && rd.has('RAW_3B') && rd.has('Lists'));
assert.equal(await at('GSTR9_Bridge', 'B52'), 'Apr 2026');
assert.equal(await at('GSTR9_Bridge', 'C63'), '03/2027');
// find the hotel row
let hotel = 0,
  sharma = 0;
for (let r = 19; r < 30; r++) {
  const id = String((await rd.get('Recon_Purchases', 'AD' + r)).v ?? '');
  if (/B\|27AAXXX0000A1Z1/.test(id)) hotel = r;
  if (/B\|27AABCS1234F1Z5/.test(id)) sharma = r;
}
assert.ok(hotel && sharma);
assert.equal(await at('Recon_Purchases', 'AP' + hotel), TREAT.BLOCKED, 'hotel: blocked by keyword');
assert.match(String(await at('Recon_Purchases', 'AS' + hotel)), /Keyword: hotel/);
assert.equal(await at('Recon_Purchases', 'AP' + sharma), TREAT.AVAILED);
assert.equal(await at('Recon_Purchases', 'AO' + sharma), NATURES[0].label);
assert.equal(
  String((await rd.get('Recon_Purchases', 'AT' + sharma)).ftext).includes('INDEX(Lists!'),
  true,
  'key is a formula over Lists',
);
// a blocked item is not claimable: its status carries the mark
assert.match(String(await at('Recon_Purchases', 'Y' + hotel)), /^Blocked/);

// ---- the user changes the treatment of the hotel row and the nature of another in Excel; it is read back and kept
const edited = await (async () => {
  const wb = await Workbook.open(r1.bytes);
  await wb.setCells('Recon_Purchases', { ['AP' + hotel]: 'Reversed - section 17(5)', ['AO' + sharma]: NATURES[2].label });
  return wb.save();
})();
rd = await Reader.open(edited);
const st = await readReconState(rd);
const hotelId = [...st.cat.keys()].find(k => k.startsWith('B|27AAXXX0000A1Z1'));
assert.ok(hotelId, 'choice read back for the hotel row');
assert.equal(st.cat.get(hotelId!)?.treatment, 'Reversed - section 17(5)');
assert.equal(st.cat.get(hotelId!)?.nature, undefined, 'the nature was left as suggested: not a choice');
assert.equal(st.cat.size, 2, 'two choices (hotel treatment, other nature); rows left as suggested stay defaults');
const [wbIn] = await classify('ITC_Recon_x.xlsx', edited, noPdf);
const r2 = await buildItc(tpl, [wbIn], '2026-27', {});
rd = await Reader.open(r2.bytes);
assert.equal(await at('Recon_Purchases', 'AP' + hotel), 'Reversed - section 17(5)', 'kept on refresh');
// a choice that is not blocked / ineligible clears the keyword's exclusion from the claimable ITC
assert.doesNotMatch(String(await at('Recon_Purchases', 'Y' + hotel)), /^Blocked/);
const pv = await reconPreview([wbIn], '2026-27', 'itc', {});
assert.ok(pv.saved.purchases.cat?.size === 2);
console.log('gstr9cat ok');

// ---- the Annual return takes the category into Books_Purchase (Supply Type / ITC Type / ITC Status)
{
  const { buildWorkbook } = await import('../src/engine/annual/build');
  const atpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
  const g1 = await classify(
    'g1.json',
    new Uint8Array(readFileSync(new URL('./cases/annual-synthetic/gstr1_102026_synthetic.json', import.meta.url))),
    noPdf,
  );
  const cat = new Map([['B|27AAFCK5678M1Z2|KP889', { nature: NATURES[4].label, treatment: 'Reversed - rule 42' }]]);
  const r = await buildWorkbook(atpl, [...files2b, ...g1], '2026-27', {
    gstin: '27AAACD0000A1Z9',
    purchases: books,
    decisions: { purchases: { manual: new Map(), keepApart: new Set(), rcm: new Set(), cat } },
  });
  const ard = await Reader.open(r.bytes);
  let found = false;
  for (let i = 6; i < 12; i++) {
    if (String((await ard.get('Books_Purchase', 'B' + i)).v) === 'KP-889') {
      found = true;
      assert.equal((await ard.get('Books_Purchase', 'E' + i)).v, 'RCM-UNREG');
      assert.equal((await ard.get('Books_Purchase', 'G' + i)).v, 'Reversed-Rule42');
    }
  }
  assert.ok(found, 'annual Books_Purchase carries the category of the document');
}
console.log('annual ok');

// ---- reversal lines and rule 42 of the ITC workpaper reach the annual Books_Purchase as REVERSAL lines (Table 7 / 12 only)
{
  const { buildWorkbook } = await import('../src/engine/annual/build');
  const { readReversals } = await import('../src/engine/purchases/reversals');
  const wb = await Workbook.open(r1.bytes);
  await wb.setCells('Reversals', { B8: '10/2026', C8: 'Reversed - rule 43', D8: 'asset A', E8: 100, F8: 100 });
  await wb.setCells('Reversals', { B9: '13/2026', C9: 'Reversed - rule 43', E9: 5 }); // bad month: warned, not carried
  const itcBytes = await wb.save();
  const rv = await readReversals(await Reader.open(itcBytes));
  assert.equal(rv.lines.length, 1);
  assert.deepEqual(rv.lines[0].amt, [100, 100, 0, 0]);
  assert.equal(rv.warns.length, 1);
  const [itcIn] = await classify('ITC_Recon_x.xlsx', itcBytes, noPdf);
  const atpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
  const g1 = await classify(
    'g1.json',
    new Uint8Array(readFileSync(new URL('./cases/annual-synthetic/gstr1_102026_synthetic.json', import.meta.url))),
    noPdf,
  );
  const r = await buildWorkbook(atpl, [...files2b, ...g1, itcIn], '2026-27', { gstin: '27AAACD0000A1Z9', purchases: books });
  const ard = await Reader.open(r.bytes);
  let rev = 0;
  for (let i = 6; i < 20; i++) {
    if (String((await ard.get('Books_Purchase', 'E' + i)).v) === 'REVERSAL') {
      rev = i;
      assert.equal((await ard.get('Books_Purchase', 'G' + i)).v, 'Reversed-Rule43');
      assert.equal((await ard.get('Books_Purchase', 'N' + i)).v, 100);
      assert.equal((await ard.get('Books_Purchase', 'O' + i)).v, 100);
    }
  }
  assert.ok(rev, 'the reversal line is in the annual Books_Purchase');
}
console.log('reversals ok');

// ---- Annual return: reversals typed in the Loader become REVERSAL lines when no Input Reco workpaper is loaded; the workpaper wins
{
  const { buildWorkbook } = await import('../src/engine/annual/build');
  const wb = await Workbook.open(r1.bytes);
  await wb.setCells('Reversals', { B8: '10/2026', C8: 'Reversed - rule 43', D8: 'from workpaper', E8: 100 });
  const [itcIn] = await classify('ITC_Recon_x.xlsx', await wb.save(), noPdf);
  const atpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
  const g1 = await classify(
    'g1.json',
    new Uint8Array(readFileSync(new URL('./cases/annual-synthetic/gstr1_102026_synthetic.json', import.meta.url))),
    noPdf,
  );
  const typed = [{ period: '11/2026', rule: 'Reversed - rule 43', narration: 'typed', amt: [7, 7, 0, 0] }];
  const revRows = async (bytes: Uint8Array) => {
    const ard = await Reader.open(bytes);
    const out: number[] = [];
    for (let i = 6; i < 20; i++)
      if (String((await ard.get('Books_Purchase', 'E' + i)).v) === 'REVERSAL')
        out.push(+(await ard.get('Books_Purchase', 'N' + i)).v!);
    return out;
  };
  const a = await buildWorkbook(atpl, [...files2b, ...g1], '2026-27', {
    gstin: '27AAACD0000A1Z9',
    purchases: books,
    reversals: typed,
  });
  assert.deepEqual(await revRows(a.bytes), [7], 'typed line without a workpaper');
  const b = await buildWorkbook(atpl, [...files2b, ...g1, itcIn], '2026-27', {
    gstin: '27AAACD0000A1Z9',
    purchases: books,
    reversals: typed,
  });
  assert.deepEqual(await revRows(b.bytes), [100], 'the Input Reco workpaper wins over typed lines');
  const c = await buildWorkbook(atpl, [...files2b, ...g1], '2026-27', { gstin: '27AAACD0000A1Z9', purchases: books });
  assert.deepEqual(await revRows(c.bytes), [], 'nothing typed, nothing added');
}
console.log('annual typed reversals ok');

// ---- reversals typed in the Loader are written to the Reversals sheet (replacing lines already there) and read back
{
  const { readReversals } = await import('../src/engine/purchases/reversals');
  const lines = [
    { period: '10/2026', rule: 'Reversed - rule 43', narration: 'asset A', amt: [100, 100, 0, 0] },
    { period: '11/2026', rule: 'Reversed - rule 38', narration: '', amt: [0, 0, 50, 0] },
  ];
  const r = await buildItc(tpl, [], '2026-27', { reversals: lines });
  const rv = await readReversals(await Reader.open(r.bytes));
  assert.equal(rv.lines.length, 2);
  assert.deepEqual(rv.lines[0].amt, [100, 100, 0, 0]);
  assert.equal(rv.lines[1].rule, 'Reversed - rule 38');
  const [wbIn] = await classify('ITC_Recon_y.xlsx', r.bytes, noPdf);
  const r3 = await buildItc(tpl, [wbIn], '2026-27', { reversals: [lines[1]] });
  assert.equal((await readReversals(await Reader.open(r3.bytes))).lines.length, 1, 'replaced, not appended');
  const r4 = await buildItc(tpl, [wbIn], '2026-27', {});
  assert.equal((await readReversals(await Reader.open(r4.bytes))).lines.length, 2, 'untouched when the card is not used');
}
console.log('reversals card ok');
