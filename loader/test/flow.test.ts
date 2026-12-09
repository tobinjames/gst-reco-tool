// GST ledger flow: readers + engine on the synthetic demo company (test/fixtures/ledgers, made by make_ledger_fixtures.py)
// Run: npx tsx test/flow.test.ts (or npm test for all)
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { readTable } from '../src/engine/parse/register';
import { parsePortal } from '../src/engine/parse/portalledgers';
import { accountsOf, guessAccount, isGstName, parseBooks } from '../src/engine/parse/flowbooks';
import { HEAD_KEYS, Inputs, bucketLabel, run, ymLabel } from '../src/engine/ledgers/engine';

const fx = (f: string) => new Uint8Array(readFileSync(new URL('./fixtures/ledgers/' + f, import.meta.url)));
const portal: Inputs['portal'] = [];
for (const f of ['demo_credit_ledger.csv', 'demo_cash_ledger.csv', 'demo_liability_register.csv']) {
  const p = parsePortal((await readTable(f, fx(f)))[0].rows);
  assert.deepEqual(p.problems, [], f + ' parses without balance breaks');
  portal.push({ file: f, ledger: p });
}
const gl = parseBooks(
  'demo_tally_gl_dump.xlsx',
  (await readTable('demo_tally_gl_dump.xlsx', fx('demo_tally_gl_dump.xlsx')))[0].rows,
);
assert.equal(gl.format, 'tally-dump');
assert.deepEqual(gl.skipped, [{ reason: '"Purchase Order" vouchers do not post to the books', count: 4 }]);
const accMap: Inputs['accMap'] = {};
for (const a of accountsOf([gl])) if (isGstName(a.name)) accMap[a.name] = guessAccount(a.name) as any;
console.log(accMap);
const inp: Inputs = {
  fy: '2025-26',
  from: '2025-04',
  to: '2026-03',
  books: [gl],
  portal,
  accMap,
  overrides: {},
  bal: { books: { 'Input CGST': { opening: 10000 }, 'Input SGST': { opening: 9500 } }, portal: {} },
};
const r = run(inp);
// every difference row is fully accounted for by its reconciling items (opening rows by the opening items)
const keys = new Set([...Object.keys(r.flowBooks.rows), ...Object.keys(r.flowPortal.rows)]);
for (const k of keys)
  for (const h of HEAD_KEYS) {
    const d = (r.flowBooks.rows[k]?.[h] || 0) - (r.flowPortal.rows[k]?.[h] || 0);
    const it = r.items.filter(i => i.bucket === k).reduce((s, i) => s + i.amt[h], 0);
    assert.ok(Math.abs(d - it) < 0.01, `${k} ${h}: difference ${d} vs items ${it}`);
  }
for (const blk of ['itc', 'liab', 'cash'] as const)
  for (const h of HEAD_KEYS) {
    const d = r.flowBooks.opening[blk][h] - r.flowPortal.opening[blk][h];
    const it = r.items.filter(i => i.bucket === 'opening' && i.block === blk).reduce((s, i) => s + i.amt[h], 0);
    assert.ok(Math.abs(d - it) < 0.01, `opening ${blk} ${h}`);
  }
