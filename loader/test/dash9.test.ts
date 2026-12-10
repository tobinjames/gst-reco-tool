// GSTR-9 summary dashboard: reads a saved annual workbook (values in the To-be-filed / source columns and the Checks sheet)
// Run: npx tsx test/dash9.test.ts (or npm test for all)
import assert from 'assert/strict';
import ROWMAP from '../src/engine/annual/rowmap.json';
import { areaOf, dash9Html, readDash9 } from '../src/engine/annual/dash9';
import { writeBook } from '../src/io/xlsxbook';
import type { C } from '../src/io/xlsxbook';

const M = ROWMAP as unknown as Record<string, [string, number]>;
const col = (c: string) => c.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
const put = (rows: C[][], ref: string, v: C) => {
  const [, c, r] = ref.match(/^([A-Z]+)(\d+)$/)!;
  while (rows.length < +r) rows.push([]);
  rows[+r - 1][col(c) - 1] = v;
};
const out: C[][] = [],
  itc: C[][] = [],
  basic: C[][] = [],
  checks: C[][] = [];
put(basic, 'C6', '32AAACJ1234K1Z5');
put(basic, 'C7', '2025-26');
// 4A: taxable 1000 / tax 180 as per returns and to be filed; books 1100 / 198 (a gap)
for (const [c, v] of Object.entries({
  J: 1000,
  K: 90,
  L: 90,
  M: 0,
  N: 0,
  O: 1100,
  P: 99,
  Q: 99,
  R: 0,
  S: 0,
  Y: 1000,
  Z: 90,
  AA: 90,
  AB: 0,
  AC: 0,
}))
  put(out, c + M['4A'][1], v);
put(out, 'B' + M['4A'][1], 'Supplies to un-registered persons (B2C)');
put(itc, 'Y' + M['6J'][1], 0);
put(itc, 'Z' + M['6J'][1], 12);
const chk: [string, number, string, string][] = [
  ['6J difference (I - A2) - Central tax', 12, 'Check', 'Explain it'],
  ['8D difference [A-(B+C)] - Central tax', 5, 'Review', 'Explain in working'],
  ['Table 9 payable vs 4N tax - Integrated', 0, 'OK', ''],
  ['Sales in books, not in GSTR-1 - taxable (Recon_Sales)', 300, 'Review', 'Report through Table 10'],
];
chk.forEach(([t, v, s, e], i) => {
  put(checks, 'B' + (6 + i), t);
  put(checks, 'C' + (6 + i), v);
  put(checks, 'D' + (6 + i), s);
  put(checks, 'E' + (6 + i), e);
});
const bytes = await writeBook([
  { name: 'Basic', rows: basic },
  { name: M['4A'][0], rows: out },
  { name: M['6J'][0], rows: itc },
  { name: 'Checks', rows: checks },
]);
const d = await readDash9(bytes);
assert.equal(d.gstin, '32AAACJ1234K1Z5');
assert.equal(d.fy, '2025-26');
assert.equal(d.ok, 1);
assert.equal(d.unavailable, 0);
assert.deepEqual(
  d.issues.map(i => [i.level, i.area]),
  [
    ['Check', 'ITC'],
    ['Review', 'ITC'],
    ['Review', 'Revenue'],
  ],
);
const a = d.rows.find(r => r.key === '4A')!;
assert.deepEqual(a.vals.final, { tx: 1000, tax: 180 });
assert.deepEqual(a.vals.books, { tx: 1100, tax: 198 });
assert.equal(a.vals.portal, null, 'a source the workbook has no figure for stays empty');
assert.equal(d.rows.find(r => r.key === '6J')!.vals.final!.tax, 12);
const html = dash9Html(d);
assert.ok(html.includes('Supplies to un-registered persons'));
assert.ok(!html.includes('Portal pre-filled'), 'a source column with no figures is not shown');
assert.ok(html.includes('nothing here stops the JSON'.replace('nothing', 'Nothing')) || html.includes('Every line is a warning'));
assert.equal(areaOf('Purchases in 2B, not in books - tax'), 'ITC');
assert.equal(areaOf('Invalid HSN codes in Table 17'), 'Other');
// not a GSTR-9 workbook
await assert.rejects(readDash9(await writeBook([{ name: 'X', rows: [['a']] }])), /not the GSTR-9 workbook/);

