// The register mapping of the Purchases screen: the preview lists the columns and fields, a change from the person (sheet, heading row,
// one column, extra amount columns, defaults) changes the rows the matching reads, a column that is not found is reported, and "back
// to automatic" restores the automatic reading. The same register file keeps its mapping under one signature.
import assert from 'node:assert/strict';
import { applyMapChange, mappingHtml } from '../src/app/purchases/mapping';
import { purchaseRows, registerPreview, registerSig, type RegSetup } from '../src/engine/parse/regrows';
import { readTable } from '../src/engine/parse/register';
import { classifyDir } from './helpers';

const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register')!;
const auto = await purchaseRows(reg.name, reg.bytes!, fy);
assert.ok(auto.rows.length > 10, 'the demo register is read automatically');
const pre = await registerPreview(reg.name, reg.bytes!, fy, 'purchases');
assert.equal(pre.missing.length, 0, 'nothing is missing in the demo register');
assert.ok(pre.columns.length > 8 && pre.fields.some(f => f.id === 'gstin') && pre.fields.some(f => f.id === 'cgst' && f.multi));
assert.equal(pre.changed, false);
assert.equal(
  pre.sig,
  registerSig('purchases', await readTable(reg.name, reg.bytes!)),
  'same signature from the file and the preview',
);

// defaults reach the rows
const col = (rows: unknown[][], i: number) => new Set(rows.map(r => r[i]));
const base = col(auto.rows, 5);
const cap = await purchaseRows(reg.name, reg.bytes!, fy, { defaults: { itcType: 'Capital Goods' } });
assert.equal(cap.rows.length, auto.rows.length);
assert.ok(
  [...col(cap.rows, 5)].some(v => v === 'Capital Goods') || [...base].every(v => v !== 'Inputs'),
  'the ITC type default is applied where the register has none',
);

// a column the person points to is used; unmapping a needed column is reported
const no = pre.map.no as number;
const gone = await purchaseRows(reg.name, reg.bytes!, fy, { map: { no: -1 } });
assert.ok(gone.problem?.includes('Columns not recognised'), 'a needed field without a column is reported');
const back = await purchaseRows(reg.name, reg.bytes!, fy, { map: { no } });
assert.deepEqual(back.rows, auto.rows, 'pointing a field to the column it already had changes nothing');
const prev2 = await registerPreview(reg.name, reg.bytes!, fy, 'purchases', { map: { no: -1 } });
assert.deepEqual(prev2.missing, [pre.fields.find(f => f.id === 'no')!.label]);
assert.equal(prev2.changed, true);

// the changes the screen makes
let s: RegSetup | undefined;
s = applyMapChange(s, pre, { t: 'field', id: 'no', cols: [no], multi: false });
assert.deepEqual(s?.map, { no });
assert.equal(s?.sheet, pre.sheet, 'the sheet and heading row in use are kept with a column choice');
s = applyMapChange(s, pre, { t: 'field', id: 'cess', cols: [], multi: true });
assert.deepEqual(s?.map?.cess, -1, 'removing the last column of a multi field = not used');
s = applyMapChange(s, pre, { t: 'default', k: 'status', v: 'Not availed' });
assert.equal(s?.defaults?.status, 'Not availed');
const other = applyMapChange(s, pre, { t: 'sheet', v: 0 });
assert.equal(other?.map, undefined, 'another sheet: columns are found again');
assert.equal(other?.defaults?.status, 'Not availed', 'but the defaults stay');
const hdr = applyMapChange(s, pre, { t: 'header', v: 3 });
assert.equal(hdr?.header, 3);
assert.equal(hdr?.map, undefined);
assert.equal(applyMapChange(s, pre, { t: 'reset' }), undefined);

// the screen
const html = mappingHtml([prev2], { files: 12, rows: 340, months: 12 }, ['a warning']);
assert.ok(html.includes('Needs mapping') && html.includes('data-rmap="field"') && html.includes('No column'));
assert.ok(html.includes('12 GSTR-2B file(s)') && html.includes('nothing to map') && html.includes('a warning'));
assert.ok(mappingHtml([], null, []).includes('No purchase register yet'));
console.log('purchases-mapping: preview, overrides reach the rows, missing column reported, screen OK');
