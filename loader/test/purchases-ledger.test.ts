// Purchases without a register: the books are built from a ledger dump. The source is chosen (or follows the files), the chart of
// accounts is read with the person's column choices, a category is mapped once to a role and one account can still be changed, a voucher
// can be left out, and the screen says what was made of the dump. Synthetic vouchers in the Tally dump layout.
import assert from 'node:assert/strict';
import { decide, newCase, setDecision, setSetup } from '../src/case/commands';
import { CHART_SLOT, GL_SLOT, REGISTER_SLOT, glCtlOf, ledgerPanel, sourceHtml, sourceOf } from '../src/app/purchases/ledger';
import { purchasesSection } from '../src/app/purchases/section';
import { chartLedgers, chartPreview } from '../src/engine/parse/chart';
import { parseBooks } from '../src/engine/parse/flowbooks';
import { purchasesFromGl } from '../src/engine/books/glpurchases';
import { derivePurchases } from '../src/engine/purchases/section';
import { simpleXlsx } from '../src/io/xlsxbook';
import type { FileRef } from '../src/case/types';

const T = '2026-12-10T10:00:00Z';
const fy = '2025-26';
const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
const L: [string, string, string, string, string, string, number][] = [
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Professional Fees', -10000],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'CGST Receivable', -900],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'SGST Receivable', -900],
  ['v1', 'Journal', '2025-04-02', '10', 'Alpha Services', 'Alpha Services', 11800],
  ['v2', 'Journal', '2025-04-05', '11', 'Beta Traders', 'Motor Car', -50000],
  ['v2', 'Journal', '2025-04-05', '11', 'Beta Traders', 'IGST Receivable', -9000],
  ['v2', 'Journal', '2025-04-05', '11', 'Beta Traders', 'Beta Traders', 59000],
];
const books = parseBooks('gl.csv', [H, ...L.map(l => [...l, ''])]);
const chartBytes = await simpleXlsx('Chart', [
  ['Account Name', 'Account Type', 'GSTIN', 'Opening'],
  ['Alpha Services', 'Trade creditors', '32AABCA1234F1Z5', 0],
  ['Beta Traders', 'Trade creditors', '27AABCB1234F1Z5', 0],
  ['Professional Fees', 'Indirect expenses', '', 0],
  ['Motor Car', 'Fixed assets', '', 0],
]);

// the chart is read with its own column names; a wrong column is reported; a person's choice wins
const pre = await chartPreview('chart.xlsx', chartBytes);
assert.equal(pre.kind, 'chart');
assert.deepEqual(pre.missing, []);
const read = await chartLedgers('chart.xlsx', chartBytes);
assert.equal(read.ledgers.length, 4);
assert.deepEqual(read.ledgers[0], { name: 'Alpha Services', group: 'Trade creditors', gstin: '32AABCA1234F1Z5' });
const bad = await chartLedgers('chart.xlsx', chartBytes, { map: { category: -1 } });
assert.ok(bad.problem?.includes('Category'));
const swapped = await chartLedgers('chart.xlsx', chartBytes, { map: { category: 3 } });
assert.equal(swapped.ledgers[0].group, '0', 'the category column the person picked is used');

// the source follows the files, unless the person chooses
let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.22', 'tobin', T);
const file = (source: string, id: string): FileRef =>
  ({ id, name: id, kind: 'x', source, periods: [], hash: id, where: 'embedded', status: 'confirmed' }) as FileRef;
assert.equal(sourceOf(c), 'register', 'nothing added: the register is the default');
c = { ...c, files: [file(GL_SLOT, 'g')] };
assert.equal(sourceOf(c), 'ledger', 'only a ledger dump: build from it');
assert.ok(
  purchasesSection.needs(c).every(n => n.what !== 'Ledger / GL dump'),
  'the dump is there, so it is not asked for again',
);
c = { ...c, files: [file(GL_SLOT, 'g'), file(REGISTER_SLOT, 'r')] };
assert.equal(sourceOf(c), 'register', 'both: the register');
c = setSetup(c, { purchases: { source: 'ledger' } }, 'tobin', T);
assert.equal(sourceOf(c), 'ledger', 'the choice wins');
assert.ok(sourceHtml(c).includes('data-source="ledger"') && sourceHtml(c).includes('is-selected'));
c = { ...c, files: [file(CHART_SLOT, 'c')] };
assert.ok(
  purchasesSection.needs(c).some(n => n.what === 'Ledger / GL dump'),
  'ledger source without a dump: it is asked for',
);

// roles: category once, account override, voucher decision
const master = read.ledgers;
const rowsOf = (cc: typeof c) => {
  const gl = purchasesFromGl([books], fy, master, undefined, glCtlOf(cc, [books], master));
  return gl;
};
const plain = rowsOf(c);
assert.equal(plain.rows.length, 2, 'both vouchers become invoices');
assert.equal(plain.rows[0][3], '32AABCA1234F1Z5', 'the GSTIN comes from the chart');
const flagged = (g: ReturnType<typeof rowsOf>) => g.list.map(v => [v.supplier, v.asset, v.blocked]);
assert.deepEqual(
  flagged(plain),
  [
    ['Alpha Services', false, false],
    ['Beta Traders', true, false],
  ],
  'the motor car is an asset by its name',
);
let c2 = setDecision(c, { section: 'purchases', kind: 'category-role', key: 'Indirect expenses' }, 'blocked', 'tobin', T);
assert.deepEqual(
  flagged(rowsOf(c2)),
  [
    ['Alpha Services', false, true],
    ['Beta Traders', true, false],
  ],
  'one category mapped once: the fees account is blocked credit',
);
c2 = setDecision(c2, { section: 'purchases', kind: 'ledger-role', key: 'Professional Fees' }, 'expense', 'tobin', T);
assert.deepEqual(flagged(rowsOf(c2))[0], ['Alpha Services', false, false], 'one account changed after the category');
c2 = setDecision(c2, { section: 'purchases', kind: 'ledger-role', key: 'Professional Fees' }, null, 'tobin', T);
assert.deepEqual(
  flagged(rowsOf(c2))[0],
  ['Alpha Services', false, true],
  'taking the account change back returns to the category',
);
const key = plain.list[0].key;
c2 = decide(c2, { section: 'purchases', kind: 'voucher', key, value: 'exclude' }, 'tobin', T);
assert.equal(rowsOf(c2).rows.length, 1, 'a voucher left out is not an invoice');

// through the section: parsed files in, a result with the dump's account, and the screen
const parsed = { bookRows: [], rows2b: [], glBooks: [books], master };
const inp = purchasesSection.inputs({ ...c, files: [file(GL_SLOT, 'g')] }, parsed);
assert.equal(inp.bookRows.length, 2);
assert.ok(inp.gl);
const res = derivePurchases(inp);
assert.equal(res.gl?.rows.length, 2);
assert.equal(res.items.length, 2, 'two books-only items against an empty 2B');
const html = ledgerPanel(c, res);
assert.ok(html.includes('Trade creditors') && html.includes('data-dec') && html.includes('Motor Car') && html.includes('limits'));
assert.equal(ledgerPanel(c, { ...res, gl: undefined }), '', 'no panel for a register');
console.log('purchases-ledger: chart mapping, source, category/account roles, voucher decision, screen OK');
