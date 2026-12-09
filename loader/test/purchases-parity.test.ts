// Parity: the new Purchases section gives the same Recon_Purchases result as today's Input Reco on the golden demo company.
// The golden snapshot is the old page's workbook, cell by cell; the section's items must agree with its Recon_Purchases rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { process2b } from '../src/engine/parse/gstr2b';
import { purchaseRows } from '../src/engine/parse/regrows';
import { row } from '../src/engine/annual/build/shared';
import type { ReconRow } from '../src/engine/purchases/recon';
import { defaultPurchasesInputs, derivePurchases } from '../src/engine/purchases/section';
import { fyShift, type Warn } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register')!;
const books = await purchaseRows(reg.name, reg.bytes!, fy);
assert.equal(books.problem, undefined, 'the demo register is recognised');
const warns: Warn[] = [];
const rows2b: ReconRow[] = process2b(
  files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  warns,
).rows.map(row);
const r = derivePurchases(defaultPurchasesInputs(fy, books.rows, rows2b, { manual: new Map(), keepApart: new Set() }));

// the old page's result: Recon_Purchases of the golden itc-demo workbook, one line per cell ("B19 | Matched")
const snap = JSON.parse(readFileSync(new URL('./golden/snapshots/itc-demo.json', import.meta.url), 'utf8')) as {
  workbook: { sheets: Record<string, string[]> };
};
const lines = snap.workbook.sheets.Recon_Purchases;
const statusCol = lines
  .filter(l => /^B\d+ \| /.test(l))
  .map(l => ({ r: +l.slice(1, l.indexOf(' ')), v: l.split(' | ')[1].replace(/^"|"$/g, '') }))
  .filter(x => x.r >= 19);
const old = new Map<string, number>();
for (const s of statusCol) old.set(s.v, (old.get(s.v) ?? 0) + 1);
const now = new Map<string, number>();
for (const i of r.items) now.set(i.status, (now.get(i.status) ?? 0) + 1);
assert.ok(old.size > 1 && statusCol.length > 10, 'the golden sheet has invoice rows');
assert.deepEqual(
  Object.fromEntries([...now].sort()),
  Object.fromEntries([...old].sort()),
  'same rows per status as the old Input Reco',
);
console.log(`  purchases parity: ${r.items.length} rows, statuses ${[...now].map(([k, v]) => `${k}=${v}`).join(', ')}`);
