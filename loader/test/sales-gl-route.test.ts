// Sales from a ledger dump instead of a sales register: the revenue ledgers are read from the dump, classed by the tool's guess or the
// person's choice, and the statements equal the golden snapshot of today's Revenue reco tab on the same files.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setDecision, newCase } from '../src/case/commands';
import { salesSection, type SalesParsed } from '../src/app/sales/section';
import { row } from '../src/engine/annual/build/shared';
import { processGstr1, type G1File } from '../src/engine/parse/gstr1';
import type { ThreeB } from '../src/engine/parse/gstr3b';
import { deriveSales } from '../src/engine/sales/section';
import type { Gstr1Json } from '../src/types/gstn1';
import { fyShift } from '../src/lib/util';
import { plain } from './golden/dump';
// the snapshots were written as JSON, where -0 is 0
const j = (x: unknown) => JSON.parse(JSON.stringify(plain(x))) as unknown;
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const FY = '2025-26';
const REV = new URL('./fixtures/revenue/', import.meta.url).pathname;
const g1Files = readdirSync(REV)
  .filter(f => f.startsWith('demo_rev_gstr1_'))
  .sort()
  .map(f => ({ name: f, json: JSON.parse(readFileSync(REV + f, 'utf8')) as Gstr1Json }));
const g1 = processGstr1(g1Files as G1File[], FY, fyShift(FY, 1), []).rows;
const tbJson = JSON.parse(readFileSync(REV + 'demo_rev_3b.json', 'utf8')) as Record<string, Record<string, number[]>>;
const threeB: ThreeB[] = Object.entries(tbJson).map(([period, rows]) => ({
  gstin: '32AAACJ1234K1Z5',
  legalName: 'DEMO',
  year: FY,
  month: '',
  period,
  arn: '',
  arnDate: '',
  rows: Object.entries(rows).map(([key, v]) => ({
    key,
    amt: [v[0], v[2], v[3], v[1], v[4]],
    info: [FY, period, '', key, 'demo'],
  })),
  pay: [],
  problems: [],
}));
const files = await classifyDir(REV);
const dump = files.find(f => f.kind === 'Books ledger' && /gl_dump/.test(f.name))!;
assert.ok(dump?.books, 'the demo dump is read as a books ledger');
const parsed: SalesParsed = {
  bookRows: [], // no sales register
  rows1: g1.map(row),
  g1,
  threeB,
  customerList: files.find(f => f.kind === 'Customer list')?.customers,
  glBooks: [dump.books!],
};
let c = newCase({ gstin: '32AAACJ1234K1Z5', fy: FY }, '0.21', 'tobin', T);
const run = () => deriveSales(salesSection.inputs(c, parsed));
const r = run();
const gold = JSON.parse(readFileSync(new URL('./golden/snapshots/revenue-gl-customers.json', import.meta.url), 'utf8')) as {
  result: unknown;
  ledgers: { name: string; cls: string | null; guess: string | null }[];
};
assert.deepEqual(j(r.statement), gold.result, 'same statements as the Revenue reco tab on the GL route');
assert.deepEqual(j(r.gl!.ledgers), gold.ledgers, 'same revenue ledgers');
assert.ok(r.items.length > 0, 'the invoice matching runs on the invoices read from the dump');
assert.deepEqual(
  salesSection.needs(newCase({ gstin: '32AAACJ1234K1Z5', fy: FY }, '0.21', 'tobin', T)).map(n => n.what),
  ['GSTR-1', 'Sales register'],
);

// classing a ledger by hand changes what is taken as revenue
const led = r.gl!.ledgers.find(l => l.guess === 'taxable')!;
c = setDecision(c, { section: 'sales', kind: 'revenue-class', key: led.name }, 'nongst', 'tobin', T);
const after = run().gl!.ledgers.find(l => l.name === led.name)!;
assert.equal(after.cls, 'nongst');
assert.notDeepEqual(j(run().statement), gold.result, 'and the statements change');
console.log('sales-gl-route ok');

// the Revenue workbook built from the case on the GL route equals the golden snapshot too
{
  const { revenueWorkbookFromCase } = await import('../src/app/review/revenue');
  const { dumpBook, freezeClock } = await import('./golden/dump');
  freezeClock();
  const k = {
    ...newCase({ gstin: '32AAACJ1234K1Z5', fy: FY }, '0.21', 'tobin', T),
    client: { gstin: '32AAACJ1234K1Z5', fy: FY, name: 'DEMO', frequency: 'monthly' as const },
  };
  const inp = salesSection.inputs(k, parsed);
  const used = files.filter(f => f.kind !== 'Unknown').map(f => ({ name: f.name, kind: f.kind, note: f.note || '' }));
  const wb = await revenueWorkbookFromCase(k, inp, deriveSales(inp), { files: used, builtAt: '09-12-2026 10:00' });
  const g = JSON.parse(readFileSync(new URL('./golden/snapshots/revenue-gl-customers.json', import.meta.url), 'utf8')) as {
    workbook: { sheets: unknown };
  };
  assert.deepEqual(
    plain((await dumpBook(wb.bytes)).sheets),
    g.workbook.sheets,
    'same sheets as the Revenue reco tab on the GL route',
  );
}
console.log('sales-gl-route workbook ok');
