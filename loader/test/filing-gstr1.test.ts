// filing/gstr1: the JSON is read back with the existing reader (gstr1.ts, used by the annual tab) and must equal the Sales rows;
// document series, splitting, checks before download, preparation / review / filing steps and the lock.
// Run: npx tsx test/filing-gstr1.test.ts (or npm test for all)
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { MemoryStore, Row, SignOffError, recordStep, withCheckChar, LockedPeriodError } from '../src/filing/common';
import { manualRows, applySales, planSales } from '../src/filing/sales';
import {
  buildGstr1,
  documentSeries,
  generateGstr1,
  markPrepared,
  splitJson,
  summariseJson,
  sha256Hex,
} from '../src/filing/gstr1';
import { processGstr1 } from '../src/gstr1';

const OWN = withCheckChar('32AAACJ1234K1Z');
const KA = withCheckChar('29AAAAA0000A1Z');
const KL = withCheckChar('32BBBBB1111B1Z');
const ctx = { gstin: OWN, frequency: 'Monthly' as const };
const P = '102026';
const inv = (o: any) =>
  manualRows(
    { docNo: 'X', docDate: '2026-10-05', lines: [{ rate: 18, taxable: 1000, hsn: '9983' }], ...o },
    ctx,
    'Anu',
    '2026-12-01T10:00:00Z',
  );

// one of everything
const rows: Row[] = [
  ...inv({ docNo: 'INV-0001', partyGstin: KL, partyName: 'Local' }),
  ...inv({
    docNo: 'INV-0002',
    partyGstin: KA,
    pos: '29',
    lines: [
      { rate: 18, taxable: 5000, hsn: '9983' },
      { rate: 5, taxable: 2000, hsn: '1001', uqc: 'KGS', qty: 40 },
    ],
  }),
  ...inv({ docNo: 'INV-0004', partyGstin: KA, pos: '29', section: 'sez_wp' }), // INV-0003 is missing: a gap
  ...inv({ docNo: 'INV-0005', pos: '29', lines: [{ rate: 18, taxable: 200000, hsn: '9983' }] }), // b2cl
  ...inv({ docNo: 'INV-0006', lines: [{ rate: 5, taxable: 300, hsn: '1001' }] }), // b2cs
  ...inv({ docNo: 'INV-0007', pos: '29', lines: [{ rate: 5, taxable: 700, hsn: '1001' }] }), // b2cs inter
  ...inv({ docNo: 'EXP-1', section: 'exp_wp', pos: '96', lines: [{ rate: 18, taxable: 9000, hsn: '9983' }] }).map(r => ({
    ...r,
    'Port Code': 'INCOK1',
    'Shipping Bill No': '99',
    'Shipping Bill Date': '2026-10-03',
  })),
  ...inv({ docNo: 'CN-1', docType: 'Credit note', partyGstin: KL, originalDocNo: 'INV-0001' }),
  ...inv({ docNo: 'CN-2', docType: 'Credit note', lines: [{ rate: 5, taxable: 100, hsn: '1001' }] }), // nets into b2cs
  ...inv({ docNo: 'ADV-1', docType: 'Advance', partyGstin: KL, lines: [{ rate: 18, taxable: 400 }] }),
  ...inv({ docNo: 'ADV-2', docType: 'Advance', lines: [{ rate: 18, taxable: 600 }] }),
  ...inv({ docNo: 'N-1', section: 'nil', lines: [{ rate: 0, taxable: 250, hsn: '1001' }] }),
  ...inv({ docNo: 'N-2', section: 'exempt', partyGstin: KL, lines: [{ rate: 0, taxable: 150, hsn: '1001' }] }),
  // an amendment of an invoice of an earlier period
  ...inv({
    docNo: 'INV-0099',
    partyGstin: KL,
    originalDocNo: 'INV-0099',
    originalDocDate: '2026-09-02',
    docDate: '2026-09-02',
    returnPeriod: P,
  }),
];
assert.equal(rows.find(r => r['Doc No'] === 'INV-0005')!['Section Code'], 'b2cl');

