// Matching two documents by hand: the books document and the document of the other side (2B or GSTR-1) are paired under a new
// match code; codes are never reused; the engine treats them as matched; undo separates them again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchByHand, nextMatchCode, newCase, undo } from '../src/case/commands';
import { decisionsOf } from '../src/case/decisions';
import { purchasesSection } from '../src/app/purchases/section';
import { salesSection } from '../src/app/sales/section';
import { sectionHtml, initialUi } from '../src/app/section-view';
import { purchasesDef } from '../src/app/purchases/def';
import { classify } from '../src/engine/annual/build/classify';
import { row } from '../src/engine/annual/build/shared';
import { processGstr1, type G1File } from '../src/engine/parse/gstr1';
import { process2b } from '../src/engine/parse/gstr2b';
import { salesRows } from '../src/engine/parse/regrows';
import { derivePurchases } from '../src/engine/purchases/section';
import { deriveSales } from '../src/engine/sales/section';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
// ---- purchases: same supplier, invoice numbers nothing alike and amounts too far apart to pair on their own
const fy = '2026-27';
const f2b = await classify(
  '2b.json',
  new Uint8Array(readFileSync(new URL('./fixtures/gstr2b_102026_synthetic.json', import.meta.url))),
  async () => {
    throw new Error('no pdf');
  },
);
const rows2b = process2b(
  f2b.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  '2025-26',
  '2027-28',
  [],
).rows.map(row);
const book = (no: string, name: string, gstin: string, t: number, c: number, s: number) => [
  46296,
  no,
  name,
  gstin,
  'B2B',
  'Inputs',
  'Availed',
  fy,
  '',
  '',
  null,
  18,
  t,
  c,
  s,
  0,
  0,
  '',
];
const bookRows = [book('LEDGER-7', 'SHARMA STEEL TRADERS', '27AABCS1234F1Z5', 90000, 8100, 8100)];
let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.21', 'tobin', T);
const run = () => derivePurchases(purchasesSection.inputs(c, { bookRows, rows2b }));
let r = run();
const b = r.items.find(i => i.status === 'In books, not in 2B')!;
const o = r.items.find(i => i.status === 'In 2B, not in books' && i.gstin === '27AABCS1234F1Z5')!;
assert.ok(b && o, 'one on each side to start with');
assert.match(
  sectionHtml(purchasesDef, c, r, { ...initialUi(), tab: 'invoices' }, [], []),
  /data-pair=/,
  'the rows can be ticked',
);

assert.equal(nextMatchCode(c, 'purchases'), 'M001');
c = matchByHand(c, 'purchases', [b.key], [o.key], 'tobin', T);
const m1 = decisionsOf(c, 'purchases', 'match')[0];
assert.equal(m1.key, 'M001');
assert.deepEqual(m1.value, { b: [b.key], r: [o.key] });
r = run();
assert.ok(!r.items.some(i => i.key === b.key && i.status === 'In books, not in 2B'), 'no longer in books only');
assert.ok(
  r.items.some(i => i.status.startsWith('Matched') && i.gstin === '27AABCS1234F1Z5'),
  'paired',
);
// undo separates them; the code is not reused
c = undo(c, m1.id, 'tobin', T);
assert.equal(run().items.filter(i => i.status === 'In books, not in 2B').length, 1);
assert.equal(nextMatchCode(c, 'purchases'), 'M002');
assert.throws(() => matchByHand(c, 'purchases', [], [o.key], 'tobin', T), /at least one/);

// ---- sales: the demo company has unmatched documents on both sides
const sfy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/revenue/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register' && /sales/i.test(f.name))!;
const sbooks = await salesRows(reg.name, reg.bytes!, sfy);
const rows1 = processGstr1(
  files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json as G1File['json'] })),
  sfy,
  fyShift(sfy, 1),
  [],
).rows.map(row);
let sc = newCase({ gstin: '32AAACJ1234K1Z5', fy: sfy }, '0.21', 'tobin', T);
const srun = () => deriveSales(salesSection.inputs(sc, { bookRows: sbooks.rows, rows1 }));
const before = srun();
const bo = before.items.filter(i => i.status === 'In books, not in GSTR-1');
const go = before.items.filter(i => i.status === 'In GSTR-1, not in books');
assert.ok(bo.length && go.length);
sc = matchByHand(sc, 'sales', [bo[0].key], [go[0].key], 'tobin', T);
const after = srun();
assert.equal(after.items.filter(i => i.status === 'In books, not in GSTR-1').length, bo.length - 1);
assert.equal(after.items.filter(i => i.status === 'In GSTR-1, not in books').length, go.length - 1);
console.log('match-by-hand ok');
