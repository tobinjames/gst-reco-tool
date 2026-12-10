// A GSTR-9 category chosen in the case reaches the engine exactly as the old page's choice does: the same result as calling the
// engine with a hand-built choice, the item shows the category and where it came from, and a decision made in the case for an
// unregistered supplier gives the same rows as the old URD mark.
import assert from 'node:assert/strict';
import { setDecision, newCase } from '../src/case/commands';
import { purchasesSection } from '../src/app/purchases/section';
import { categoryPanel } from '../src/app/purchases/panels';
import { process2b } from '../src/engine/parse/gstr2b';
import { purchaseRows } from '../src/engine/parse/regrows';
import { row } from '../src/engine/annual/build/shared';
import { DEFAULT_KW, TREAT, TREATMENTS, type CatChoices } from '../src/engine/purchases/gstr9cat';
import { DEFAULT_MATCH, reconPurchases } from '../src/engine/purchases/recon';
import { derivePurchases } from '../src/engine/purchases/section';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register')!;
const books = await purchaseRows(reg.name, reg.bytes!, fy);
const rows2b = process2b(
  files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  [],
).rows.map(row);
let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.21', 'tobin', T);
const run = () => derivePurchases(purchasesSection.inputs(c, { bookRows: books.rows, rows2b }));
const base = run();
const first = base.items.find(i => i.status.startsWith('Matched') && i.category)!;
assert.ok(first.category, 'every item shows the category the engine gave it');
assert.ok(first.category!.nature && first.category!.treatment);

// the case's choice = the old page's choice
const treatment = TREATMENTS.find(t => t.label !== first.category!.treatment && t.label === TREAT.NOITC)!.label;
c = setDecision(c, { section: 'purchases', kind: 'category', key: first.key }, { treatment }, 'tobin', T);
const mine = run();
const choices: CatChoices = new Map([[first.key, { treatment }]]);
const direct = reconPurchases(
  books.rows,
  rows2b,
  fy,
  '2026-27',
  new Map(),
  undefined,
  [],
  DEFAULT_MATCH,
  new Set(),
  new Set(),
  choices,
  DEFAULT_KW,
);
assert.equal(
  JSON.stringify(mine.items.map(i => i.row)),
  JSON.stringify(direct.rows),
  'same rows as the engine called by hand with the same choice',
);
const after = mine.items.find(i => i.key === first.key)!;
assert.equal(after.category!.treatment, treatment);
assert.equal(after.category!.tsrc, 'You', 'and it says the choice is yours');
assert.match(categoryPanel(c, mine), /\(yours\)/);
// taken back: as before
c = setDecision(c, { section: 'purchases', kind: 'category', key: first.key }, null, 'tobin', T);
assert.equal(JSON.stringify(run().items.map(i => i.row)), JSON.stringify(base.items.map(i => i.row)));

// URD: the case's tag = the old URD mark
const sup = base.items.find(i => i.gstin && i.status.startsWith('Matched'))!;
c = setDecision(c, { section: 'purchases', kind: 'urd', key: sup.gstin }, 'URD', 'tobin', T);
const urdDirect = reconPurchases(
  books.rows,
  rows2b,
  fy,
  '2026-27',
  new Map(),
  undefined,
  [],
  DEFAULT_MATCH,
  new Set(),
  new Set([`URD:${sup.gstin}`]),
  new Map(),
  DEFAULT_KW,
);
assert.equal(JSON.stringify(run().items.map(i => i.row)), JSON.stringify(urdDirect.rows), 'same rows as the old URD mark');
console.log('purchases-category ok');