const built = buildGstr1(rows, { gstin: OWN, period: P });
const j = built.json;
assert.equal(built.issues.filter(i => i.level === 'block').length, 0, JSON.stringify(built.issues));
assert.deepEqual(
  Object.keys(j).sort(),
  ['at', 'b2b', 'b2ba', 'b2cl', 'b2cs', 'cdnr', 'cur_gt', 'doc_issue', 'exp', 'fp', 'gstin', 'gt', 'hsn', 'nil'].sort(),
);
assert.equal(j.b2b.length, 2, 'KL and KA customers');
assert.equal(j.b2b.find((x: any) => x.ctin === KA).inv.find((x: any) => x.inum === 'INV-0004').inv_typ, 'SEWP');
assert.equal(
  j.b2b.find((x: any) => x.ctin === KA).inv.find((x: any) => x.inum === 'INV-0002').itms.length,
  2,
  'two rates, two items',
);
assert.equal(j.b2cl[0].pos, '29');
assert.equal(j.exp[0].exp_typ, 'WPAY');
assert.equal(j.exp[0].inv[0].sbpcode, 'INCOK1');
// b2cs: intra Kerala 5% = 300 - 100 (the credit note nets off), inter Karnataka 5% = 700
const cs = j.b2cs.map((x: any) => `${x.sply_ty}|${x.pos}|${x.rt}|${x.txval}`).sort();
assert.deepEqual(cs, ['INTER|29|5|700', 'INTRA|32|5|200']);
assert.equal(j.cdnr[0].nt[0].ntty, 'C');
assert.deepEqual(Object.keys(j.at).sort(), ['at_b2b', 'at_b2c']);
assert.deepEqual(j.nil.inv.map((x: any) => x.sply_ty).sort(), ['INTRAB2B', 'INTRAB2C'].sort());
assert.equal(j.hsn.hsn_b2b.length > 0 && j.hsn.hsn_b2c.length > 0, true);
assert.equal(j.b2ba[0].inv[0].oinum, 'INV-0099');
assert.equal(j.b2ba[0].inv[0].oidt, '02-09-2026');
assert.equal(j.b2b[0].inv[0].idt.length, 10);

// ---- the reader of the annual tab reads our JSON back: same documents, same values
const warns: any[] = [];
const back: any = processGstr1([{ name: 'g1.json', json: j }], '2026-27', '2027-28', warns);
const docs = back.docs as any[];
const sum = (rs: any[], i: number) => Math.round(rs.reduce((a, d) => a + d.amt[i], 0) * 100) / 100;
const mine = (codes: string[]) => rows.filter(r => codes.includes(String(r['Section Code'])) && !r['Original Doc No']);
const col = (rs: any[]) =>
  ['Taxable Value', 'CGST', 'SGST/UTGST', 'IGST', 'Cess'].map(
    c => Math.round(rs.reduce((a, r) => a + (r[c] as number), 0) * 100) / 100,
  );
const reader = (section: string) => docs.filter(d => d.section === section);
const same = (section: string, codes: string[], extra: any[] = []) => {
  const rs = [...mine(codes), ...extra];
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(i => sum(reader(section), i)),
    col(rs),
    `${section} values`,
  );
};
same('B2B', ['b2b', 'sez_wp', 'sez_wop', 'deemed']);
assert.equal(reader('B2B').length, 3, 'three B2B invoices');
same('B2CL', ['b2cl']);
same('EXP', ['exp_wp']);
same(
  'B2BA',
  [],
  rows.filter(r => r['Original Doc No'] && r['Section Code'] === 'b2b'),
); // the amended invoice
assert.equal(reader('B2BA').length, 1);
same(
  'B2CS',
  ['b2cs'],
  rows
    .filter(r => r['Doc No'] === 'CN-2')
    .map(r => ({
      ...r,
      'Taxable Value': -(r['Taxable Value'] as number),
      CGST: -(r.CGST as number),
      'SGST/UTGST': -(r['SGST/UTGST'] as number),
      IGST: -(r.IGST as number),
      Cess: 0,
    })),
);
assert.equal(reader('CDNR').length, 1);
assert.deepEqual(
  [0, 1, 2, 3, 4].map(i => sum(reader('CDNR'), i)),
  col(rows.filter(r => r['Doc No'] === 'CN-1')),
);
assert.equal(sum(reader('AT'), 0), 1000, 'advances received');
assert.equal(back.hsn.length > 0, true);
assert.equal(warns.length, 1, JSON.stringify(warns));
assert.match(
  warns[0].msg,
  /original document not found/,
  "the only message: the amended invoice's original is in an earlier return, not loaded here",
);

// ---- document series: the gap INV-0003 is reported and counted as cancelled
const ser = documentSeries(rows.filter(r => r['Return Period'] === P));
const invs = ser.find(s => s.nature === '1' && s.from.startsWith('INV-'))!;
assert.deepEqual(
  [invs.from, invs.to, invs.totnum, invs.cancel, invs.net_issue, invs.gaps],
  ['INV-0001', 'INV-0007', 7, 1, 6, ['INV-0003']],
);
assert.ok(
  ser.some(s => s.nature === '5' && s.from === 'CN-1'),
  'credit notes are nature 5, debit notes 4',
);
assert.equal(j.doc_issue.doc_det_new[0].doc_num, '1');

