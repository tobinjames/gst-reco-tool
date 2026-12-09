// GSTR-9 summary dashboard: reads a saved annual workbook (values in the To-be-filed / source columns and the Checks sheet)
// Run: npx tsx test/dash9.test.ts (or npm test for all)
import assert from 'assert/strict';
import ROWMAP from '../src/rowmap.json';
import { areaOf, dash9Html, readDash9 } from '../src/dash9';
import { writeBook } from '../src/xlsxbook';
import type { C } from '../src/xlsxbook';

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
assert.equal(d.uncalculated, 0);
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
console.log('dash9 ok');
