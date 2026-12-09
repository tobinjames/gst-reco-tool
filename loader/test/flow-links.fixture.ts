// builds the demo company result used by flow tests
import { readFileSync } from 'fs';
import { readTable } from '../src/engine/parse/register';
import { parsePortal } from '../src/engine/parse/portalledgers';
import { accountsOf, guessAccount, isGstName, parseBooks } from '../src/engine/parse/flowbooks';
import { Inputs, run } from '../src/engine/ledgers/engine';
import { process2b } from '../src/engine/parse/gstr2b';
import { itcThreeWay } from '../src/engine/ledgers/itc3';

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
export const inp: Inputs = {
  fy: '2025-26',
  from: '2025-04',
  to: '2026-03',
  books: [gl],
  portal,
  accMap,
  overrides: {},
  bal: { books: { 'Input CGST': { opening: 10000 }, 'Input SGST': { opening: 9500 } }, portal: {} },
};
export const r = run(inp);
const f2b = [
  '042025',
  '052025',
  '062025',
  '072025',
  '082025',
  '092025',
  '102025',
  '112025',
  '122025',
  '012026',
  '022026',
  '032026',
  '042026',
].map(m => ({
  name: `demo_2b_${m}.json`,
  json: JSON.parse(readFileSync(new URL(`./fixtures/ledgers/demo_2b_${m}.json`, import.meta.url), 'utf8')),
}));
export const raw2b = process2b(f2b, '2025-26', '2024-25', '2026-27', []).rows.map(x => [x.key || null, ...x.amt, ...x.info]);
export const itc = itcThreeWay(r, inp, raw2b);
