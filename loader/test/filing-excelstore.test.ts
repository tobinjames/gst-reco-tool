// filing/common ExcelStore: save, open again, and the rules still hold (ids go on, locks stay, sign-off numbering goes on)
// Run: npx tsx test/filing-excelstore.test.ts (or npm test for all)
import assert from 'assert/strict';
import JSZip from 'jszip';
import { ExcelStore, LockedPeriodError, SchemaError, TABLES, TABLE_NAMES } from '../src/filing/common';

const now = () => '2026-12-01T10:00:00Z';
const s = ExcelStore.create({ gstin: '32AAACJ1234K1Z5', legalName: 'Demo Traders LLP', fyStart: '2026-04-01' }, now);
await s.appendRows('Sales', [
  {
    'Return Period': '102026',
    'Section Code': 'b2b',
    'Doc Type': 'Invoice',
    'Doc No': '000123',
    'Doc Date': '2026-10-05',
    'Party Name': 'A & B <Traders>',
    'Rate %': 18,
    'Taxable Value': 1000.5,
    IGST: 180.09,
  },
  { 'Return Period': '112026', 'Section Code': 'b2cs', 'Doc No': 'INV2', 'Taxable Value': 50 },
]);
await s.appendRows('Purchases', [{ 'Doc No': 'P-1', 'Supplier GSTIN': '29AAAAA0000A1Z5', 'Taxable Value': 10 }]);
await s.appendRows('Match', [{ 'Purchase Row Ids': 'P000001', '2B Row Ids': 'B000001', Basis: 'invoice no.' }]);
await s.lockPeriod('102026', 'gstr1');
await s.appendSignOff({ Person: 'A', Role: 'Preparer', Action: 'Marked prepared', Period: '102026' });
await s.appendSignOff({ Person: 'B', Role: 'Reviewer', Action: 'Marked reviewed', Period: '102026' });

const bytes = await s.save();

// the file: contract sheets in row-1 order, Index / Instructions first, only the sign-off sheet protected
const z = await JSZip.loadAsync(bytes);
const wb = await z.file('xl/workbook.xml')!.async('string');
const names = [...wb.matchAll(/<sheet\b[^>]*name="([^"]+)"/g)].map(m => m[1]);
assert.deepEqual(names, ['Index', 'Instructions', ...TABLE_NAMES.map(t => TABLES[t].sheet)]);
const sheetXml = async (n: string) => z.file(`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`)!.async('string');
assert.match(await sheetXml('SignOff'), /<sheetProtection /);
assert.ok(!/<sheetProtection/.test(await sheetXml('Sales')));

// open it again: same rows (numbers stay numbers, text stays text incl. leading zeros and & < >)
const { store: t, warnings } = await ExcelStore.open(bytes, now);
assert.deepEqual(warnings, []);
const before = await s.exportSnapshot();
const after = await t.exportSnapshot();
for (const name of TABLE_NAMES) assert.deepEqual(after.tables[name] ?? [], before.tables[name] ?? [], name);
const sales = await t.readRows('Sales');
assert.equal(sales[0]['Doc No'], '000123');
assert.equal(sales[0]['Party Name'], 'A & B <Traders>');
assert.equal(sales[0]['Taxable Value'], 1000.5);
assert.equal(t.client('GSTIN'), '32AAACJ1234K1Z5');

// the rules survive the round trip: filed period still locked, ids and sign-off numbers go on
assert.ok(await t.isLocked('102026', 'gstr1'));
await assert.rejects(t.updateRow('Sales', 'S000001', { 'Taxable Value': 1 }), LockedPeriodError);
const [n] = await t.appendRows('Sales', [{ 'Return Period': '112026' }]);
assert.equal(n['Row Id'], 'S000003');
assert.equal((await t.appendSignOff({ Person: 'A', Role: 'Preparer', Action: 'x' })).Seq, 3);
const [m] = await t.appendRows('Match', [{ Basis: 'manual' }]);
assert.equal(m['Match Code'], 'M0002');

// a second save and open gives the same data again
const t2 = (await ExcelStore.open(await t.save(), now)).store;
assert.equal((await t2.readRows('Sales')).length, 3);

// wrong files: not a filing workbook, wrong schema, missing column, extra column
const plain = await (await import('../src/xlsxbook')).writeBook([{ name: 'Sheet1', rows: [['a']] }]);
await assert.rejects(ExcelStore.open(plain), SchemaError);
const edit = async (fn: (xml: string) => string, sheet: string) => {
  const zz = await JSZip.loadAsync(bytes);
  const path = `xl/worksheets/sheet${names.indexOf(sheet) + 1}.xml`;
  zz.file(path, fn(await zz.file(path)!.async('string')));
  return zz.generateAsync({ type: 'uint8array' });
};
await assert.rejects(ExcelStore.open(await edit(x => x.replace(/>1\.0</, '>9.9<'), 'Client')), /schema/i);
await assert.rejects(ExcelStore.open(await edit(x => x.replace('Doc No', 'Document'), 'Sales')), /no column "Doc No"/);
const withExtra = await edit(x => x.replace('</row>', '<c r="Z1" t="inlineStr"><is><t>Mine</t></is></c></row>'), 'Lists');
const extra = await ExcelStore.open(withExtra);
assert.deepEqual(extra.warnings, ['Sheet Lists: column "Mine" is not part of the contract and is ignored.']);

console.log('filing-excelstore tests passed');
