// Confidence grading of uploaded files (src/detect.ts): clear files are trusted, ambiguous ones must be confirmed.
import assert from 'assert/strict';
import { classify } from '../src/engine/annual/build';
import { assess } from '../src/engine/parse/detect';
import { pickRegister, readTable } from '../src/engine/parse/register';

const enc = (s: string) => new TextEncoder().encode(s);
const no3b = async () => {
  throw new Error('no pdf');
};
async function grade(name: string, csv: string) {
  const [f] = await classify(name, enc(csv), no3b);
  if (f.kind !== 'Register') return { f, a: assess(f) };
  const sheets = await readTable(name, enc(csv));
  const p = pickRegister(name, sheets);
  return { f, a: assess(f, { kind: p.kind, why: p.why, header: p.header, rows: sheets[p.sheet].rows }) };
}

// a normal purchase register: trusted
const pur = await grade(
  'Purchase Register.csv',
  'Supplier Name,GSTIN,Bill No,Bill Date,Taxable Value,CGST,SGST,IGST\nAcme,32AAACJ1234K1Z5,B1,2025-04-02,1000,90,90,0\n',
);
assert.equal(pur.f.kind, 'Register');
assert.notEqual(pur.a.confidence, 'low', pur.a.reasons.join('; '));

// a generic sheet with no clear sign: must be confirmed
const gen = await grade('Book1.csv', 'Date,Party,Ref,Amount\n2025-04-02,X,1,100\n');
assert.equal(gen.a.confidence, 'low');
assert.ok(gen.a.needsConfirm);

// a ledger-like sheet that mentions Supplier but is named like a dump: low, with a reason that says so
const led = await grade(
  'Supplier ledger dump.csv',
  'Date,Supplier,Voucher No,Narration,Debit,Credit\n2025-04-02,Acme,1,Rent,100,0\n',
);
assert.equal(led.a.confidence, 'low');
assert.ok(
  led.a.reasons.some(r => /ledger|dump/.test(r)),
  led.a.reasons.join('; '),
);

// a Tally voucher dump with blank rows between vouchers is read as a books ledger, high
const tally = await grade(
  'Ledger Dump.csv',
  'voucher_id,vch_type,vch_key,date,vouchernumber,reference,partyname,gl_account,amount,narration\n,,,,,,,,,\nv1,Journal,k1,2025-04-01,10,,A,Rent,-100,x\nv1,Journal,k1,2025-04-01,10,,A,Bank,100,x\n',
);
assert.equal(tally.f.kind, 'Books ledger');
assert.equal(tally.a.confidence, 'high');
console.log('detect ok');
