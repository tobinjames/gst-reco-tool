// Writes a demo filing workbook of the CURRENT schema into test/filing-workbooks/v<schema>/ (a saved sample for the
// old-workbooks test). Run when SCHEMA_VERSION changes: npx tsx scripts/filing-fixture.ts
import { mkdirSync, writeFileSync } from 'fs';
import { ExcelStore, SCHEMA_VERSION } from '../src/filing/common';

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
    'Party GSTIN': '29AAAAA0000A1Z5',
    'Rate %': 18,
    'Taxable Value': 1000.5,
    IGST: 180.09,
  },
  {
    'Return Period': '102026',
    'Section Code': 'b2cs',
    'Doc Type': 'Invoice',
    'Doc No': 'INV2',
    'Rate %': 5,
    'Taxable Value': 50,
    CGST: 1.25,
    'SGST/UTGST': 1.25,
  },
  { 'Return Period': '112026', 'Section Code': 'b2b', 'Doc Type': 'Invoice', 'Doc No': 'INV3', 'Taxable Value': 700 },
]);
await s.appendRows('Purchases', [{ 'Doc No': 'P-1', 'Supplier GSTIN': '29AAAAA0000A1Z5', 'Taxable Value': 10 }]);
await s.appendRows('GSTR2B', [
  { '2B Period': '102026', 'Doc No': 'P-1', 'Supplier GSTIN': '29AAAAA0000A1Z5', 'Taxable Value': 10 },
]);
await s.appendRows('Match', [{ 'Purchase Row Ids': 'P000001', '2B Row Ids': 'B000001', Basis: 'invoice no.' }]);
await s.lockPeriod('102026', 'gstr1');
await s.appendSignOff({ Person: 'Preparer A', Role: 'Preparer', Action: 'Marked prepared', Period: '102026' });
await s.appendSignOff({ Person: 'Reviewer B', Role: 'Reviewer', Action: 'Marked reviewed', Period: '102026' });
const dir = new URL(`../test/filing-workbooks/v${SCHEMA_VERSION}/`, import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('Filing_demo.xlsx', dir), await s.save());
console.log('written to test/filing-workbooks/v' + SCHEMA_VERSION);
