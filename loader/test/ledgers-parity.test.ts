// Parity: the new GST ledgers section gives the same reconciling items and cross-checks as today's GST ledger flow on the golden
// demo company, read from the same files through the case (portal ledgers by content, the books ledger in its slot).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addFiles, decide, newCase } from '../src/case/commands';
import { ledgersSection, BOOKS_SLOT, type LedgersParsed } from '../src/app/ledgers/section';
import { deriveLedgers, ledgersExceptions, ledgersItems, ledgersSummary, FAILED_CHECK } from '../src/engine/ledgers/section';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/flow/', import.meta.url).pathname);
const parsed: LedgersParsed = {
  portal: files.filter(f => f.kind === 'Portal ledger' && f.portal).map(f => ({ file: f.name, ledger: f.portal! })),
  books: files.filter(f => f.kind === 'Books ledger' && f.books).map(f => f.books!),
  threeB: [],
};
assert.equal(parsed.portal.length, 3, 'credit, cash and liability ledgers are recognised by content');
assert.equal(parsed.books.length, 1);

let c = newCase({ gstin: '32AAACJ1234K1Z5', fy }, '0.21', 'tobin', T);
const inp = ledgersSection.inputs(c, parsed);
const r = deriveLedgers(inp);

// the old page's result: the golden flow-demo snapshot holds the engine's items and checks
const snap = JSON.parse(readFileSync(new URL('./golden/snapshots/flow-demo.json', import.meta.url), 'utf8')) as {
  items: unknown[];
  checks: { ok: boolean }[];
};
assert.deepEqual(JSON.parse(JSON.stringify(r.flow.items)), snap.items, 'same reconciling items as the old GST ledger flow');
assert.deepEqual(JSON.parse(JSON.stringify(r.flow.checks)), snap.checks, 'same cross-checks');
assert.equal(r.items.filter(i => i.status === FAILED_CHECK).length, snap.checks.filter(x => !x.ok).length);
assert.equal(r.items.length - r.items.filter(i => i.status === FAILED_CHECK).length, snap.items.length);

// summary, exceptions, items agree
const sum = ledgersSummary(r);
const fig = (id: string) => sum.find(f => f.id === id)!.value;
assert.equal(fig('items'), snap.items.length);
const tbl = ledgersItems(r);
assert.equal(tbl.rows.length, r.items.length);
for (const e of ledgersExceptions(r)) assert.equal(tbl.rows.filter(x => e.drill.status!.includes(x.status)).length, e.count);

// a decision made on an account changes the inputs, and with them the result
const acc = Object.keys(inp.accMap)[0];
assert.ok(acc, 'the demo has GST accounts');
const c1 = decide(c, { section: 'ledgers', kind: 'books-account', key: acc, value: { type: 'ignore', head: '' } }, 'tobin', T);
assert.equal(ledgersSection.inputs(c1, parsed).accMap[acc], undefined, 'an account set to ignore leaves the mapping');
assert.notDeepEqual(deriveLedgers(ledgersSection.inputs(c1, parsed)).flow.flowBooks, r.flow.flowBooks);

// needs and status
assert.deepEqual(
  ledgersSection.needs(c).map(n => n.what),
  ['Portal ledgers', 'GST ledgers from the books'],
);
c = addFiles(
  c,
  [
    { name: 'credit.csv', kind: 'Portal ledger', source: 'portal', periods: [], hash: 'p1', where: 'folder' },
    { name: 'gl.xlsx', kind: 'Books ledger', source: BOOKS_SLOT, periods: [], hash: 'g1', where: 'folder' },
  ],
  'tobin',
  T,
);
assert.deepEqual(ledgersSection.needs(c), []);
assert.equal(ledgersSection.status(r, c, false).state, ledgersExceptions(r).length ? 'has-exceptions' : 'ready-for-review');
console.log(
  `  ledgers parity: ${snap.items.length} items, ${snap.checks.length} checks, exceptions ${
    ledgersExceptions(r)
      .map(e => e.code)
      .join(',') || 'none'
  }`,
);
