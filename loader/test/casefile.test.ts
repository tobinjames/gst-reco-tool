// The case file: written to xlsx with a hidden _JJCase sheet, read back identical; source files embedded on request;
// an ordinary workbook is not a case file; a file from a newer app is refused.
import assert from 'node:assert/strict';
import { addFiles, decide, newCase } from '../src/case/commands';
import { CASE_FORMAT } from '../src/case/format';
import { caseFileName, readCaseFile, writeCaseFile } from '../src/io/casefile';
import { simpleXlsx } from '../src/io/xlsxbook';
import { Reader } from '../src/io/xlsx';

const T = '2026-12-09T10:00:00Z';
let c = newCase({ gstin: '27AAACD0000A1Z9', fy: '2026-27', name: 'Demo Traders' }, '0.21', 'tobin', T);
c = addFiles(
  c,
  [{ name: 'a.json', kind: 'GSTR-2B', source: 'portal', periods: ['042026'], hash: 'h1', where: 'embedded' }],
  'tobin',
  T,
);
c = decide(c, { section: 'purchases', kind: 'keep-apart', key: 'B|X|1' }, 'tobin', T);
assert.equal(caseFileName(c), '27AAACD0000A1Z9_2026-27_Case.xlsx');

const plain = await writeCaseFile(c);
const back = await readCaseFile(plain);
assert.deepEqual(back?.case, c);
assert.equal(back?.files.size, 0);
const rd = await Reader.open(plain);
assert.equal(rd.has('Case'), true, 'the cover sheet is there');

const big = new Map([['h1', new Uint8Array([1, 2, 3, 4, 5])]]);
const withFiles = await readCaseFile(await writeCaseFile(c, big));
assert.deepEqual([...withFiles!.files.get('h1')!], [1, 2, 3, 4, 5]);

assert.equal(await readCaseFile(await simpleXlsx('Sheet1', [['a'], ['b']])), null, 'a plain workbook is not a case file');
await assert.rejects(readCaseFile(await writeCaseFile({ ...c, format: CASE_FORMAT + 1 })), /newer version/);

// a long case still fits: the JSON is split into cells under Excel's limit
let long = c;
for (let i = 0; i < 3000; i++)
  long = decide(long, { section: 'sales', kind: 'reason', key: 'k' + i, value: 'x'.repeat(40) }, 'tobin', T);
assert.deepEqual((await readCaseFile(await writeCaseFile(long)))?.case, long);
console.log('  casefile: ok');