const find = (cat: string, bucket: string) => r.items.find(i => i.category === cat && i.bucket === bucket);
const amt = (i: any) => Object.fromEntries(HEAD_KEYS.filter(h => Math.abs(i.amt[h]) > 0.004).map(h => [h, i.amt[h]]));
assert.deepEqual(amt(find('Opening balance', 'opening')), { CGST: 500 }, '1. opening');
assert.deepEqual(amt(find('Netted on portal', 'itc_reversed')), { CGST: 1000, SGST: 1000 }, '2. reversal netted');
assert.deepEqual(find('Timing', 'itc_availed')!.months, ['2025-07', '2025-08'], '3. timing Jul → Aug');
assert.deepEqual(find('Timing', 'itc_availed')!.shift, { IGST: 0, CGST: 1000, SGST: 1000, CESS: 0, ALL: 0 });
assert.deepEqual(amt(find('Tax head', 'out_tax')), { IGST: 1800, CGST: -900, SGST: -900 }, '4. wrong head');
assert.deepEqual(amt(find('Fee booked to tax', 'paid_cash')), { CGST: 50, SGST: 50 }, '5. late fee');
const un = r.items.filter(i => !i.explained);
assert.equal(un.length, 1, 'only the planted unreported sale is unexplained');
assert.deepEqual(amt(un[0]), { CGST: 300, SGST: 300 }, '6. Nov sale');
assert.deepEqual(un[0].months, ['2025-11']);
assert.equal(
  r.books.filter(e => un[0].books.includes(e.id) && e.line.party === 'Walk-in Customer').length,
  2,
  'the Nov output-tax lines are listed behind the item',
);
assert.deepEqual(amt(find('Tax head', 'itc_setoff')), { IGST: -3000, CGST: 3000 }, '7. cross-utilisation');
assert.deepEqual(amt(find('After the period', 'itc_availed')), { IGST: 5000 }, '8. Mar ITC claimed in Apr-26');
assert.deepEqual(amt(find('After the period', 'cash_deposit')), { ALL: -9000 }, '10. Mar challan paid in Apr-26');
assert.equal(r.checks.filter(c => !c.ok).length, 0, 'portal ledgers agree with each other');
assert.equal(r.flowPortal.closing.liab.CGST, 0);
assert.equal(r.flowBooks.closing.itc.IGST, 8000, 'Mar ITC 5,000 + IGST credit 3,000 credited to CGST in books');

// user changes: moving the Nov sale's lines to another flow row is allowed only within the block, and is logged by the caller
const nov = r.books.filter(e => un[0].books.includes(e.id) && e.head !== 'ALL');
const r2 = run({ ...inp, overrides: Object.fromEntries(nov.map(e => [e.id, { period: '2025-12' }])) });
assert.ok(
  r2.items.some(i => !i.explained && i.months.includes('2025-12')),
  'a changed period is still checked against the portal',
);

// year view: comparison per movement, suggested journals, closing statement
import { legSig, yearRecon } from '../src/engine/ledgers/year';
import { itcThreeWay } from '../src/engine/ledgers/itc3';
import { process2b } from '../src/engine/parse/gstr2b';
import { readdirSync } from 'fs';
const y = yearRecon(r, inp, { has2b: true });
const comp = (id: string) => y.comps.find(c => c.id === id)!;
const nzH = (a: any) => Object.fromEntries(HEAD_KEYS.filter(h => Math.abs(a[h]) > 0.004).map(h => [h, a[h]]));
assert.deepEqual(nzH(comp('itc_setoff').rest), { IGST: -3000, CGST: 3000 }, 'set-off: IGST used on the portal, CGST in books');
assert.deepEqual(nzH(comp('itc_net').cutoff), { IGST: 5000 }, 'Mar ITC claimed in Apr-26 is a cut-off');
assert.deepEqual(
  comp('itc_net')
    .months.filter(m => m.any)
    .map(m => m.m),
  ['2025-07', '2025-08', '2026-03'],
  'ITC: the Jul / Aug timing and the Mar cut-off show in its months',
);
assert.equal(comp('itc_net').months.find(m => m.m === '2025-08')!.run, 0, 'and clears by August');
const j1 = y.journals.find(j => j.comps.includes('itc_setoff'))!;
assert.deepEqual(
  j1.legs.map(l => [l.account, l.head, l.dr, l.cr]),
  [
    ['Input CGST', 'CGST', 3000, 0],
    ['Input IGST', 'IGST', 0, 3000],
  ],
  'J1: set-off journal',
);
const j2 = y.journals.find(j => j.comps.includes('paid_cash'))!;
assert.deepEqual(
  j2.legs.map(l => [l.head, l.dr, l.cr]),
  [
    ['ALL', 100, 0],
    ['CGST', 0, 50],
    ['SGST', 0, 50],
  ],
  'J2: late fee booked to tax',
);
for (const c of y.closing)
  for (const h of HEAD_KEYS)
    assert.ok(
      Math.abs(c.diff[h] - c.lines.reduce((s, l) => s + l.amt[h], 0)) < 0.01,
      `closing ${c.block} ${h}: lines explain adjusted books − portal`,
    );
