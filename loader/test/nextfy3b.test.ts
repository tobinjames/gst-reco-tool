// Next-FY GSTR-3B (April-October) in the annual return: only Table 4 is kept, as NY4A1..NY4D2 rows of RAW_3B, for the checks
// of GSTR-9 Tables 12 / 13 (ICAI Technical Guide on GSTR-9, Nov 2026, pp.92-94); a return filed after 30 November is warned.
// Run: npx tsx test/nextfy3b.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { InFile, buildWorkbook } from '../src/engine/annual/build';
import { ThreeB } from '../src/engine/parse/gstr3b';
import { Reader } from '../src/io/xlsx';

const FY = '2025-26';
const tb = (period: string, arnDate: string, rows: [string, number][]): InFile => {
  const t: ThreeB = {
    gstin: '32AAACJ1234K1Z5',
    legalName: 'DEMO',
    year: '',
    month: '',
    period,
    arn: '',
    arnDate,
    rows: rows.map(([key, igst]) => ({ key, amt: [0, 0, 0, igst, 0], info: ['', period, arnDate, key, 'demo'] })),
    pay: [],
    problems: [],
  };
  return { name: `3b_${period}.pdf`, kind: 'GSTR-3B', threeB: t, period } as InFile;
};
const tpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
const files = [
  tb('042025', '20/05/2025', [
    ['4A5', 1000],
    ['3.1a', 5000],
  ]),
  tb('052026', '20/06/2026', [
    ['4A5', 300],
    ['4B2', 40],
    ['3.1a', 9000],
  ]),
  tb('112026', '20/12/2026', [['4A5', 77]]), // November of next FY: outside the window
  tb('102026', '05/12/2026', [['4A5', 20]]), // October, filed after 30 November: kept, warned
];
const r = await buildWorkbook(tpl, files, FY, { gstin: '32AAACJ1234K1Z5' });
const rd = await Reader.open(r.bytes);
const keys: Record<string, number> = {};
for (let i = 6; i < 30; i++) {
  const k = String((await rd.get('RAW_3B', 'A' + i)).v ?? '');
  if (k) keys[k] = (keys[k] ?? 0) + Number((await rd.get('RAW_3B', 'E' + i)).v ?? 0);
}
assert.equal(keys['4A5'], 1000, 'this FY 3B as before');
assert.equal(keys['NY4A5'], 320, 'next-FY April-October 4A, November left out');
assert.equal(keys['NY4B2'], 40);
assert.ok(!('NY3.1a' in keys), 'only Table 4 of the next-FY 3B');
assert.ok(
  r.warns.some(w => /after 30 November 2026/.test(w.msg)),
  'late next-FY 3B is warned',
);
assert.ok(r.warns.some(w => /112026 is not in FY 2025-26 or April-October 2026-27/.test(w.msg)));
console.log('next-FY 3B ok');
