// Old workpapers keep working: every saved workbook in test/workpapers/<version>/ (made by that released version of the tool)
// must still be recognised by the current build, give back its settings and source files, and be accepted as the starting
// point for the next run. Golden results are in test/workpapers/expected.json (refresh with --update after a deliberate change).
// A fixture folder for the current LOADER_VERSION is required: see test/workpapers/README.md.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'fs';
import assert from 'assert/strict';
import { buildItc, classify } from '../src/engine/annual/build';
import { generate9 } from '../src/engine/annual/gen9';
import { readItemsSheet, ITEMS_SHEET } from '../src/reports/revworkbook';
import { readSavedFiles, migrateState, NewerWorkpaperError, STATE_FORMAT } from '../src/case/state';
import { LOADER_VERSION } from '../src/lib/version';
import { readRows } from '../src/io/integrity';
import { Reader } from '../src/io/xlsx';

const root = new URL('./workpapers/', import.meta.url);
const expPath = new URL('expected.json', root);
const update = process.argv.includes('--update');
const noPdf = async () => {
  throw new Error('no pdf here');
};
const tpl = new Uint8Array(readFileSync(new URL('../template/ITC_Recon_Template.xlsx', import.meta.url)));

assert.ok(
  existsSync(new URL(`v${LOADER_VERSION}/`, root)),
  `No fixtures for v${LOADER_VERSION}: add the workpapers this version makes to test/workpapers/v${LOADER_VERSION}/ (see test/workpapers/README.md)`,
);

const got: Record<string, any> = {};
for (const dir of readdirSync(root).filter(d => /^v\d/.test(d))) {
  for (const f of readdirSync(new URL(`${dir}/`, root)).filter(f => f.endsWith('.xlsx'))) {
    const bytes = new Uint8Array(readFileSync(new URL(`${dir}/${f}`, root)));
    const id = `${dir}/${f}`;
    const [fi, ...more] = await classify(f, bytes, noPdf as any);
    assert.equal(more.length, 0, `${id}: one file in, one out`);
    assert.notEqual(fi.kind, 'Unknown', `${id}: not recognised any more: ${fi.note}`);
    const rd = await Reader.open(bytes);
    const files = fi.saved ? await readSavedFiles(rd, fi.saved) : [];
    assert.equal(files.length, fi.saved?.files?.length ?? 0, `${id}: saved source files come back`);
    for (const x of files) assert.ok(x.bytes.length > 0, `${id}: ${x.name} is empty`);

    if (fi.note === 'ITC reconciliation workbook') {
      const r = await buildItc(tpl, [fi], fi.fy || '2025-26', { gstin: fi.gstin });
      assert.ok(r.bytes.length > 1000, `${id}: refreshing the ITC workbook gives a workbook`);
    }
    if (fi.note === 'Annual return workbook') {
      const g = await generate9(bytes);
      assert.ok(g, `${id}: GSTR-9 JSON still generated`);
    }
    if (rd.has(ITEMS_SHEET)) {
      const rows = await readRows(rd, ITEMS_SHEET, 1);
      assert.ok(Array.isArray(readItemsSheet(rows)), `${id}: reasons read back`);
    }
    got[id] = {
      kind: fi.kind,
      note: fi.note,
      tab: fi.saved?.tab ?? null,
      gstin: fi.gstin ?? null,
      fy: fi.fy ?? null,
      keys: Object.keys(fi.saved?.keys ?? {}).length,
      files: files.length,
    };
  }
}

if (update) {
  writeFileSync(expPath, JSON.stringify(got, null, 2) + '\n');
  console.log('compat: expected.json updated');
} else {
  assert.deepEqual(got, JSON.parse(readFileSync(expPath, 'utf8')), 'an old workpaper reads differently: see expected.json');
}

// ---- the state format itself: older formats are migrated step by step, a newer one is refused plainly
assert.equal(migrateState({ v: 1, keys: {} }).v, STATE_FORMAT);
const mig = { 1: (s: any) => ({ ...s, added: true }), 2: (s: any) => ({ ...s, again: true }) };
const m = migrateState({ v: 1, keys: {} }, mig, 3);
assert.deepEqual([m.v, m.added, m.again], [3, true, true]);
assert.throws(() => migrateState({ v: STATE_FORMAT + 1, keys: {}, app: '9.9' }), NewerWorkpaperError);
assert.throws(() => migrateState({ v: 1, keys: {} }, {}, 2), /No migration/);
console.log(`compat: ${Object.keys(got).length} saved workpapers from earlier versions still open`);