const cl = (b: string) => y.closing.find(c => c.block === b)!;
assert.deepEqual(
  cl('itc').lines.map(l => [l.kind, nzH(l.amt)]),
  [
    ['opening', { CGST: 500 }],
    ['cutoff', { IGST: 5000 }],
  ],
  'ITC closing: opening and cut-off (set-off cleared by J1)',
);
assert.deepEqual(
  cl('liab').lines.map(l => [l.kind, nzH(l.amt)]),
  [['comp', { IGST: 1800, CGST: -600, SGST: -600 }]],
  'liability closing: output tax (wrong head + Nov sale)',
);
assert.deepEqual(
  cl('cash').lines.map(l => [l.kind, nzH(l.amt)]),
  [['cutoff', { ALL: -9000 }]],
  'cash closing: challan paid after the period',
);
assert.ok(!y.closing.some(c => c.lines.some(l => l.kind === 'unexplained')), 'nothing left unexplained on the demo');
// openings in every ledger stay in their own closing statement
const yO = yearRecon(
  run({ ...inp, bal: { ...inp.bal, portal: { liability: { CGST: { opening: 700 } }, cash: { IGST: { opening: 450 } } } } }),
  inp,
  { has2b: true },
);
assert.deepEqual(
  yO.closing.map(c => c.lines.filter(l => l.kind === 'opening').length),
  [1, 1, 1],
  'one opening line per ledger',
);
// ITC three ways on the demo GSTR-2B
const D2 = new URL('./fixtures/ledgers/', import.meta.url);
const f2b = readdirSync(D2)
  .filter(f => f.startsWith('demo_2b_'))
  .map(f => ({ name: f, json: JSON.parse(readFileSync(new URL(f, D2), 'utf8')) }));
const raw = process2b(f2b, '2025-26', '2024-25', '2026-27', []).rows.map(x => [x.key || null, ...x.amt, ...x.info]);
const i3 = itcThreeWay(r, inp, raw);
const bl = (t: string) => i3.books.find(l => l.label.startsWith(t))!;
assert.deepEqual(
  nzH(bl('Less: invoices in books, not in 2B').amt),
  { CGST: -5400, SGST: -5400 },
  'a. Jan Kerala invoice claimed, not in 2B',
);
assert.deepEqual(
  nzH(bl('Add: invoices in 2B, not in books').amt),
  { CGST: 450, SGST: 450 },
  'b. Kochi Packaging KP/889 in 2B only',
);
assert.deepEqual(
  i3.invoices.map(v => [v.status, v.bNo || v.rNo]),
  [
    ['In books, not in 2B', 'KS/2601/001'],
    ['In 2B, not in books', 'KP/889'],
  ],
  'only the two planted invoices differ',
);
const mo = (m: string) => i3.months.find(x => x.m === m)!;
assert.deepEqual([mo('2025-07').diff, mo('2025-08').diff], [2000, -2000], 'c. Jul 2B invoice claimed in Aug');
assert.equal(mo('2026-03').diff, 5000, 'd. Mar 2B: 5,000 claimed in Apr-26');
assert.equal(mo('2026-01').diff, -10800, 'a. Jan: claimed beyond 2B');
assert.deepEqual(nzH(i3.claim[2].amt), { IGST: 5000, CGST: -3950, SGST: -3950 }, '2B − 3B for the year');

