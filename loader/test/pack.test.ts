// Client pack: a zip of every tab's workpaper; dropping it restores each workpaper like a separate drop.
import assert from 'assert/strict';
import JSZip from 'jszip';
import { classify } from '../src/engine/annual/build';
import { packEntries, packName, packZip, rememberWorkbook } from '../src/io/pack';

const B = (s: string) => new TextEncoder().encode(s);
rememberWorkbook('itc', 'G1', '2025-26', 'ITC_Recon_G1.xlsx', B('itc'));
rememberWorkbook('revenue', 'G1', '2025-26', 'Revenue_Reco_G1.xlsx', B('rev'));
rememberWorkbook('flow', 'G2', '2025-26', 'GST_Flow_G2.xlsx', B('other client'));
const es = packEntries([], 'G1', '2025-26');
assert.deepEqual(es.map(e => e.tab).sort(), ['itc', 'revenue'], 'only this client and year');
assert.equal(packEntries([], 'G1', '2024-25').length, 0);
// a workpaper dropped in earlier is included; one built in this session replaces it
const dropped = {
  name: 'old_itc.xlsx',
  kind: 'Workbook',
  bytes: B('old'),
  saved: { tab: 'itc', gstin: 'G1', fy: '2025-26' },
} as any;
const dflow = {
  name: 'flow.xlsx',
  kind: 'Flow workbook',
  bytes: B('flow'),
  saved: { tab: 'flow', gstin: 'G1', fy: '2025-26' },
} as any;
const two = packEntries([dropped, dflow], 'G1', '2025-26');
assert.equal(two.find(e => e.tab === 'itc')!.name, 'ITC_Recon_G1.xlsx');
assert.equal(two.find(e => e.tab === 'flow')!.from, 'loaded');
const z = await JSZip.loadAsync(await packZip(two));
assert.ok(z.file('ITC_Recon_G1.xlsx') && z.file('Revenue_Reco_G1.xlsx') && z.file('flow.xlsx'));
assert.equal(packName('G1', '2025-26'), 'Client_Pack_G1_2025-26.zip');
// the Loader's file reader opens a zip of files like several drops (here: unsupported types come back as Unknown, one each)
const out = await classify('Client_Pack.zip', await packZip(two), async () => ({}) as any);
assert.equal(out.length, 3);
console.log('pack ok');

// real workpapers in one zip: each is recognised with its saved state, as when dropped one by one
import { readFileSync } from 'fs';
const wp = (n: string) => new Uint8Array(readFileSync(new URL(`./workpapers/v0.20/${n}`, import.meta.url)));
const real = await packZip(
  ['ITC_Recon_demo_b2.xlsx', 'Revenue_Reco_demo_b2.xlsx', 'GST_Flow_demo_b2.xlsx'].map(n => ({
    tab: 'itc' as const,
    name: n,
    bytes: wp(n),
    from: 'loaded' as const,
  })),
);
const got = await classify('Client_Pack.zip', real, async () => ({}) as any);
assert.equal(got.length, 3);
assert.deepEqual(got.map(f => f.kind).sort(), ['Flow workbook', 'Revenue workbook', 'Workbook']);
console.log('pack: real workpapers restored from one zip');