// ---- section summary of our own JSON (also readable for the portal's JSON)
const sm = summariseJson(j);
assert.equal(sm.find(s => s.section === 'b2b')!.count, 3);
assert.equal(sm.find(s => s.section === 'cdnr')!.taxable, -1000, 'credit notes reduce');
const sample = JSON.parse(readFileSync(new URL('./fixtures/gstn/gstr1_api_v5.0_sample.json', import.meta.url), 'utf8'));
assert.ok(summariseJson(sample).find(s => s.section === 'b2b')!.count >= 1);

// ---- splitting a big return
const big: any = {
  gstin: OWN,
  fp: P,
  gt: 0,
  cur_gt: 0,
  b2b: [{ ctin: KL, inv: Array.from({ length: 7 }, (_, i) => ({ inum: 'I' + i, itms: [] })) }],
  b2cs: [{ rt: 5 }],
  doc_issue: {},
};
const parts = splitJson(big, 3);
assert.equal(parts.length, 3);
assert.deepEqual(
  parts.map(p => p.b2b[0].inv.length),
  [3, 3, 1],
);
assert.ok(parts[0].b2cs && !parts[1].b2cs, 'summary sections only in the first file');

// ---- the whole flow on a store: checks, download, prepare, review, file, lock
const store = new MemoryStore(() => '2026-12-01T10:00:00Z');
await applySales(store, await planSales(store, rows), { who: 'Anu' });
let gen = await generateGstr1(store, OWN, P, 'Monthly', '2026-12-01');
assert.ok(!gen.check.blocked, JSON.stringify(gen.check.issues.filter(i => i.level === 'block')));
assert.equal(gen.files.length, 1);
assert.equal(gen.files[0].name, `GSTR1_${OWN}_${P}.json`);
assert.equal(gen.files[0].sha, await sha256Hex(gen.files[0].text));
assert.ok(gen.check.issues.some(i => i.code === 'series-gap'));
await markPrepared(store, P, gen, 'Anu', '2026-12-01T10:05:00Z');
assert.equal((await store.readRows('Sales', r => r['Return Period'] === P && r['Status'] === 'In JSON')).length > 0, true);
const per = (await store.readRows('Periods'))[0];
assert.deepEqual([per['GSTR-1 Status'], per['Prepared By'], per['JSON File']], ['Prepared', 'Anu', gen.files[0].name]);
await assert.rejects(
  recordStep(store, { period: P, kind: 'gstr1', step: 'reviewed', who: 'Anu' }),
  SignOffError,
  'the preparer cannot review',
);
await assert.rejects(recordStep(store, { period: P, kind: 'gstr1', step: 'filed', who: 'Bina' }), /reviewed/);
await recordStep(store, { period: P, kind: 'gstr1', step: 'reviewed', who: 'Bina', at: '2026-12-01T11:00:00Z' });
await recordStep(store, { period: P, kind: 'gstr1', step: 'filed', who: 'Bina', arn: 'AA123', filingDate: '2026-12-02' });
assert.ok(await store.isLocked(P, 'gstr1'));
await assert.rejects(store.appendRows('Sales', [{ 'Return Period': P }]), LockedPeriodError);
const log = await store.readRows('SignOff');
assert.deepEqual(
  log.filter(r => r.Period === P && r.Object === 'GSTR-1').map(r => r.Action),
  ['Marked prepared', 'Marked reviewed', 'Marked filed'],
);
// a blocked period gives no files: a bad GSTIN in the rows
const bad = new MemoryStore();
await bad.appendRows(
  'Sales',
  [{ ...rows[0], 'Party GSTIN': '32BBBBB1111B1ZZ', 'Row Id': undefined as any }].map(r => {
    const { 'Row Id': _x, ...rest } = r;
    void _x;
    return rest as any;
  }),
);
gen = await generateGstr1(bad, OWN, P, 'Monthly', '2026-12-01');
assert.ok(gen.check.blocked && gen.files.length === 0);
// an unsupported section is reported, not dropped
const eco = buildGstr1([{ ...rows[0], 'Section Code': 'ecom_9_5' }], { gstin: OWN, period: P });
assert.ok(eco.issues.some(i => i.code === 'ecom-unsupported' && i.level === 'block'));
console.log('filing-gstr1 tests passed');
