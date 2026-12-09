// A Supply Type changed by hand in Books_Sales (exempt to export, B2B to B2C ...) survives dropping the workbook back:
// the sheet is rebuilt from the register saved in the workpaper, which used to undo the change.
// Run: npx tsx test/hand-types.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { buildWorkbook, classify } from '../src/engine/annual/build';
import { Reader, Workbook } from '../src/io/xlsx';

const noPdf = async () => {
  throw new Error('no pdf');
};
const tpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
const sales = [
  [45900, 'INV-1', 'Overseas Buyer', '', '96', 'EXEMPT', 'INV', '998391', '', 0, 0, 5000, 0, 0, 0, 0],
  [45901, 'INV-2', 'Local Buyer', '27BBBBB0000B1Z5', '27', 'B2B', 'INV', '998391', '', 0, 18, 1000, 90, 90, 0, 0],
];
const opts = { gstin: '27AAACD0000A1Z9', sales };

const first = await buildWorkbook(tpl, [], '2025-26', opts);
const typeOf = async (bytes: Uint8Array, no: string) => {
  const rd = await Reader.open(bytes);
  for (let i = 6; i < 12; i++)
    if (String((await rd.get('Books_Sales', 'B' + i)).v) === no) return String((await rd.get('Books_Sales', 'F' + i)).v);
  return '';
};
assert.equal(await typeOf(first.bytes, 'INV-1'), 'EXEMPT');

// the user changes the type in Excel and drops the workbook back, with the same register
const wb = await Workbook.open(first.bytes);
for (let i = 6; i < 12; i++)
  if (String((await (await Reader.open(first.bytes)).get('Books_Sales', 'B' + i)).v) === 'INV-1')
    await wb.setCells('Books_Sales', { ['F' + i]: 'EXP-WOP' });
const edited = await wb.save();
const [base] = await classify('Annual.xlsx', edited, noPdf);
assert.equal(base.kind, 'Workbook');
const second = await buildWorkbook(tpl, [base], '2025-26', opts);
assert.equal(await typeOf(second.bytes, 'INV-1'), 'EXP-WOP', 'hand-set type kept');
assert.equal(await typeOf(second.bytes, 'INV-2'), 'B2B', 'untouched type as before');
assert.ok(
  second.warns.some(w => /Supply Type you changed/.test(w.msg)),
  'said so',
);

// no change by hand: no warning
const [base2] = await classify('Annual.xlsx', first.bytes, noPdf);
const third = await buildWorkbook(tpl, [base2], '2025-26', opts);
assert.equal(await typeOf(third.bytes, 'INV-1'), 'EXEMPT');
assert.ok(!third.warns.some(w => /Supply Type you changed/.test(w.msg)));
console.log('hand types ok');
