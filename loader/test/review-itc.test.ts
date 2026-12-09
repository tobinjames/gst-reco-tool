// Parity: the ITC workbook built from the case (no decisions) on the bundled demo company has the same sheets as the
// golden snapshot of today's Input Reco tab.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildItcFromCase, itcFileName } from '../src/app/review/itc';
import { process2b } from '../src/engine/parse/gstr2b';
import { row } from '../src/engine/annual/build/shared';
import { defaultPurchasesInputs, derivePurchases } from '../src/engine/purchases/section';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { decide, newCase } from '../src/case/commands';
import { dumpBook, freezeClock, plain } from './golden/dump';
import { classifyDir, readRegisters } from './helpers';

freezeClock(); // the build stamps the time into the Summary sheet
const T = '2026-12-09T10:00:00Z';
const dir = new URL('../src/app/demo/itc/', import.meta.url).pathname;
const files = await classifyDir(dir);
const gstin = files.find(f => f.kind === 'GSTR-2B')?.gstin ?? '';
const fy = '2025-26';
const { regs } = await readRegisters(files, { mode: 'itc', fy });
const template = new Uint8Array(readFileSync(new URL('../template/ITC_Recon_Template.xlsx', import.meta.url)));
const inp = { files: files.filter(f => f.kind !== 'Register'), purchases: regs.purchases ?? [] };

const c = newCase({ gstin, fy }, '0.21', 'tobin', T);
const r = await buildItcFromCase(c, inp, template);
const gold = JSON.parse(readFileSync(new URL('./golden/snapshots/itc-demo.json', import.meta.url), 'utf8')) as {
  workbook: { sheets: unknown };
  periods: string[];
  position: unknown;
};
const mine = await dumpBook(r.bytes);
assert.deepEqual(plain(mine.sheets), gold.workbook.sheets, 'same sheets as the Input Reco tab');
assert.deepEqual(r.periods, gold.periods);
assert.deepEqual(plain(r.position), gold.position);
assert.match(itcFileName(c, r), /^ITC_Recon_.*\.xlsx$/);

// a decision made in the case reaches the workbook: marking the first books invoice ineligible changes the sheets
const rows2b = process2b(
  inp.files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  [],
).rows.map(row);
const items = derivePurchases(
  defaultPurchasesInputs(fy, inp.purchases, rows2b, { manual: new Map(), keepApart: new Set() }),
).items;
const target = items.find(i => i.status === 'Matched')?.key;
assert.ok(target, 'the demo has a matched invoice to decide on');
{
  const c2 = decide(c, { section: 'purchases', kind: 'ineligible', key: target }, 'tobin', T);
  const r2 = await buildItcFromCase(c2, inp, template);
  assert.notDeepEqual(plain((await dumpBook(r2.bytes)).sheets), plain(mine.sheets), 'a decision changes the workbook');
}
console.log('review-itc ok');
