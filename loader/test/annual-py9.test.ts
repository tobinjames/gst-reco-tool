// Last year's filed GSTR-9 JSON dropped with this year's files: it goes to the PY_GSTR9 sheet (for the Reviewer checks), never to
// RAW_Portal9, and a lone prior-year JSON does not count as this year's portal GSTR-9.
// Run: npx tsx test/annual-py9.test.ts (or npm test)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorkbook, type InFile } from '../src/engine/annual/build';
import { isGstr9c, processGstr9c } from '../src/engine/parse/portal9c';
import { Reader } from '../src/io/xlsx';

const tpl = new Uint8Array(readFileSync(new URL('../template/GST_Annual_Return_Workbook.xlsx', import.meta.url)));
const py: InFile = {
  name: 'returns_R9_offline_others_0.json',
  kind: 'GSTR-9 (portal)',
  gstin: '27AAACD0000A1Z9',
  fy: '2024-25',
  json: {
    gstin: '27AAACD0000A1Z9',
    fp: '032025',
    table4: { b2b: { txval: 1000, camt: 90, samt: 90, iamt: 0, csamt: 0 } },
    table10: { itc_availd: { camt: 57545, samt: 57545, iamt: 0, csamt: 0 } },
  },
} as InFile;
const res = await buildWorkbook(tpl, [py], '2025-26', { gstin: '27AAACD0000A1Z9' });
const rd = await Reader.open(res.bytes);
const keys: string[] = [];
for (let r = 6; r < 200; r++) {
  const k = String((await rd.get('PY_GSTR9', 'A' + r)).v ?? '');
  if (k) keys.push(k);
}
assert.ok(keys.includes('13'), 'Table 13 of last year is on PY_GSTR9');
const raw = String((await rd.get('RAW_Portal9', 'A6')).v ?? '');
assert.ok(!raw, "last year's JSON is not this year's portal GSTR-9");
assert.ok(!res.warns.some(w => /Portal GSTR-9 is for FY/.test(w.msg)), 'no wrong-year error');
assert.ok(
  res.warns.some(w => /Portal GSTR-9 JSON not loaded/.test(w.msg)),
  "this year's portal JSON is still missing",
);

// Last year's filed GSTR-9C (synthetic): Table 12C lands on PY_GSTR9 as 9C-12C, and the PY GSTR-9 rows stay when both are given.
const c9: InFile = {
  name: 'returns_R9C_offline_others_0.json',
  kind: 'GSTR-9C (filed)',
  gstin: '27AAACD0000A1Z9',
  fy: '2024-25',
  json: {
    gstr9cdata: {
      audited_data: {
        gstin: '27AAACD0000A1Z9',
        fp: '032025',
        table12: { itc_avail: 500, itc_book_earl: 10, itc_book_curr: 267.86 },
      },
    },
  },
} as InFile;
assert.ok(isGstr9c(c9.json), 'detected as 9C');
const p9c = processGstr9c(c9.json);
assert.equal(p9c.fy, '2024-25');
assert.deepEqual(
  p9c.rows.map(r => r.key),
  ['9C-12A', '9C-12B', '9C-12C'],
);
const keysOf = async (bytes: Uint8Array) => {
  const r = await Reader.open(bytes);
  const out: Record<string, number> = {};
  for (let i = 6; i < 200; i++) {
    const k = String((await r.get('PY_GSTR9', 'A' + i)).v ?? '');
    if (k) out[k] = Number((await r.get('PY_GSTR9', 'B' + i)).v ?? 0);
  }
  return out;
};
const both = await buildWorkbook(tpl, [py, c9], '2025-26', { gstin: '27AAACD0000A1Z9' });
const kb = await keysOf(both.bytes);
assert.ok('13' in kb && kb['9C-12C'] === 267.86, 'both PY files are on PY_GSTR9');
const only9c = await buildWorkbook(tpl, [c9], '2025-26', { gstin: '27AAACD0000A1Z9' });
const ko = await keysOf(only9c.bytes);
assert.ok(ko['9C-12C'] === 267.86 && !('13' in ko), 'a lone PY 9C works');
const other = {
  ...c9,
  fy: '2023-24',
  json: { gstr9cdata: { audited_data: { gstin: '27AAACD0000A1Z9', fp: '032024', table12: { itc_book_curr: 5 } } } },
} as InFile;
const wrongYear = await buildWorkbook(tpl, [other], '2025-26', { gstin: '27AAACD0000A1Z9' });
assert.ok(!('9C-12C' in (await keysOf(wrongYear.bytes))), '9C of another year is ignored');
console.log('annual py9 ok');
