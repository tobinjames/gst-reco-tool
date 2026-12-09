// GSTR-3B period heading: monthly PDFs print "June"/"Jun", quarterly (QRMP) PDFs print "Apr-Jun" (read as the quarter's last month).
// Anonymised, minimal text (no real GSTIN). Run: npx tsx test/gstr3b-period.test.ts (or npm test for all)
import assert from 'assert/strict';
import { Line, parse3b } from '../src/engine/parse/gstr3b';

const mk = (period: string[], year = '2025-26'): Line[] =>
  [
    ['Year', year],
    ['Period', ...period],
    ['GSTIN', 'of', 'the', 'supplier', '32AAAAA0000A1Z5'],
    ['2(d).', 'Date', 'of', 'ARN', '25/07/2025'],
    ['3.1', 'Details', 'of', 'Outward', 'supplies'],
    ['(a)', 'Outward', 'taxable', 'supplies', '100.00', '18.00', '0.00', '0.00', '0.00'],
    ['Breakup', 'of', 'tax', 'liability', 'declared'],
    ['Period', 'Integrated', 'tax', 'Central', 'tax'],
  ].map((tokens, i) => ({ y: 800 - i, page: 1, tokens }));

const per = (p: string[], y?: string) => parse3b(mk(p, y), 'x.pdf').period;
assert.equal(per(['June']), '062025'); // monthly, full name
assert.equal(per(['Jun']), '062025'); // monthly, abbreviated
assert.equal(per(['Apr-', 'Jun']), '062025'); // quarterly as pdf.js splits it
assert.equal(per(['Apr-Jun']), '062025');
assert.equal(per(['Jan-Mar'], '2025-26'), '032026'); // quarter ending in the next calendar year
assert.equal(per(['Oct-Dec']), '122025');
assert.equal(per(['Jul-Sep']), '092025');
const q = parse3b(mk(['Apr-', 'Jun']), 'x.pdf');
assert.ok(!q.problems.some(p => /period/i.test(p)), 'no period problem');
assert.equal(q.rows.find(r => r.key === '3.1a')!.amt[0], 100);
assert.equal(q.quarterly, true);
assert.ok(!parse3b(mk(['June']), 'x.pdf').quarterly);
assert.ok(parse3b(mk(['Foo']), 'x.pdf').problems.includes('Return period not found'));
console.log('gstr3b-period ok');
