// Parity: the revenue statements (books → GSTR-1 → GSTR-3B) worked out by the Sales section from a case on the bundled revenue demo
// company equal the golden snapshot of today's Revenue reco tab, customers named by the same rules; the person's reasons and
// B2CS months reach the engine, and a customer choice changes the GSTIN the books rows get.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDecision, newCase } from '../src/case/commands';
import { salesSection, type SalesParsed } from '../src/app/sales/section';
import { row } from '../src/engine/annual/build/shared';
import { processGstr1, type G1File } from '../src/engine/parse/gstr1';
import { salesRows } from '../src/engine/parse/regrows';
import { deriveSales } from '../src/engine/sales/section';
import { fyShift } from '../src/lib/util';
import { plain } from './golden/dump';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/revenue/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register' && /sales/i.test(f.name))!;
const books = await salesRows(reg.name, reg.bytes!, fy);
const g1 = processGstr1(
  files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json as G1File['json'] })),
  fy,
  fyShift(fy, 1),
  [],
).rows;
const parsed: SalesParsed = {
  bookRows: books.rows,
  rows1: g1.map(row),
  g1,
  threeB: [],
  customerList: files.find(f => f.kind === 'Customer list')?.customers,
};
assert.ok(parsed.customerList?.length, 'the demo has a customer list');
let c = newCase({ gstin: '32AAACJ1234K1Z5', fy }, '0.21', 'tobin', T);
const run = () => deriveSales(salesSection.inputs(c, parsed));
const r = run();
const gold = JSON.parse(readFileSync(new URL('./golden/snapshots/revenue-demo.json', import.meta.url), 'utf8')) as {
  result: unknown;
  customers: { key: string; gstin: string }[];
};
assert.deepEqual(plain(r.statement), gold.result, 'same statements as the Revenue reco tab');
assert.deepEqual(
  (r.customers ?? [])
    .filter(x => x.gstin !== undefined)
    .map(x => [x.key, x.gstin])
    .sort(),
  gold.customers.map(x => [x.key, x.gstin]).sort(),
  'customers named the same way',
);

// a reason chosen for an item reaches the statement
const st = r.statement!;
const open = st.items.find(i => i.status !== 'Matched' && i.derived === 'NOT_REPORTED' && i.reason === 'NOT_REPORTED');
assert.ok(open, 'the demo has a document in books, not reported');
c = setDecision(
  c,
  { section: 'sales', kind: 'reason', key: open!.id },
  { r: 'CANCELLED', note: 'cancelled in books' },
  'tobin',
  T,
);
const after = run().statement!.items.find(i => i.id === open!.id)!;
assert.equal(after.reason, 'CANCELLED');
assert.equal(after.userReason, 'CANCELLED');
assert.equal(after.remark, 'cancelled in books');
// a B2CS month chosen for a B2C book entry
const b2c = st.items.find(i => i.kind === 'b2c' && i.hasB && i.b2cDefault !== '2025-05')!;
assert.ok(b2c, 'the demo has B2C books entries');
{
  c = setDecision(c, { section: 'sales', kind: 'b2c-month', key: b2c.id.split('~')[0] }, '2025-05', 'tobin', T);
  assert.equal(run().statement!.items.find(i => i.id === b2c.id)!.b2cMonth, '2025-05', 'the B2CS month chosen is the one in use');
}
// a customer the rules left for the person: choosing a GSTIN fills it into the register rows
const left = (r.customers ?? []).find(x => x.gstin === undefined);
assert.ok(left, 'the demo has a customer the rules leave for the person');
{
  c = setDecision(c, { section: 'sales', kind: 'customer-match', key: left.key }, '', 'tobin', T);
  assert.equal(run().customers!.find(x => x.key === left.key)!.gstin, '');
}
console.log('sales-statement ok');

// a category chosen for a books document
{
  const doc = r.statement!.docs.find(d => d.cat !== 'EXEMPT' && d.cat !== 'NIL')!;
  const k0 = newCase({ gstin: '32AAACJ1234K1Z5', fy }, '0.21', 'tobin', T);
  const k1 = setDecision(k0, { section: 'sales', kind: 'sales-category', key: doc.key }, { t: 'EXEMPT' }, 'tobin', T);
  const after = deriveSales(salesSection.inputs(k1, parsed)).statement!.docs.find(d => d.key === doc.key)!;
  assert.equal(after.cat, 'EXEMPT', 'the category chosen is the one in use');
  assert.ok(after.changed, 'and it says it was changed');
  const { statementPanel } = await import('../src/app/sales/panels');
  assert.match(statementPanel(k1, deriveSales(salesSection.inputs(k1, parsed))), /Categories of books documents/);
}
