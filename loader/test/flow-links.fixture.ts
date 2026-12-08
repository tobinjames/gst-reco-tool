// builds the demo company result used by flow tests
import { readFileSync } from 'fs';
import { readTable } from '../src/register';
import { parsePortal } from '../src/flow/portal';
import { accountsOf, guessAccount, isGstName, parseBooks } from '../src/flow/books';
import { Inputs, run } from '../src/flow/engine';

const fx = (f: string) => new Uint8Array(readFileSync(new URL('./fixtures/ledgers/' + f, import.meta.url)));
const portal: Inputs['portal'] = [];
for (const f of ['demo_credit_ledger.csv', 'demo_cash_ledger.csv', 'demo_liability_register.csv'])
  portal.push({ file: f, ledger: parsePortal((await readTable(f, fx(f)))[0].rows) });
const gl = parseBooks(
  'demo_tally_gl_dump.xlsx',
  (await readTable('demo_tally_gl_dump.xlsx', fx('demo_tally_gl_dump.xlsx')))[0].rows,
);
const accMap: Inputs['accMap'] = {};
for (const a of accountsOf([gl])) if (isGstName(a.name)) accMap[a.name] = guessAccount(a.name) as any;
export const r = run({
  fy: '2025-26',
  from: '2025-04',
  to: '2026-03',
  books: [gl],
  portal,
  accMap,
  overrides: {},
  bal: { books: { 'Input CGST': { opening: 10000 }, 'Input SGST': { opening: 9500 } }, portal: {} },
});
