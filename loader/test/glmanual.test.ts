// A person's column mapping of a GL dump: the named columns are read, and a mapping without date, account or a debit/credit column is ignored.
import assert from 'assert/strict';
import { parseBooks } from '../src/engine/parse/flowbooks';

const rows: (string | number)[][] = [
  ['Company name', '', '', '', '', '', ''],
  ['Posting', 'Ledger', 'Kind', 'Dr amt', 'Cr amt', 'Note', 'Supplier'],
  ['01-04-2025', 'Input CGST', 'Journal', 900, '', 'purchase', 'Kerala Supplier'],
  ['01-04-2025', 'Kerala Supplier', 'Journal', '', 1000, 'purchase', 'Kerala Supplier'],
];

assert.throws(() => parseBooks('x.xlsx', rows), /does not look like a ledger/);

const b = parseBooks('x.xlsx', rows, undefined, {
  header: 1,
  col: { date: 0, account: 1, vchType: 2, debit: 3, credit: 4, narration: 5, party: 6 },
});
assert.equal(b.lines.length, 2);
assert.equal(b.lines[0].account, 'Input CGST');
assert.equal(b.lines[0].dr, 900);
assert.equal(b.lines[1].account, 'Kerala Supplier');
assert.equal(b.lines[1].cr, 1000);

assert.throws(() => parseBooks('x.xlsx', rows, undefined, { header: 1, col: { date: 0 } }), /does not look like a ledger/);

// one Amount column (negative = debit, as in a Tally dump)
const amt: (string | number)[][] = [
  ['Posting', 'Ledger', 'Kind', 'Amount', 'Note', 'Supplier'],
  ['01-04-2025', 'Input CGST', 'Journal', -900, 'purchase', 'Kerala Supplier'],
  ['01-04-2025', 'Kerala Supplier', 'Journal', 1000, 'purchase', 'Kerala Supplier'],
];
const ab = parseBooks('y.xlsx', amt, undefined, {
  header: 0,
  col: { date: 0, account: 1, vchType: 2, amount: 3, narration: 4, party: 5 },
});
assert.equal(ab.lines.length, 2);
assert.equal(ab.lines[0].account, 'Input CGST');
assert.equal(ab.lines[0].dr, 900);
assert.equal(ab.lines[1].cr, 1000);
