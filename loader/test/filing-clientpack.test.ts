// filing/clientpack: the GSTR-1 client pack. The analysis equals the GSTR-1 JSON totals, the variant follows the client's mix,
// the PDF text carries the workbook's numbers, the Excel workings add up, and the confirmation is recorded in the log.
// Fictional data only (client files never go into the repository).
// Run: npx tsx test/filing-clientpack.test.ts (or npm test for all)
import assert from 'assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { MemoryStore, Row, withCheckChar } from '../src/filing/common';
import { manualRows } from '../src/filing/sales';
import { buildGstr1, summariseJson } from '../src/filing/gstr1';
import {
  analyseSales,
  buildSalesPack,
  clientConfirmation,
  packRef,
  recordClientConfirmed,
  recordPack,
  rs,
} from '../src/filing/clientpack';
import { Reader } from '../src/xlsx';

const OWN = withCheckChar('32AAACJ1234K1Z');
const ctx = { gstin: OWN, frequency: 'Monthly' as const };
const NAMES = ['Alpha Traders', 'Beta Foods', 'Gamma Stores', 'Delta Hardware', 'Epsilon Agencies', 'Zeta Distributors'];
const GST = NAMES.map((_, i) => withCheckChar(`32${'ABCDEF'[i]}${'ABCDEF'[(i + 3) % 6]}AAA${1000 + i}K1Z`.slice(0, 14)));
const P = '102026';
let k = 1;
function sales(kind: 'b2b' | 'b2c' | 'mixed'): Row[] {
  k = 1;
  const rows: Row[] = [];
  const inv = (o: any) =>
    rows.push(
      ...manualRows(
        {
          docNo: 'INV-' + String(k++).padStart(4, '0'),
          docDate: '2026-10-05',
          lines: [{ rate: 18, taxable: 1000, hsn: '9983' }],
          ...o,
        },
        ctx,
        'Anu',
        '2026-12-01T10:00:00Z',
      ),
    );
  for (const m of ['09', '10']) {
    const per = m + '2026';
    const from = rows.length;
    if (kind !== 'b2c')
      NAMES.forEach((n, i) =>
        inv({
          docDate: `2026-${m}-${String(3 + i).padStart(2, '0')}`,
          partyGstin: GST[i],
          partyName: n,
          lines: [{ rate: 18, taxable: (7 - i) * 10000, hsn: '9983' }],
        }),
      );
    if (kind !== 'b2b')
      for (let i = 0; i < 12; i++)
        inv({
          docDate: `2026-${m}-${String(1 + i).padStart(2, '0')}`,
          pos: i % 4 ? '32' : '29',
          lines: [{ rate: i % 3 ? 5 : 18, taxable: kind === 'mixed' ? 9000 + i * 100 : 300 + i * 17, hsn: '1001' }],
        });
    for (let i = from; i < rows.length; i++) rows[i]['Return Period'] = per;
  }
  const cn = manualRows(
    {
      docNo: 'CN-1',
      docType: 'Credit note',
      docDate: '2026-10-20',
      partyGstin: GST[1],
      partyName: NAMES[1],
      lines: [{ rate: 18, taxable: 5000, hsn: '9983' }],
    } as any,
    ctx,
    'Anu',
    'x',
  );
  if (kind !== 'b2c') rows.push(...cn.map(r => ({ ...r, 'Return Period': P })));
  return rows;
}
const sum = (l: Row[], c: string) => l.reduce((s, r) => s + (Number(r[c]) || 0), 0);