// every ITC-availed books line says where it stands against 2B (the same vouchers as the invoice list)
const st = (k: string) => Object.values(i3.entryStatus).filter(x => x.kind === k).length;
const availed = r.books.filter(e => e.where === 'in' && e.bucket === 'itc_availed');
assert.ok(st('matched') > 0 && st('booksOnly') > 0, 'some lines matched with 2B, the planted Jan invoice is not in 2B');
assert.equal(availed.filter(e => i3.entryStatus[e.id]).length, availed.length, 'no ITC-availed line is left without a status');
assert.ok(
  availed.some(e => e.line.party === i3.invoices[0].supplier && i3.entryStatus[e.id].kind === 'booksOnly'),
  'the Jan Kerala invoice: not in 2B',
);
console.log(
  'flow: lines carry their 2B status',
  Object.fromEntries(['matched', 'differs', 'booksOnly', 'noInvoice', 'other'].map(k => [k, st(k)])),
);

const fmt = (x: number) => x.toFixed(2).padStart(12);
if (process.env.SHOW) {
  for (const [name, st] of [
    ['BOOKS', r.flowBooks],
    ['PORTAL', r.flowPortal],
  ] as const) {
    console.log('\n' + name);
    for (const blk of ['itc', 'liab', 'cash', 'fee'] as const) {
      console.log(' ', blk, 'opening', HEAD_KEYS.map(h => fmt(st.opening[blk][h])).join(''));
      for (const [k, v] of Object.entries(st.rows))
        if (
          k.startsWith(blk + ':') ||
          (!k.includes(':') &&
            k.startsWith({ itc: 'itc', liab: '', cash: 'cash', fee: 'fee' }[blk]) &&
            (blk !== 'liab' || /^(out|paid)/.test(k)))
        )
          console.log('   ', bucketLabel(k).padEnd(40), HEAD_KEYS.map(h => fmt(v[h])).join(''));
      console.log(' ', blk, 'closing', HEAD_KEYS.map(h => fmt(st.closing[blk][h])).join(''));
    }
  }
  console.log('\nITEMS');
  for (const it of r.items)
    console.log(
      it.id,
      it.explained ? 'E' : 'U',
      it.category.padEnd(24),
      it.bucket.padEnd(14),
      HEAD_KEYS.map(h => (it.amt[h] ? `${h} ${it.amt[h]}` : ''))
        .filter(Boolean)
        .join(', '),
      '|',
      it.text,
    );
  console.log('\nCHECKS');
  for (const c of r.checks.filter(c => !c.ok)) console.log(c.area, ymLabel(c.period), c.head, c.a, c.b, c.diff);
  console.log('\nWARNS');
  r.warns.forEach(w => console.log(w.level, w.msg));
  if (process.env.DBG)
    for (const x of r.monthly.filter(x => x.bucket === process.env.DBG).sort((a, b) => a.month.localeCompare(b.month)))
      console.log(x.bucket, x.head, x.month, x.b, x.p);
}
// Matching settings: the defaults are the old behaviour; a rule turned off leaves its differences unexplained, still tied
{
  const same = run({ ...inp, opts: { tol: 1, rules: {}, entryMonths: 3, monthGap: 2 } });
  assert.deepEqual(
    same.items.map(i => [i.category, i.bucket]),
    r.items.map(i => [i.category, i.bucket]),
    'default settings = previous behaviour',
  );
  const cats = new Set(r.items.map(i => i.category));
  assert.ok(cats.has('Timing') && cats.has('Tax head'), 'demo has timing and tax head items');
  const off = run({ ...inp, opts: { rules: { timing: false, head: false } } });
  assert.ok(
    !off.items.some(i => i.category === 'Timing' || (i.category === 'Tax head' && i.months.length)),
    'rules off: no such items (the structural "compared in total" head item stays)',
  );
  assert.ok(off.items.filter(i => !i.explained).length > r.items.filter(i => !i.explained).length, 'more left unexplained');
  const ks = new Set([...Object.keys(off.flowBooks.rows), ...Object.keys(off.flowPortal.rows)]);
  for (const k of ks)
    for (const h of HEAD_KEYS) {
      const d = (off.flowBooks.rows[k]?.[h] || 0) - (off.flowPortal.rows[k]?.[h] || 0);
      const it = off.items.filter(i => i.bucket === k).reduce((s2, i) => s2 + i.amt[h], 0);
      assert.ok(Math.abs(d - it) < 0.01, `rules off, ${k} ${h}: difference ${d} vs items ${it}`);
    }
}
console.log('flow: all checks passed', r.items.length, 'items');