// a workbook that has not been through Excel: no cached values, the tool works the figures out from the formulas
const r4a = M['4A'][1];
const ex: C[][] = [];
put(ex, 'B' + r4a, 'Supplies to un-registered persons (B2C)');
put(ex, 'D' + r4a, 'Returns');
put(ex, 'J' + r4a, { f: `SUMIFS('RAW_GSTR1'!$B:$B,'RAW_GSTR1'!$A:$A,"4A")` });
put(ex, 'K' + r4a, { f: `SUMIFS('RAW_GSTR1'!$C:$C,'RAW_GSTR1'!$A:$A,"4A")` });
put(ex, 'O' + r4a, { f: `SUMIFS('Books_Sales'!$S:$S,'Books_Sales'!$Q:$Q,"4A")` });
put(ex, 'Y' + r4a, { f: `IF($D${r4a}="Portal",E${r4a},IF($D${r4a}="Books",O${r4a},J${r4a}))+T${r4a}` });
put(ex, 'Z' + r4a, { f: `IF($D${r4a}="Portal",F${r4a},IF($D${r4a}="Books",P${r4a},K${r4a}))+U${r4a}` });
const g1: C[][] = [['Key', 'Taxable']];
put(g1, 'A6', '4A');
put(g1, 'B6', 400);
put(g1, 'C6', 36);
put(g1, 'A7', '4A');
put(g1, 'B7', 600);
put(g1, 'C7', 54);
put(g1, 'A8', '4B');
put(g1, 'B8', 999);
const bs: C[][] = [];
put(bs, 'Q6', { f: 'IF(F6="B2C","4A","?")' });
put(bs, 'F6', 'B2C');
put(bs, 'S6', { f: 'IF(Q6="",0,N(L6)*R6)' });
put(bs, 'L6', 1100);
put(bs, 'R6', { f: 'IFERROR(INDEX(Map!$D:$D,MATCH(F6,Map!$A:$A,0)),1)' });
const mp: C[][] = [];
put(mp, 'A6', 'B2C');
put(mp, 'D6', 1);
const exChecks: C[][] = [];
put(exChecks, 'B6', 'Table 9 payable vs 4N tax - Integrated');
put(exChecks, 'C6', { f: `ABS('${M['4A'][0]}'!Z${r4a}-90)` });
put(exChecks, 'D6', { f: 'IF(ABS(C6)<1,"OK","Check")' });
const exBasic: C[][] = [];
put(exBasic, 'C6', '32AAACJ1234K1Z5');
put(exBasic, 'C7', '2025-26');
const exBytes = await writeBook([
  { name: 'Basic', rows: exBasic },
  { name: M['4A'][0], rows: ex },
  { name: 'RAW_GSTR1', rows: g1 },
  { name: 'Books_Sales', rows: bs },
  { name: 'Map', rows: mp },
  { name: 'Checks', rows: exChecks },
]);
const e = await readDash9(exBytes);
assert.equal(e.fromFormulas, true);
const e4a = e.rows.find(r => r.key === '4A')!;
assert.deepEqual(e4a.vals.returns, { tx: 1000, tax: 90 });
assert.deepEqual(e4a.vals.final, { tx: 1000, tax: 90 });
assert.deepEqual(e4a.vals.books, { tx: 1100, tax: 0 });
assert.equal(e.ok, 1, 'the Checks status formula is worked out too');
assert.ok(dash9Html(e).includes('not been through Excel'));
console.log('dash9 ok');

