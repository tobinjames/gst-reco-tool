// GSTR-1A JSON (amends / adds to the GSTR-1 of the same month; same layout and keys as GSTR-1). Fixtures follow the GSTN
// GSTR1A Save payload v2.0 (developer.gst.gov.in). Run: npx tsx test/gstr1a.test.ts
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { is1AName, processGstr1, type G1File } from '../src/engine/parse/gstr1';
import type { Warn } from '../src/lib/util';

const load = (f: string) => JSON.parse(readFileSync(new URL('./fixtures/gstn/' + f, import.meta.url), 'utf8')) as G1File['json'];
const g1: G1File = { name: 'GSTR1_082025.json', json: load('gstr1a_base_gstr1.json') };
const g1a: G1File = { name: 'GSTR1A_082025.json', json: load('gstr1a_sample.json') };
type R = { key: string; amt: number[]; info: unknown[] };
const sumKey = (rows: R[], k: string) => rows.filter(r => r.key === k).reduce((a, r) => a + r.amt[0], 0);

// GSTR-1A is told from GSTR-1 by the file name only (the JSON has the same keys)
for (const n of [
  'GSTR1A_082025.json',
  'gstr-1a.json',
  'R1A_29AABCT1332L1ZD_082025.json',
  'returns_GSTR_1A (2).json',
  'gstr1a.zip',
])
  assert.ok(is1AName(n), n);
for (const n of ['GSTR1_082025.json', 'gstr1.json', 'R1_082025.json', 'gstr1_data.json', 'sales1a.json'])
  assert.ok(!is1AName(n), n);

// GSTR-1 alone is unchanged
{
  const { rows } = processGstr1([g1], '2025-26', '2026-27', []);
  assert.equal(sumKey(rows, '4B'), 10000);
  assert.equal(sumKey(rows, '4A'), 1000);
}

// GSTR-1 + GSTR-1A: the new invoice is added, INV-100 is amended once (the difference only), nothing is counted twice
{
  const w: Warn[] = [];
  const { rows, hsn } = processGstr1([g1, g1a], '2025-26', '2026-27', w);
  assert.equal(sumKey(rows, '4B'), 10000 + 10000, 'GSTR-1 INV-100 plus the invoice added in GSTR-1A');
  assert.equal(sumKey(rows, '4K'), 40000, 'INV-100 amended from 10,000 to 50,000: only the increase');
  assert.equal(sumKey(rows, '4A'), 2000, 'B2CSA replaces the GSTR-1 B2CS line of the month (1,000 -> 2,000): netted, not added');
  assert.equal(hsn.length, 1, 'only the GSTR-1 HSN summary is read');
  assert.ok(
    w.some(x => x.file === g1a.name && /nil-rated/.test(x.msg)),
    'GSTR-1A nil-rated totals are flagged, not guessed',
  );
  assert.equal(sumKey(rows, '5D') + sumKey(rows, '5E') + sumKey(rows, '5F'), 300, 'GSTR-1A nil rows are not added');
  assert.ok(rows.some(r => String(r.info[11]).includes('GSTR-1A amendment')));
  assert.ok(rows.some(r => String(r.info[11]).includes('GSTR-1A: added')));
}

// the order of the files does not matter
{
  const tot = (r: R[]) => r.reduce((s, x) => s + x.amt.reduce((p, q) => p + q, 0), 0);
  assert.equal(
    tot(processGstr1([g1, g1a], '2025-26', '2026-27', []).rows),
    tot(processGstr1([g1a, g1], '2025-26', '2026-27', []).rows),
  );
}

// a GSTR-1A without the month's GSTR-1: the amendment is flagged and not counted
{
  const w: Warn[] = [];
  const { rows } = processGstr1([g1a], '2025-26', '2026-27', w);
  assert.equal(sumKey(rows, '4K'), 0);
  assert.ok(w.some(x => /GSTR-1A/.test(x.msg) && /original is not in the loaded GSTR-1/.test(x.msg)));
}

// a GSTR-1A is not taken as a repeat download of the same month's GSTR-1
{
  const w: Warn[] = [];
  processGstr1([g1, { name: 'GSTR1A_x.json', json: structuredClone(g1.json) }], '2025-26', '2026-27', w);
  assert.ok(!w.some(x => /already loaded/.test(x.msg)));
}
console.log('gstr1a ok');
