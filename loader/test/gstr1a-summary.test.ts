// GSTR-1A as table totals (the portal's filed PDF is a summary, not an invoice list). PDF fixture (one amendment line,
// Table 10) + synthetic text items for the other tables + entry sheet / paste + the merge into the month.
// Run: npx tsx test/gstr1a-summary.test.ts
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  SPEC,
  checkSummary,
  fromRows,
  parseOneAItems,
  rowsOfText,
  templateCsv,
  toJson,
  type TextItem,
} from '../src/engine/parse/gstr1a';
import { classify } from '../src/engine/annual/build';
import { isGstr1, is1AFile, processGstr1, type G1File } from '../src/engine/parse/gstr1';
import type { Warn } from '../src/lib/util';

type Pg = { items: TextItem[] };
// 1. the PDF fixture (fictional taxpayer, laid out like the portal PDF)
const data = new Uint8Array(readFileSync(new URL('./fixtures/gstn/gstr1a_summary_q4.pdf', import.meta.url)));
const doc = await pdfjs.getDocument({ data: data.slice() }).promise;
const pages: Pg[] = [];
for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()) as unknown as Pg);
const real = parseOneAItems(pages).oneA;
assert.equal(real.gstin, '32AAACJ1234K1Z5');
assert.equal(real.fp, '032026', 'Jan-Mar 2025-26 is kept under March 2026');
assert.equal(real.quarterly, true);
assert.equal(real.arn, 'AA320326123456X');
assert.equal(real.filed, true);
assert.deepEqual(real.lines, [{ id: '10', n: 1, v: -1234.5, i: 0, c: 222.21, s: 222.21, cs: 0 }]);
assert.ok(
  checkSummary(real).some(c => c.level === 'info' && /Total liability/.test(c.msg)),
  'ties to the Total liability row',
);
assert.ok(!checkSummary(real).some(c => c.level === 'bad'));

// 2. synthetic page with the other tables (same column positions as the portal's PDF)
const A = [459, 543, 628, 713, 798];
const items: TextItem[] = [];
let y = 500;
const T = (s: string, x: number, yy = y, w = s.length * 5) => items.push({ str: s, transform: [1, 0, 0, 1, x, yy], width: w });
const row = (label: string, n: number | null, type: string, amts: (string | null)[], x = 44) => {
  y -= 14;
  T(label, x);
  if (n !== null) T(String(n), 283, y, 5);
  if (type) T(type, 334);
  amts.forEach((a, k) => a !== null && T(a, A[k] - a.length * 5, y, a.length * 5));
};
const head = (s: string) => {
  y -= 18;
  T(s.split(' ')[0], 44, y, 10);
  T(s.split(' ').slice(1).join(' '), 60);
};
T('FILED FORM GSTR-1A', 360, 560);
y = 540;
const kv = (a: string, b: string, x = 361) => {
  y -= 13;
  T(a, 44);
  T(b, x);
};
T('Financial year', 644, 520);
T('2025-26', 732, 520);
T('Tax period', 644, 507);
T('Aug', 732, 507);
kv('1 GSTIN', '29AABCT1332L1ZD');
kv('(c) ARN', 'AA290825123456A');
y -= 20;
T('Value (₹)', 402, y);
T('Integrated Tax (₹)', 470, y);
T('Central Tax (₹)', 561, y);
T('State/ UT Tax (₹)', 642, y);
T('Cess (₹)', 743, y);
head('4A - Taxable outward supplies made to registered persons - B2B Regular');
row('Total', 2, 'Invoice', ['2,00,000.00', '36,000.00', '0.00', '0.00', '0.00']);
head('4B - Taxable outward supplies attracting tax on reverse charge - B2B Reverse charge');
row('Total', 1, 'Invoice', ['10,000.00', '0.00', '900.00', '900.00', '0.00']);
head('5 - Taxable outward inter-state supplies to unregistered persons - B2CL (Large)');
row('Total', 1, 'Invoice', ['1,50,000.00', '27,000.00', null, null, '0.00']);
head('6A – Exports (with/without payment)');
row('Total', 2, 'Invoice', ['70,000.00', '9,000.00', null, null, '0.00']);
row('- EXPWP', 1, 'Invoice', ['50,000.00', '9,000.00', null, null, '0.00'], 59);
row('- EXPWOP', 1, 'Invoice', ['20,000.00', null, null, null, null], 59);
head('7- Taxable supplies (Net of debit and credit notes) to unregistered persons - B2CS (Others)');
row('Total', 3, 'Net Value', ['1,000.00', '0.00', '90.00', '90.00', '0.00']);
head(
  '9A - Amendment to taxable outward supplies made to registered person in returns of current tax period in table 4 - B2B Regular',
);
row('Amended amount - Total', 1, 'Invoice', ['5,00,000.00', '90,000.00', '0.00', '0.00', '0.00']);
row('Net differential amount (Amended - Original)', null, '', ['40,000.00', '7,200.00', '0.00', '0.00', '0.00']);
head('9B - Credit/Debit Notes (Registered) – CDNR');
y -= 12;
T(
  'Credit / Debit notes issued to registered person for taxable outward supplies in table 4 other than table 6 - B2B Regular',
  59,
);
row('Net Total (Debit notes – Credit notes)', 1, 'Note', ['-5,000.00', '-900.00', '0.00', '0.00', '0.00'], 74);
head('10 - Amendment to taxable outward supplies made to unregistered person in table 7 - B2C (Others)');
row('Amended amount - Total', 1, 'Net Value', ['3,000.00', '0.00', '270.00', '270.00', '0.00']);
row('Net differential amount (Amended - Original)', null, '', ['2,000.00', '0.00', '180.00', '180.00', '0.00']);
head('11A(1), 11A(2) - Advances received');
row('Total', 1, 'Net Value', ['9,000.00', '0.00', '810.00', '810.00', '0.00']);
const syn = parseOneAItems([{ items }]).oneA;
assert.equal(syn.gstin, '29AABCT1332L1ZD');
assert.equal(syn.fp, '082025');
assert.equal(syn.quarterly, false);
const by = Object.fromEntries(syn.lines.map(l => [l.id, l]));
assert.deepEqual(by['4A'], { id: '4A', n: 2, v: 200000, i: 36000, c: 0, s: 0, cs: 0 });
assert.deepEqual(by['4B'], { id: '4B', n: 1, v: 10000, i: 0, c: 900, s: 900, cs: 0 });
assert.deepEqual(
  by['5'],
  { id: '5', n: 1, v: 150000, i: 27000, c: 0, s: 0, cs: 0 },
  'blank CGST/SGST columns stay blank (placed by column)',
);
assert.deepEqual(by['6A-EXPWP'], { id: '6A-EXPWP', n: 1, v: 50000, i: 9000, c: 0, s: 0, cs: 0 });
assert.deepEqual(by['6A-EXPWOP'], { id: '6A-EXPWOP', n: 1, v: 20000, i: 0, c: 0, s: 0, cs: 0 });
assert.deepEqual(by['7'], { id: '7', n: 3, v: 1000, i: 0, c: 90, s: 90, cs: 0 });
assert.deepEqual(
  by['9A-B2B'],
  { id: '9A-B2B', n: 1, v: 40000, i: 7200, c: 0, s: 0, cs: 0 },
  'differential, records from the amended line',
);
assert.deepEqual(by['9B-B2B'], { id: '9B-B2B', n: 1, v: -5000, i: -900, c: 0, s: 0, cs: 0 });
assert.deepEqual(by['10'], { id: '10', n: 1, v: 2000, i: 0, c: 180, s: 180, cs: 0 });
assert.ok(
  syn.other.some(o => /^11/.test(o.sec)),
  'advances are kept to show a warning',
);
assert.ok(checkSummary(syn).some(c => /Table 11/.test(c.msg)));