// reviewer summary (findings from the Checks lines, answers kept apart from the workbook)
{
  const { findingsFromIssues, tally, tablesOf, sortFindings } = await import('../src/engine/review/findings');
  const fs = sortFindings(findingsFromIssues(d.issues));
  assert.deepEqual(
    fs.map(f => [f.severity, f.form]),
    [
      ['must', '9'],
      ['explain', '9'],
      ['explain', '9'],
    ],
  );
  assert.equal(fs[0].target.sheet, 'Checks');
  assert.equal(fs[0].target.row, 6, 'the row of the Checks line');
  assert.equal(findingsFromIssues(d.issues)[0].id, fs.find(f => f.title.startsWith('6J'))!.id, 'ids do not depend on order');
  assert.ok(fs[0].id.startsWith('A-'));
  assert.deepEqual(tablesOf('9C 7G - un-reconciled taxable turnover'), ['7G']);
  assert.deepEqual(tablesOf('Table 13 more than next-FY GSTR-3B 4A (Apr-Oct)'), ['Table 13', '4A']);
  assert.deepEqual(tally(fs, {}, '9'), { must: 1, explain: 2, info: 0, signed: 0 });
  assert.deepEqual(tally(fs, { [fs[1].id]: { s: 'Explained', r: 'ok' } }, '9'), { must: 1, explain: 1, info: 0, signed: 1 });
  assert.equal(tally(fs, {}, '9C').must, 0);
  const h = dash9Html(d);
  assert.ok(h.includes('Reviewer summary') && h.includes('data-fid="' + fs[0].id + '"'));
}

// answers on the Reviewer sheet are read back by id
{
  const { findingsFromIssues } = await import('../src/engine/review/findings');
  const id = findingsFromIssues(d.issues)[0].id;
  const rv: C[][] = [];
  put(rv, 'J6', id);
  put(rv, 'H6', 'Explained');
  put(rv, 'I6', 'Booked in Jan');
  put(rv, 'J7', 'A-zzz');
  put(rv, 'H7', 'Open');
  const b2 = await writeBook([
    { name: 'Basic', rows: basic },
    { name: M['4A'][0], rows: out },
    { name: M['6J'][0], rows: itc },
    { name: 'Checks', rows: checks },
    { name: 'Reviewer', rows: rv },
  ]);
  const d2 = await readDash9(b2);
  assert.deepEqual(d2.answers, { [id]: { s: 'Explained', r: 'Booked in Jan' } });
  assert.deepEqual(d.answers, {}, 'an old workbook without the sheet has no answers');
}

// findings from the Workpapers sheet: coverage, differences, figures that should be nil
{
  const { findingsFromWorkpapers } = await import('../src/engine/review/findings');
  const { allFindings } = await import('../src/engine/annual/dash9');
  const W = (await import('../src/engine/annual/wprows.json')).default as Record<string, number>;
  const wpRows: C[][] = [];
  put(wpRows, 'F' + W.itc, 'ITC_Recon_x.xlsx · saved 2026-12-01');
  put(wpRows, 'F' + W.rev, 'Not loaded');
  put(wpRows, 'F' + W.flow, 'Flow_x.xlsx');
  put(wpRows, 'B' + W.itc_avail, 1000);
  put(wpRows, 'D' + W.itc_avail, -250);
  put(wpRows, 'H' + W.itc_avail, 'Look at');
  put(wpRows, 'B' + W.itc_books, 500);
  put(wpRows, 'H' + W.itc_books, 'OK');
  put(wpRows, 'B' + W.flow_liab_unx, 4200);
  put(wpRows, 'B' + W.flow_fix, 2);
  put(wpRows, 'B' + W.flow_cash_unx, 0);
  put(wpRows, 'B' + W.liab_3b, 90000);
  put(wpRows, 'B' + W.liab_books, 95000);
  put(wpRows, 'D' + W.liab_books, -5000);
  put(wpRows, 'H' + W.liab_books, 'Look at');
  const b3 = await writeBook([
    { name: 'Basic', rows: basic },
    { name: M['4A'][0], rows: out },
    { name: M['6J'][0], rows: itc },
    { name: 'Checks', rows: checks },
    { name: 'Workpapers', rows: wpRows },
  ]);
  const d3 = await readDash9(b3);
  const f = findingsFromWorkpapers(d3.workpapers!);
  const by = (id: string) => f.find(x => x.id === id);
  assert.ok(
    by('X-COV-rev') && !by('X-COV-itc') && !by('X-COV-flow'),
    'only the workpaper that is not loaded is a coverage finding',
  );
  assert.equal(by('X-COV-rev')!.severity, 'info');
  assert.equal(by('W-itc_avail')!.amount, -250);
  assert.ok(!by('W-itc_books'), 'a line marked OK is not a finding');
  assert.equal(by('W-flow_liab_unx')!.amount, 4200);
  assert.equal(by('W-flow_fix')!.severity, 'must');
  assert.ok(!by('W-flow_cash_unx'), 'nil is not a finding');
  assert.equal(by('F-LIAB')!.amount, -5000, 'output tax in books vs 3B');
  assert.equal(by('F-LIAB')!.target.sheet, 'Workpapers');
  assert.ok(allFindings(d3).length > f.length, 'Checks lines and workpaper findings are one list');
  assert.equal(d.workpapers, null, 'a workbook without the sheet has no workpaper findings');
}

