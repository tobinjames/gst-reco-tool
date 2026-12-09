// Parity: the new Sales section gives the same rows as the old page's own preview (reconPreview, the function behind the Review step)
// on the bundled revenue demo company, and its summary, exceptions and items agree with those rows.
import assert from 'node:assert/strict';
import { reconPreview } from '../src/engine/annual/build';
import { row } from '../src/engine/annual/build/shared';
import { processGstr1, type G1File } from '../src/engine/parse/gstr1';
import { salesRows } from '../src/engine/parse/regrows';
import { defaultSalesInputs, deriveSales, salesExceptions, salesItems, salesSummary } from '../src/engine/sales/section';
import { fyShift, type Warn } from '../src/lib/util';
import { classifyDir, readRegisters } from './helpers';

const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/revenue/', import.meta.url).pathname);
const { regs } = await readRegisters(files, { mode: 'annual', fy });
const reg = files.find(f => f.kind === 'Register' && /sales/i.test(f.name))!;
const mine = await salesRows(reg.name, reg.bytes!, fy);
assert.equal(mine.problem, undefined);
assert.deepEqual(mine.rows, regs.sales, 'the shell reads the register to the same rows as the old page');

// the old page's result
const old = await reconPreview(
  files.filter(f => f.kind !== 'Register'),
  fy,
  'annual',
  { sales: regs.sales },
);
assert.ok(old.sales, 'the old preview ran the sales matching');

// the section's result, from the same inputs
const warns: Warn[] = [];
const g1 = files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json as G1File['json'] }));
const rows1 = processGstr1(g1, fy, fyShift(fy, 1), warns).rows.map(row);
const r = deriveSales(defaultSalesInputs(fy, mine.rows, rows1, { manual: new Map(), keepApart: new Set() }));
assert.deepEqual(
  r.items.map(i => i.row),
  old.sales!.rows,
  'same rows as the old preview',
);
assert.deepEqual(r.stats, old.sales!.stats);
assert.ok(r.items.length > 10, 'the demo has invoices');

// summary, exceptions, items agree
const sum = salesSummary(r);
const fig = (id: string) => sum.find(f => f.id === id)!.value;
assert.equal(fig('docs'), r.items.length);
assert.equal(fig('matched'), r.stats.matched);
assert.equal(fig('books-only'), r.stats.booksOnly);
assert.equal(fig('g1-only'), r.stats.g1Only);
const tbl = salesItems(r);
assert.equal(tbl.rows.length, r.items.length);
for (const e of salesExceptions(r)) assert.equal(tbl.rows.filter(x => e.drill.status!.includes(x.status)).length, e.count);
const m = r.items.find(i => i.month)!.month;
assert.ok(salesItems(r, m).rows.length > 0 && salesItems(r, m).rows.length <= tbl.rows.length);
// a keep-apart decision changes the result without touching the first one
const first = r.items.find(i => i.status === 'Matched')!;
const r2 = deriveSales(defaultSalesInputs(fy, mine.rows, rows1, { manual: new Map(), keepApart: new Set([first.key]) }));
assert.notEqual(r2.items.find(i => i.key === first.key)?.status ?? 'gone', 'Matched', 'keeping a pair apart un-matches it');
assert.equal(first.status, 'Matched');
console.log(`  sales parity: ${r.items.length} rows, ${JSON.stringify(r.stats)}`);