// 3. sheet / paste: the template round-trips
const csv = templateCsv('29AABCT1332L1ZD', '082025').replace('\r\n4A,', '\r\n4A,').split('\r\n');
const filled = csv.map(l =>
  l.startsWith('4A,') ? '4A,Table 4A,2,"2,00,000",36000,,,' : l.startsWith('10,') ? '10,x,1,2000,,180,180,' : l,
);
const fr = fromRows(rowsOfText(filled.join('\n')), 'paste');
assert.equal(fr.gstin, '29AABCT1332L1ZD');
assert.equal(fr.fp, '082025');
assert.deepEqual(
  fr.lines.map(l => l.id),
  ['4A', '10'],
);
assert.equal(SPEC.length, new Set(SPEC.map(s => s.id)).size, 'unique line ids');

// 4. the file flow: JSON content is recognised without a name rule, and the PDF goes through classify
const json = toJson(syn);
assert.ok(isGstr1(json as never));
const cl = await classify('anything.json', new TextEncoder().encode(JSON.stringify(json)), async () => {
  throw new Error('no pdf');
});
assert.equal(cl[0].kind, 'GSTR-1');
assert.ok(is1AFile(cl[0] as never), 'a summary file is a GSTR-1A whatever its name');
const cp = await classify('x.pdf', data, async () => ({ oneA: real, gstin: real.gstin, period: real.fp, problems: [] }) as never);
assert.equal(cp[0].kind, 'GSTR-1');
assert.equal(cp[0].period, '032026');
assert.ok(is1AFile(cp[0] as never));

// 5. merge: the GSTR-1 of the month plus the summary
const g1: G1File = {
  name: 'GSTR1_082025.json',
  json: JSON.parse(readFileSync(new URL('./fixtures/gstn/gstr1a_base_gstr1.json', import.meta.url), 'utf8')) as G1File['json'],
};
const sumFile: G1File = { name: 'GSTR1A_29AABCT1332L1ZD_082025.json', json: json as never };
const w: Warn[] = [];
const { rows } = processGstr1([g1, sumFile], '2025-26', '2026-27', w);
const k = (key: string) => rows.filter(r => r.key === key).reduce((a, r) => a + r.amt[0], 0);
assert.equal(k('4B'), 10000 + 200000, 'GSTR-1 INV-100 + 4A total of the GSTR-1A (domestic B2B regular)');
assert.equal(k('5C'), 10000, '4B reverse charge goes to 5C');
assert.equal(k('4K'), 40000, '9A differential is an increase in taxable value');
assert.equal(k('4A'), 1000 + 150000 + 1000 + 2000 - 0, 'B2CS + B2CL + 7 + 10 netted into 4A');
assert.equal(k('4C') + k('5A'), 70000, 'exports with and without payment');
assert.equal(k('4I') + k('4J'), 5000, 'net credit notes of 9B are a credit note');
assert.ok(
  w.some(x => /Table 11/.test(x.msg)),
  'unread tables are warned about',
);
// the same summary twice is not counted twice
const w2: Warn[] = [];
const twice = processGstr1([g1, sumFile, { ...sumFile, name: 'copy.json' }], '2025-26', '2026-27', w2).rows;
assert.equal(
  twice.filter(r => r.key === '4K').reduce((a, r) => a + r.amt[0], 0),
  40000,
);
console.log('gstr1a-summary ok');