// checks that live only on the Reviewer sheet, and the ones the Loader works out
{
  const { lateReturns, rateIssues } = await import('../src/engine/review/extras');
  // monthly filer: April 2025 due 20 May; filed 25 May = 5 days late; May filed on time
  const late = lateReturns([
    { period: '042025', arnDate: '25/05/2025' },
    { period: '052025', arnDate: '19/06/2025' },
    { period: '122025', arnDate: '22/01/2026' },
  ]);
  assert.equal(late.value, 2);
  assert.ok(late.detail.startsWith('Apr 2025: 5 days') && late.detail.includes('Dec 2025: 2 days'));
  // a quarterly filer has until the 24th
  assert.equal(lateReturns([{ period: '062025', arnDate: '24/07/2025' }]).value, 0);
  const rates = rateIssues([
    { family: 'B2B', num: 'A1', rate: 18, amt: [1000, 90, 90, 0, 0] },
    { family: 'B2B', num: 'A2', rate: 18, amt: [1000, 0, 0, 120, 0] },
    { family: 'B2B', num: 'A3', rate: 17, amt: [1000, 0, 0, 170, 0] },
    { family: 'B2CS', num: '', rate: '5/12', amt: [1000, 0, 0, 999, 0] },
    { family: 'NIL', num: '', rate: 0, amt: [500, 0, 0, 0, 0] },
  ]);
  assert.equal(rates.value, 2);
  assert.ok(rates.detail.includes('B2B A2') && rates.detail.includes('not a GST rate'));
  const rv: C[][] = [];
  put(rv, 'J6', 'N-NEXTFY');
  put(rv, 'B6', 'To explain');
  put(rv, 'C6', 'GSTR-9');
  put(rv, 'D6', 'Supplies reported next year');
  put(rv, 'E6', 1234);
  put(rv, 'M6', 'Revenue');
  put(rv, 'J7', 'N-RATE');
  put(rv, 'B7', 'To explain');
  put(rv, 'E7', 3);
  put(rv, 'K7', 'B2B A2: tax 120');
  put(rv, 'L7', 'count');
  put(rv, 'J8', 'N-9C-5A');
  put(rv, 'B8', 'OK');
  put(rv, 'J9', 'N-LATE3B');
  put(rv, 'B9', 'Not computed');
  const bx = await writeBook([
    { name: 'Basic', rows: basic },
    { name: M['4A'][0], rows: out },
    { name: 'Checks', rows: checks },
    { name: 'Reviewer', rows: rv },
  ]);
  const dx = await readDash9(bx);
  assert.deepEqual(
    dx.extras.map(f => [f.id, f.severity, f.amount, f.unit, f.source]),
    [
      ['N-NEXTFY', 'explain', 1234, 'rupees', 'Revenue'],
      ['N-RATE', 'explain', 3, 'count', 'Annual'],
    ],
    'OK and Not computed rows are not findings',
  );
  assert.equal(dx.extras[1].detail, 'B2B A2: tax 120');
  assert.deepEqual(d.extras, [], 'no Reviewer sheet, no extra findings');
}
