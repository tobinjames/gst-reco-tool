// Last year's filed GSTR-9 JSON (offline tool format, fp = March of the last FY): read as a portal GSTR-9 of the previous year, so
// Table 13 (key 13) is there for the Reviewer checks on 6A1 and 9C 12B. Synthetic values.
// Run: npx tsx test/portal9-prior-year.test.ts (or npm test)
import assert from 'assert/strict';
import { isPortal9, processPortal9 } from '../src/engine/parse/portal9';

const j = {
  gstin: '27AAACD0000A1Z9',
  fp: '032025',
  fil_dt: '19-12-2025',
  table4: { b2b: { txval: 1000, camt: 90, samt: 90, iamt: 0, csamt: 0 } },
  table10: { itc_availd: { camt: 57545, samt: 57545, iamt: 0, csamt: 0 }, itc_rvsl: { camt: 0, samt: 0, iamt: 0, csamt: 0 } },
};
assert.ok(isPortal9(j));
const p = processPortal9(j);
assert.equal(p.fy, '2024-25');
const t13 = p.rows.find(r => r.key === '13')!;
assert.ok(t13, 'Table 13 is read');
assert.deepEqual(t13.amt, [0, 57545, 57545, 0, 0], 'taxable, cgst, sgst, igst, cess');
console.log('portal9 prior year ok');