async function main() {
  // 1. the analysis equals the JSON
  for (const kind of ['b2b', 'b2c', 'mixed'] as const) {
    const rows = sales(kind);
    const a = analyseSales(rows, P);
    const js = summariseJson(buildGstr1(rows, { gstin: OWN, period: P }).json);
    const jt = js.reduce((s, t) => s + t.taxable, 0),
      jx = js.reduce((s, t) => s + t.igst + t.cgst + t.sgst + t.cess, 0);
    assert.ok(Math.abs(a.total.taxable - jt) < 0.5, `${kind}: taxable ${a.total.taxable} vs json ${jt}`);
    assert.ok(Math.abs(a.total.tax - jx) < 0.5, `${kind}: tax ${a.total.tax} vs json ${jx}`);
    assert.equal(a.variant, kind, `variant of a ${kind} client`);
    if (kind === 'b2c') assert.equal(a.topParties.length, 0);
    else assert.equal(a.topParties[0].name, 'Alpha Traders');
  }
  const mixed = analyseSales(sales('mixed'), P);
  assert.ok(mixed.confirm.some(c => /credit note/.test(c)));
  assert.equal(analyseSales(sales('b2b'), P, { variant: 'mixed' }).variant, 'mixed', 'the user may override');
  assert.equal(analyseSales(sales('b2b'), '062026', { quarter: true }).label, 'April to June 2026');
  assert.equal(analyseSales(sales('b2b'), P).label, 'October 2026');
  assert.equal(rs(1234567), 'Rs 12,34,567');
  assert.equal(rs(-5), '-Rs 5');

  // 2. the pack: PDF text and Excel workings
  const store = new MemoryStore();
  await store.appendRows('Sales', sales('mixed'));
  const pack = await buildSalesPack(store, P, {
    gstin: OWN,
    legalName: 'Demo Traders Pvt Ltd',
    who: 'Anu',
    jsonSha: 'a1b2c3d4e5f6',
    today: '2026-11-05',
    version: '0.20',
    fy: '2026-27',
    checks: ['Series gap at INV-0003'],
  });
  assert.equal(pack.ref, `${P}-a1b2c3d4`);
  assert.equal(packRef(P), `${P}-DRAFT`);
  assert.equal(String.fromCharCode(...pack.pdf.slice(0, 5)), '%PDF-');
  const doc = await pdfjs.getDocument({ data: pack.pdf.slice(), useSystemFonts: false, verbosity: 0 }).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i++)
    text += (await (await doc.getPage(i)).getTextContent()).items.map((t: any) => t.str).join(' ') + '\n';
  const a = pack.analysis;
  for (const must of [
    'Demo Traders Pvt Ltd',
    'October 2026',
    rs(a.total.taxable),
    rs(a.total.tax),
    'Alpha Traders',
    'Does this look right?',
    pack.ref,
  ])
    assert.ok(text.includes(must), `PDF should contain "${must}"`);
  assert.equal(doc.numPages, 1, 'the client summary is one page');
  assert.ok(!text.includes('Series gap'), 'technical checks stay out of the client page');

  const x = await Reader.open(pack.xlsx);
  for (const s of [
    'Index',
    'Instructions',
    'Summary',
    'Party-wise',
    'Rates and states',
    'HSN summary',
    'To confirm',
    'Sales rows',
  ])
    assert.ok(x.has(s), `sheet ${s}`);
  const conf = await x.sheet('To confirm');
  assert.ok(
    [...conf.values()].some(c => c.v === 'Series gap at INV-0003'),
    'the checks are in the workings',
  );
  const srow = await x.sheet('Sales rows');
  let sumS = 0,
    n = 0;
  for (const [ref, c] of srow) if (/^S\d+$/.test(ref) && +ref.slice(1) >= 6 && typeof c.v === 'number') (sumS += c.v), n++;
  const periodRows = sales('mixed').filter(r => r['Return Period'] === P);
  assert.equal(n, periodRows.length, 'one workings row per sales row');
  assert.ok(Math.abs(sumS - a.total.taxable) < 0.01, 'signed taxable column adds up to the summary');
  const sm = await x.sheet('Summary');
  assert.ok(Math.abs((sm.get('B6')!.v as number) - a.total.taxable) < 0.01);
  assert.ok(sm.get('B6')!.f && /SUM\('Sales rows'!/.test(sm.get('B6')!.ftext!), 'the figure is a readable formula');
  assert.ok(Math.abs((sm.get('B13')!.v as number) - a.total.tax) < 0.01, 'GST total');
  assert.ok(sum(periodRows, 'Taxable Value') > a.total.taxable, 'credit note is netted off');

  // 3. confirmation record
  assert.equal((await clientConfirmation(store, P)).confirmed, false);
  await recordPack(store, P, 'Anu', pack.ref);
  await recordClientConfirmed(store, { period: P, who: 'Anu', client: 'Mr Rao', how: 'Mail', ref: pack.ref });
  const c = await clientConfirmation(store, P);
  assert.ok(c.confirmed && c.current && c.by.includes('Mr Rao'));
  await recordPack(store, P, 'Anu', `${P}-ffffffff`); // sales changed, a new pack was made
  assert.equal((await clientConfirmation(store, P)).current, false, 'an older confirmation is flagged');
  await assert.rejects(() =>
    Promise.resolve(recordClientConfirmed(store, { period: P, who: 'Anu', client: ' ', how: 'Mail', ref: 'x' })),
  );
  console.log('filing-clientpack: ok');
}
main().catch(e => {
  console.error(e);
  process.exit(1);
});