// workbook: written with cached values; scripts/flow_recalc.py recalculates it in LibreOffice and compares
import { flowWorkbook } from '../src/reports/flowworkbook';
import { buildLinks } from '../src/engine/ledgers/links';
const LK = buildLinks(r, inp, { itc: i3, g1: null, salesReg: null, purReg: null });
import { writeFileSync } from 'fs';
const wbBytes = await flowWorkbook(r, {
  gstin: '32AAACJ1234K1Z5',
  legalName: 'DEMO TRADERS PRIVATE LIMITED',
  fy: '2025-26',
  from: '2025-04',
  to: '2026-03',
  builtAt: '20-11-2026',
  audit: [],
  files: [{ name: 'demo_credit_ledger.csv', kind: 'Electronic Credit Ledger', note: '' }],
  year: y,
  itc: i3,
  links: LK.byId,
  tie: LK.tie,
});
if (process.env.OUT) {
  writeFileSync(process.env.OUT, wbBytes);
  console.log('workbook written to', process.env.OUT);
}

// journals the user edited, removed or added flow into the closing statement
{
  const base = yearRecon(r, inp, { has2b: true });
  const cur = base.journals.find(j => j.id === 'setoff')!;
  const sig = legSig(cur.legs);
  const edited = yearRecon(r, inp, {
    has2b: true,
    journalEdits: {
      edits: {
        setoff: {
          date: '31-03-2026',
          narration: 'my narration',
          remark: 'reclass',
          base: sig,
          legs: cur.legs.map(l => ({ ...l, account: l.account === 'Input CGST' ? 'ITC CGST (new)' : l.account })),
        },
      },
      manual: [
        {
          id: 'M1',
          date: '31-03-2026',
          title: 'Interest',
          narration: '',
          remark: 'manual',
          legs: [
            { account: 'Interest on GST', head: 'ALL', dr: 100, cr: 0, block: 'fee', existing: true },
            { account: 'Input CGST', head: 'CGST', dr: 0, cr: 100, block: 'itc', existing: true },
          ],
        },
      ],
    },
  });
  const e1 = edited.journals.find(j => j.id === 'setoff')!;
  assert.equal(e1.origin, 'edited');
  assert.equal(e1.legs[0].account, 'ITC CGST (new)', 'edited account is used');
  assert.equal(e1.stale, false);
  assert.deepEqual(
    e1.auto!.map(l => l.account),
    cur.legs.map(l => l.account),
    'the suggestion is kept for undo',
  );
  const m1 = edited.journals.find(j => j.id === 'M1')!;
  assert.equal(m1.origin, 'manual');
  const itcC = (y: typeof base) => y.closing.find(c => c.block === 'itc')!.journals.CGST;
  assert.equal(itcC(edited), itcC(base) - 100, 'the manual ITC credit moves the ITC closing');
  const gone = yearRecon(r, inp, {
    has2b: true,
    journalEdits: {
      edits: { setoff: { date: '', narration: '', legs: [], remark: 'n/a', base: sig, removed: true } },
      manual: [],
    },
  });
  assert.ok(
    !gone.journals.some(j => j.id === 'setoff') && gone.dropped[0].id === 'setoff',
    'a removed suggestion drops out and is listed',
  );
  const stale = yearRecon(r, inp, {
    has2b: true,
    journalEdits: {
      edits: { setoff: { date: '31-03-2026', narration: '', legs: cur.legs, remark: 'x', base: 'old' } },
      manual: [],
    },
  });
  assert.equal(stale.journals.find(j => j.id === 'setoff')!.stale, true, 'an edit made on an older suggestion is flagged');
}
