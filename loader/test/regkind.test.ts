// Sales or purchase register: recognised from the file name and headings, with a reason shown to the user.
import assert from 'assert/strict';
import { guessRegKind, pickRegister } from '../src/engine/parse/register';

const g = (n: string, h: string) => guessRegKind(n, h);
assert.equal(g('Book1.xlsx', 'date invoice no customer name gstin taxable value').kind, 'sales');
assert.equal(g('Book1.xlsx', 'date invoice no supplier name gstin taxable value').kind, 'purchases');
assert.equal(g('export.xlsx', 'vendor name bill number bill date').kind, 'purchases');
assert.equal(g('GSTR2B_purchase_register.xlsx', 'date doc no party gstin taxable').kind, 'purchases');
assert.equal(g('sales_apr.csv', 'date doc no party gstin taxable').kind, 'sales');
assert.equal(g('data.xlsx', 'date doc no party gstin irn taxable').kind, 'sales');
assert.equal(g('data.xlsx', 'date doc no party eligibility itc igst').kind, 'purchases');
assert.match(g('Book1.xlsx', 'date invoice no customer name').why, /Customer/);
// no sign at all: sales, and no reason is given (the screen then asks the user to check)
assert.deepEqual(g('data.xlsx', 'date doc no party taxable'), { kind: 'sales', why: '' });

const sheet = (hdr: string[]) => [{ name: 'S', rows: [hdr, ['01-04-2025', 'A1', 'X', '32AAAAA0000A1Z5', 100, 9, 9, 0]] }];
const p = pickRegister(
  'Book1.xlsx',
  sheet(['Date', 'Invoice No', 'Vendor Name', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST']) as any,
);
assert.equal(p.kind, 'purchases');
assert.ok(p.why);
console.log('regkind ok');
