// Annual return: the "Compare sales" rows go to the Revenue_Compare sheet; a workbook without the rows leaves the sheet empty,
// and the GSTR-9 figures do not depend on it.
// Run: npx tsx test/revcompare.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { buildWorkbook } from '../src/engine/annual/build';
import { Reader } from '../src/io/xlsx';

const tpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
const gstin = '32AAACJ1234K1Z5';
const rows = [
  [
    'B|I|SAL1~R|I|SAL1',
    'Matched',
    'Kerala Customer',
    '32AAACK1111A1Z1',
    'B2B',
    'INV',
    'SAL/1',
    'SAL/1',
    '15-09-2025',
    'Sep-25',
    'B2B',
    'Sep-25',
    100,
    18,
    100,
    18,
    0,
    0,
    'Matched',
    '',
    '',
    'Invoice no.',
  ],
  [
    'B|I|SAL2~',
    'In books, not in GSTR-1',
    'Chennai Customer',
    '33AAACC2222B1Z2',
    'B2B',
    'INV',
    'SAL/2',
    '',
    '16-09-2025',
    'Sep-25',
    '',
    '',
    50,
    9,
    0,
    0,
    -50,
    -9,
    'In books, not reported in GSTR-1',
    '',
    'check',
    '',
  ],
];
const withRows = await buildWorkbook(tpl, [], '2025-26', { gstin, revenueCompare: { rows, unexplained: 1 } });
const without = await buildWorkbook(tpl, [], '2025-26', { gstin });
const rd = await Reader.open(withRows.bytes);
assert.ok(rd.has('Revenue_Compare'));
const cells = await rd.sheet('Revenue_Compare');
assert.equal(cells.get('A6')?.v, 'B|I|SAL1~R|I|SAL1');
assert.equal(cells.get('M7')?.v, 50);
assert.equal(cells.get('S7')?.v, 'In books, not reported in GSTR-1');
assert.ok(withRows.warns.some(w => w.file === 'Revenue_Compare'));
assert.ok(!without.warns.some(w => w.file === 'Revenue_Compare'));
const empty = await (await Reader.open(without.bytes)).sheet('Revenue_Compare');
assert.equal(empty.get('A6')?.v ?? null, null);
console.log('revcompare ok');
