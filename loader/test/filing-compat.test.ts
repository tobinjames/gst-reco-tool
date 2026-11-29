// Old filing workbooks keep opening: every saved workbook in test/filing-workbooks/v<schema>/ is opened with the current build
// (upgraded by SCHEMA_MIGRATIONS when its schema is older), its rules still hold, and its content matches expected.json.
// Refresh expected.json with --update after a deliberate change. A folder for the current SCHEMA_VERSION is required.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import assert from 'assert/strict';
import { ExcelStore, SCHEMA_MIGRATIONS, SCHEMA_VERSION, SchemaError, TABLE_NAMES } from '../src/filing/common';

const root = new URL('./filing-workbooks/', import.meta.url);
const expPath = new URL('expected.json', root);
assert.ok(
  existsSync(new URL(`v${SCHEMA_VERSION}/`, root)),
  `No saved filing workbook for schema ${SCHEMA_VERSION}: see test/filing-workbooks/README.md`,
);

const got: Record<string, any> = {};
for (const dir of readdirSync(root).filter(d => /^v\d/.test(d))) {
  for (const f of readdirSync(new URL(`${dir}/`, root)).filter(f => f.endsWith('.xlsx'))) {
    const bytes = new Uint8Array(readFileSync(new URL(`${dir}/${f}`, root)));
    const { store, warnings } = await ExcelStore.open(bytes);
    const snap = await store.exportSnapshot();
    assert.equal(snap.schema, SCHEMA_VERSION);
    assert.equal(store.client('Schema Version'), SCHEMA_VERSION, `${dir}/${f}: upgraded to the current schema`);
    // still a working store: a new row in an open period, a filed period still locked, ids and sign-off numbers continue
    for (const p of await store.listPeriods())
      if (await store.isLocked(p, 'gstr1')) await assert.rejects(store.appendRows('Sales', [{ 'Return Period': p }]), /locked/);
    const [r] = await store.appendRows('Sales', [{ 'Return Period': '122099' }]);
    assert.ok(String(r['Row Id']).startsWith('S'));
    // saving and opening again loses nothing
    const again = await (await ExcelStore.open(await store.save())).store.exportSnapshot();
    assert.equal(again.tables.Sales.length, snap.tables.Sales.length + 1);
    got[`${dir}/${f}`] = {
      client: store.client('GSTIN'),
      rows: Object.fromEntries(TABLE_NAMES.map(t => [t, (snap.tables[t] ?? []).length])),
      periods: await store.listPeriods(),
      warnings,
    };
  }
}
if (process.argv.includes('--update')) {
  writeFileSync(expPath, JSON.stringify(got, null, 2) + '\n');
  console.log('filing-compat: expected.json updated');
} else
  assert.deepEqual(got, JSON.parse(readFileSync(expPath, 'utf8')), 'an old filing workbook reads differently: see expected.json');

// migrations: an older schema is upgraded step by step; a newer one or an unknown old one is refused plainly
const { default: JSZip } = await import('jszip');
const bytes = new Uint8Array(readFileSync(new URL(`v${SCHEMA_VERSION}/Filing_demo.xlsx`, root)));
const withVersion = async (v: string) => {
  const z = await JSZip.loadAsync(bytes);
  const names = (await z.file('xl/workbook.xml')!.async('string'))
    .match(/<sheet\b[^>]*name="([^"]+)"/g)!
    .map(x => x.match(/name="([^"]+)"/)![1]);
  const sheet = `xl/worksheets/sheet${names.indexOf('Client') + 1}.xml`;
  let xml = await z.file(sheet)!.async('string');
  const ss = z.file('xl/sharedStrings.xml');
  if (ss) {
    let t = await ss.async('string');
    t = t.replace(`>${SCHEMA_VERSION}<`, `>${v}<`);
    z.file('xl/sharedStrings.xml', t);
  }
  xml = xml.replace(`>${SCHEMA_VERSION}<`, `>${v}<`);
  z.file(sheet, xml);
  return z.generateAsync({ type: 'uint8array' });
};
await assert.rejects(
  ExcelStore.open(await withVersion('99.0')),
  (e: any) => e instanceof SchemaError && /newer version/.test(e.message),
);
await assert.rejects(ExcelStore.open(await withVersion('0.1')), /cannot upgrade/);
SCHEMA_MIGRATIONS['0.1'] = { to: SCHEMA_VERSION, run: () => {} };
const up = await ExcelStore.open(await withVersion('0.1'));
assert.equal(up.store.client('Schema Version'), SCHEMA_VERSION);
assert.ok(up.warnings.some(w => /upgraded/.test(w)));
delete SCHEMA_MIGRATIONS['0.1'];
console.log(`filing-compat: ${Object.keys(got).length} saved filing workbook(s) still open`);
