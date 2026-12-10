// Last year's filed GSTR-9 JSON dropped with this year's files: it goes to the PY_GSTR9 sheet (for the Reviewer checks), never to
// RAW_Portal9, and a lone prior-year JSON does not count as this year's portal GSTR-9.
// Run: npx tsx test/annual-py9.test.ts (or npm test)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorkbook, type InFile } from '../src/engine/annual/build';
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
console.log('annual py9 ok');
