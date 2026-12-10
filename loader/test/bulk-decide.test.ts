// A bulk action: the same decision for many items, each with its own undo line; items that already have the value are left alone;
// null takes the decisions back; and one action list shown on the Purchases tabs (the screen has the tab strip, the select-all and the bulk bar).
import assert from 'node:assert/strict';
import { bulkDecide, newCase } from '../src/case/commands';
import { decisionsOf } from '../src/case/decisions';
import { purchasesDef } from '../src/app/purchases/def';
import { initialUi, sectionHtml } from '../src/app/section-view';
import { purchasesSection } from '../src/app/purchases/section';
import { invoiceKeep } from '../src/app/purchases/filters';
import { process2b } from '../src/engine/parse/gstr2b';
import { purchaseRows } from '../src/engine/parse/regrows';
import { row } from '../src/engine/annual/build/shared';
import { derivePurchases } from '../src/engine/purchases/section';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const T = '2026-12-10T10:00:00Z';
let c = newCase({ gstin: '27AAACD0000A1Z9', fy: '2025-26' }, '0.22', 'tobin', T);
const spec = (kind: 'keep-apart' | 'rcm') => ['a', 'b', 'c'].map(key => ({ section: 'purchases' as const, kind, key }));
c = bulkDecide(c, spec('rcm'), true, 'tobin', T);
assert.equal(decisionsOf(c, 'purchases', 'rcm').length, 3, 'one decision per item');
const n = c.decisions.length;
c = bulkDecide(c, spec('rcm'), true, 'tobin', T);
assert.equal(c.decisions.length, n, 'the same value again changes nothing');
c = bulkDecide(c, spec('keep-apart').slice(0, 2), true, 'tobin', T);
assert.equal(decisionsOf(c, 'purchases').length, 5, 'another kind on some of them');
c = bulkDecide(c, spec('rcm'), null, 'tobin', T);
assert.equal(decisionsOf(c, 'purchases', 'rcm').length, 0, 'taken back');
assert.equal(decisionsOf(c, 'purchases', 'keep-apart').length, 2, 'other kinds untouched');
c = bulkDecide(c, spec('rcm').slice(0, 1), null, 'tobin', T);
assert.equal(c.decisions.filter(d => d.undoes).length, 3, 'taking back what is not there adds nothing');

// the screen
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register')!;
const books = (await purchaseRows(reg.name, reg.bytes!, fy)).rows;
const rows2b = process2b(
  files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  [],
).rows.map(row);
const r = derivePurchases(purchasesSection.inputs(c, { bookRows: books, rows2b }));
const html = (tab: string, ui = {}) => sectionHtml(purchasesDef, c, r, { ...initialUi(), tab, ...ui }, [], []);
for (const t of ['Overview', 'Summary', 'Suppliers', 'Invoices', 'Data & mapping', 'Match settings'])
  assert.ok(html('overview').includes(`>${t.replace('&', '&amp;')}</button>`), `tab ${t}`);
assert.ok(
  html('overview').includes('cs-tiles') && !html('overview').includes('id="csItems"'),
  'the overview has the tiles, not the items',
);
const inv = html('invoices');
assert.ok(
  inv.includes('id="csItems"') &&
    inv.includes('id="selAll"') &&
    inv.includes('data-sel=') &&
    inv.includes('id="bulkBar"') &&
    inv.includes('hidden'),
  'items with select-all and a hidden bulk bar',
);
assert.ok(inv.includes('data-sort="0"') && inv.includes('id="pcStatus"'));
const some = r.items[0].key;
const ticked = html('invoices', { sel: new Set([some]) });
assert.ok(ticked.includes('1 selected') && ticked.includes('checked'));
const sorted = html('invoices', { sort: { col: 0, dir: -1 } });
assert.ok(sorted.includes('▼'));
const filtered = html('invoices', { status: ['In books, not in 2B'] });
assert.ok((filtered.match(/<tr>/g) ?? []).length < (inv.match(/<tr>/g) ?? []).length, 'a status filter shows fewer rows');
console.log('bulk-decide: one decision per item, tabs, select-all, bulk bar, sort and status filter OK');

// the filters of the Invoices tab
{
  const keep = (xf: Record<string, string>) => {
    const k = invoiceKeep(r, { ...initialUi(), xf });
    return r.items.filter(i => k(i.key)).length;
  };
  const all = r.items.length;
  assert.equal(keep({}), all);
  assert.ok(keep({ look: '1' }) < all && keep({ look: '1' }) > 0, 'needs a look: the unmatched ones');
  assert.ok(keep({ diffOnly: '1' }) < all);
  assert.equal(keep({ minDiff: '99999999' }), 0);
  assert.equal(keep({ from: '2099-01-01' }), 0, 'a date range after every invoice');
  assert.equal(keep({ to: '2099-01-01' }), all - r.items.filter(i => !/^\d{2}-\d{2}-\d{4}$/.test(i.date)).length);
  const nature = r.items.find(i => i.category)!.category!.nature;
  assert.ok(keep({ nature }) > 0 && keep({ nature }) <= all);
  assert.equal(keep({ nature: 'no such nature' }), 0);
  const bar = html('invoices');
  assert.ok(
    bar.includes('id="xfBar"') &&
      bar.includes('data-xf="from"') &&
      bar.includes('data-xf="minDiff"') &&
      bar.includes('id="bulkCat"'),
  );
  assert.ok(html('invoices', { xf: { look: '1' } }).includes('id="xfClear"'));
  assert.ok(
    !html('invoices').includes('Release (allow matching again)</option>') === false,
    'bulk-only actions are in the bulk bar',
  );
  assert.ok(!/data-act=[^>]*>.*Release/.test(html('invoices').replace(/\n/g, ' ')), 'and not on a row');
  console.log('bulk-decide: invoice filters OK');
}
