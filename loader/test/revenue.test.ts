// Revenue reconciliation on the synthetic demo company (test/fixtures/revenue, made by make_revenue_fixtures.py):
// sales register route and GL dump route, both statements, user reasons, B2CS months, workbook formulas and read-back.
// Run: npx tsx test/revenue.test.ts (or npm test for all)
import { readFileSync, readdirSync } from 'fs';
import assert from 'assert/strict';
import { SALES_FIELDS, detectHeader, guessMappingFull, normalise, readTable } from '../src/engine/parse/register';
import { processGstr1 } from '../src/engine/parse/gstr1';
import { parseBooks } from '../src/engine/parse/flowbooks';
import type { ThreeB } from '../src/engine/parse/gstr3b';
import { RevResult, emptyUser, runRevenue } from '../src/engine/sales/engine';
import { glDocs, guessRevenue } from '../src/engine/books/revledgers';
import {
  applyCustomerAliases,
  customerSuggestions,
  customersFromG1,
  parseCustomerList,
  resolveCustomers,
} from '../src/engine/sales/customers';
import { nameKey } from '../src/engine/purchases/suppliers';
import { classify } from '../src/engine/annual/build';
import { ITEMS_SHEET, readItemsSheet, revenueWorkbook } from '../src/reports/revworkbook';
import { Reader } from '../src/io/xlsx';
import { readRows } from '../src/io/integrity';

const dir = new URL('./fixtures/revenue/', import.meta.url);
const fx = (f: string) => new Uint8Array(readFileSync(new URL(f, dir)));
const FY = '2025-26';

// ---- inputs
const g1Files = readdirSync(dir)
  .filter(f => f.startsWith('demo_rev_gstr1_'))
  .map(f => ({ name: f, json: JSON.parse(readFileSync(new URL(f, dir), 'utf8')) }));
const g1 = processGstr1(g1Files, FY, '2026-27', []).rows;
const tbJson = JSON.parse(readFileSync(new URL('demo_rev_3b.json', dir), 'utf8'));
const threeB: ThreeB[] = Object.entries(tbJson).map(([period, rows]: [string, any]) => ({
  gstin: '32AAACJ1234K1Z5',
  legalName: 'DEMO',
  year: FY,
  month: '',
  period,
  arn: '',
  arnDate: '',
  rows: Object.entries(rows).map(([key, v]: [string, any]) => ({
    key,
    amt: [v[0], v[2], v[3], v[1], v[4]],
    info: [FY, period, '', key, 'demo'],
  })),
  pay: [],
  problems: [],
}));
const sh = (await readTable('demo_rev_sales_register.xlsx', fx('demo_rev_sales_register.xlsx')))[0];
const hdr = detectHeader(sh.rows, SALES_FIELDS);
const map = guessMappingFull(sh.rows, hdr, SALES_FIELDS);
const reg = normalise('sales', sh.rows, hdr, map, { noGstinZeroTax: 'EXEMPT' } as any, FY).rows;
assert.ok(reg.length > 40, 'register read');

const line = (r: RevResult, code: string) => r.st1.find(l => l.code === code)?.amt ?? [0, 0];
const near = (a: number[], b: number[], msg: string) =>
  assert.ok(Math.abs(a[0] - b[0]) < 0.02 && Math.abs(a[1] - b[1]) < 0.02, `${msg}: got ${a} expected ${b}`);

// ---- 1. sales register route
const r = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: emptyUser() });
near(r.books.turnover, [2118000, 2118000 * 0.18 - 0.18 * 8000], 'books turnover (exempt has no tax)');
near(line(r, 'NOT_REPORTED'), [-30000, -5400], 'P1 not reported + P6 credit note');
near(line(r, 'NEXT_FY'), [-30000, -5400], 'P2 next year');
near(line(r, 'PREV_FY'), [25000, 4500], 'P3 previous year');
near(line(r, 'VALUE'), [-1000, -180], 'P5 value');
near(line(r, 'B2C'), [-2000, -360], 'P7 B2C');
near(line(r, 'NOT_IN_BOOKS'), [15000, 2700], 'P8 not in books');
near(line(r, 'NIL'), [-3000, 0], 'P9 exempt');
near(line(r, 'unx'), [0, 0], 'nothing unexplained');
near(r.g1Turnover, [2092000, 2092000 * 0.18 - 0.18 * 5000], 'GSTR-1 turnover');
assert.equal(r.timing.count, 1, 'P4 Jul → Aug is timing, not in the statement');
assert.ok(!r.st1.some(l => l.code === 'ROUND'), 'no rounding lines');
// statement 2: Aug short / Sep excess cancel; Mar short 20,000
const t31a = r.st2.find(l => l.code === 'T3.1a')!;
near(t31a.amt, [-20000, -3600], '3B 3.1(a) short in Mar only');
near(r.st2.find(l => l.code === 'unx')!.amt, [0, 0], '3B: nothing unexplained');
assert.ok(!r.st2.some(l => l.code === 'T3.1c'), 'Table 8 agrees with 3.1(c)');
near(r.tbTotal, [2072000, 2072000 * 0.18 - 0.18 * 5000], '3B total');
const aug = r.months.find(m => m.ym === '2025-08')!;
near([aug.tb![0] - aug.g1[0], 0], [-10000, 0], 'Aug month view shows the 3B shortfall');

// ---- 2. user reasons and B2CS months
const p1 = r.items.find(i => i.bNo === 'SAL/1103')!;
const dec = r.items.find(i => i.bNo === 'CS/1225')!;
assert.equal(dec.b2cMonth, '2025-12');
const u = emptyUser();
u.reasons[p1.id] = { r: 'CANCELLED', note: 'cancelled, not reported' };
// the Dec cash sale: 2,000 of it was really reported nowhere -> moved out of B2CS
u.b2c[dec.bIds.join(',')] = '';
const r2 = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: u });
near(line(r2, 'CANCELLED'), [-40000, -7200], 'user reason moves P1');
near(line(r2, 'NOT_REPORTED'), [10000 - 20000, 1800 - 3600], 'credit note + Dec cash sale now not reported');
near(line(r2, 'B2C'), [18000, 3240], 'B2C now: Dec B2CS 18,000 has no books entry');
near(line(r2, 'unx'), [0, 0], 'still ties');
assert.equal(r2.items.find(i => i.bNo === 'SAL/1103')!.remark, 'cancelled, not reported');

// ---- 2-nil. Table 8 month: a nil / exempt books entry can be moved to another month or taken out of Table 8
{
  const ex = r.items.find(i => i.kind === 'nil' && i.hasB)!;
  assert.equal(ex.cm, ex.bYm, 'a nil entry is counted in its invoice month');
  const un = emptyUser();
  un.nilm = { [ex.bIds.join(',')]: '2025-07' };
  const rn = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: un });
  const exn = rn.items.find(i => i.id === ex.id)!;
  assert.equal(exn.cm, '2025-07');
  near(rn.months.find(m => m.ym === '2025-07')!.nilBooks, ex.b, 'moved to Jul-25');
  near(line(rn, 'NIL'), line(r, 'NIL'), 'moving month does not change the year');
  un.nilm = { [ex.bIds.join(',')]: '' };
  const rx = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: un });
  assert.equal(rx.items.find(i => i.id === ex.id)!.reason, 'NOT_REPORTED', 'removed from Table 8');
}

// ---- 2a. a books invoice paired by hand with a GSTR-1 invoice of another number
{
  const nb = r.items.find(i => i.derived === 'NOT_IN_BOOKS' && i.rIds.length && !i.bIds.length)!;
  const bo = r.items.find(i => i.bNo === 'SAL/1103')!;
  assert.ok(nb && bo.bIds.length && !bo.rIds.length, 'one GSTR-1-only and one books-only invoice');
  const um = emptyUser();
  um.manual = { M001: { b: bo.bIds, r: nb.rIds } };
  const rm = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: um });
  const paired = rm.items.find(i => i.bIds.join() === bo.bIds.join())!;
  assert.ok(paired.hasB && paired.hasG, 'now one pair');
  assert.ok(!rm.items.some(i => i.id === nb.id), 'the GSTR-1-only line is gone');
  near(line(rm, 'unx'), [0, 0], 'still ties after a manual match');
  const un = emptyUser();
  un.manual = {};
  un.apart = [...bo.bIds];
  const ru = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: un });
  near(line(ru, 'NOT_REPORTED'), line(r, 'NOT_REPORTED'), 'kept apart: same as automatic');
}

// ---- 2b. category set by hand on a books invoice (old workpapers have no `cat`: still run)
{
  const old: any = emptyUser();
  delete old.cat;
  const r0 = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: old });
  near(r0.books.turnover, r.books.turnover, 'a user state without cat gives the same result');
  const cs = r.docs.find(d => d.no === 'CS/1225')!;
  assert.equal(cs.cat, 'B2C');
  assert.ok(!cs.changed && cs.why.length > 0, 'worked-out category comes with a reason');
  const uc = emptyUser();
  uc.cat![cs.key] = { t: 'NOSUPPLY', note: 'not a sale: a loan received' };
  const rc = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: uc });
  const cs2 = rc.docs.find(d => d.no === 'CS/1225')!;
  assert.equal(cs2.cat, 'NOSUPPLY');
  assert.equal(cs2.auto, 'B2C', "the tool's own reading is kept");
  assert.ok(cs2.changed && cs2.remark.includes('loan'));
  near(
    [r.books.turnover[0] - rc.books.turnover[0], r.books.turnover[1] - rc.books.turnover[1]],
    [cs.taxable, cs.tax],
    'turnover drops by the invoice',
  );
  near(
    line(rc, 'EXCLUDED'),
    [cs.taxable, cs.tax].map(x => -x),
    'shown as not a supply',
  );
  near(line(rc, 'unx'), [0, 0], 'still ties after a category change');
  // B2B in books but really an unregistered sale: not reported goes to B2C of its month
  const p1d = r.docs.find(d => d.no === 'SAL/1103')!;
  const ub = emptyUser();
  ub.cat![p1d.key] = { t: 'B2C', note: 'walk-in customer' };
  const rb = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: ub });
  assert.equal(rb.items.find(i => i.bNo === 'SAL/1103')!.kind, 'b2c');
  near(line(rb, 'unx'), [0, 0], 'still ties after B2B to B2C');
}

// ---- 3. GL dump route
const dump = parseBooks('demo_rev_gl_dump.xlsx', (await readTable('demo_rev_gl_dump.xlsx', fx('demo_rev_gl_dump.xlsx')))[0].rows);
assert.equal(guessRevenue('Interest Received'), 'nosupply');
assert.equal(guessRevenue('Local Sales 18%'), 'taxable');
assert.equal(guessRevenue('Exempt Sales'), 'exempt');
assert.equal(guessRevenue('Output CGST 9%'), null);
assert.equal(guessRevenue('HDFC Bank'), null);
const gl = glDocs([dump], {}, FY);
assert.deepEqual(gl.ledgers.map(l => [l.name, l.guess]).sort(), [
  ['Exempt Sales', 'exempt'],
  ['Interest Received', 'nosupply'],
  ['Interstate Sales 18%', 'taxable'],
  ['Local Sales 18%', 'taxable'],
]);
const rg = runRevenue({ fy: FY, books: { rows: gl.docs.map(d => d.row), source: 'gl' }, g1, threeB, user: emptyUser() });
near(rg.books.revenue, [2120000, r.books.turnover[1]], 'GL revenue includes interest');
near(rg.books.excluded, [2000, 0], 'interest excluded as not a supply');
near(rg.books.turnover, r.books.turnover, 'same turnover as the register');
near(line(rg, 'B2C'), [-2000 - 40000 + 10000, -360 - 7200 + 1800], 'GL: entries without GSTIN not in GSTR-1 are taken as B2C');
near(line(rg, 'NEXT_FY'), [-30000, -5400], 'GL: next year by invoice no.');
near(line(rg, 'unx'), [0, 0], 'GL: ties');
// a category the user set by hand is not overridden by the "no GSTIN: taken as B2C" guess
{
  const guessed = rg.items.filter(i => i.kind === 'doc' && i.b2cDefault && i.bIds.length);
  assert.ok(guessed.length, 'GL: some entries are guessed as B2C');
  const g0 = guessed[0];
  const key = rg.docs.find(d => d.no === g0.bNo)!.key;
  const uk = emptyUser();
  uk.cat = { [key]: { t: 'B2B', note: 'registered customer, GSTIN missing in books' } };
  const rk = runRevenue({ fy: FY, books: { rows: gl.docs.map(d => d.row), source: 'gl' }, g1, threeB, user: uk });
  const same = rk.items.find(i => i.id === g0.id)!;
  assert.equal(same.b2cDefault, '', 'user chose B2B: not guessed as B2C');
  assert.equal(same.derived, 'NOT_REPORTED', 'it is a B2B invoice missing from GSTR-1');
}
// customer names: GSTR-1 has no names, the GL dump has no GSTINs; a customer is mapped when its invoice no. AND amount agree
const glRows = gl.docs.map(d => d.row);
const dirC = customersFromG1(g1, glRows);
const sug = customerSuggestions(glRows, dirC);
const ker = sug.find(x => x.name === 'Kerala Customer Pvt Ltd')!;
assert.equal(ker.exact, undefined, 'no books entry carries the GSTIN: not a "same name" mapping');
assert.equal(ker.inv?.gstin, '32AAACK1111A1Z1', 'Kerala: invoice no. + amount agree');
assert.ok(ker.inv!.hits >= 1 && ker.inv!.sample.length >= 1, 'the agreeing invoices are kept as the basis');
assert.equal(sug.find(x => x.name === 'Chennai Customer Pvt Ltd')!.inv?.gstin, '33AAACC2222B1Z2');
assert.equal(sug.find(x => x.name === 'Cash Sales')!.cands.length, 0, 'cash sales: no GSTR-1 customer');
// a spelling variant with no invoice in GSTR-1 is suggested by name, for the user to confirm
const variant = [[45900, 'SAL/9999', 'Kerala Customers P. Ltd', '', '', 'B2B', 'INV', '', '', null, 18, 1000, 90, 90, 0, 0]];
const vs = customerSuggestions(variant, dirC);
assert.equal(vs[0].cands[0]?.gstin, '32AAACK1111A1Z1', 'name variant suggested');
assert.ok(!vs[0].exact && !vs[0].strong && !vs[0].inv, 'variant needs the user');
// same invoice no. but another amount: suggested (number only), never mapped
const kerNo = [...dirC.get('32AAACK1111A1Z1')!.inv.values()][0];
const wrongAmt = [[45900, kerNo.no, 'Some Other Buyer', '', '', 'B2B', 'INV', '', '', null, 18, kerNo.tx + 500, 90, 90, 0, 0]];
const wa = customerSuggestions(wrongAmt, dirC)[0];
assert.ok(!wa.inv && wa.cands[0].noHits === 1 && wa.cands[0].invHits === 0, 'number alone does not map');
// rules and their order: user > list > same name > invoice no. + amount; '?' = ask me
const RULES = { list: true, exact: true, invAmt: true, invAuto: true, invMin: 1 };
let mp = resolveCustomers(sug, RULES, new Map(), {});
assert.equal(mp.get(ker.key)?.how, 'invamt');
assert.match(mp.get(ker.key)!.detail, /agree with GSTR-1 under this GSTIN by number and amount/);
assert.equal(resolveCustomers(sug, { ...RULES, invAuto: false }, new Map(), {}).has(ker.key), false, 'suggest only');
assert.equal(resolveCustomers(sug, { ...RULES, invMin: 99 }, new Map(), {}).has(ker.key), false, 'too few invoices');
assert.equal(resolveCustomers(sug, RULES, new Map(), { [ker.key]: '?' }).has(ker.key), false, 'user asked to choose');
mp = resolveCustomers(sug, RULES, new Map([[ker.key, '32AAACK1111A1Z1']]), {});
assert.equal(mp.get(ker.key)?.how, 'list');
assert.equal(resolveCustomers(sug, RULES, new Map(), { [ker.key]: '' }).get(ker.key)?.how, 'user');
const aliases = new Map<string, string>(
  [...resolveCustomers(sug, RULES, new Map(), {})].map(([k, m]) => [k, m.gstin] as [string, string]),
);
const rgc = runRevenue({
  fy: FY,
  books: { rows: applyCustomerAliases(glRows, aliases), source: 'gl' },
  g1,
  threeB,
  user: emptyUser(),
});
near(line(rgc, 'NOT_REPORTED'), line(r, 'NOT_REPORTED'), 'GL + customer names: same as the register');
near(line(rgc, 'B2C'), line(r, 'B2C'), 'GL + customer names: B2C as the register');
near(line(rgc, 'unx'), [0, 0], 'GL + customer names: ties');
// a customer list file (name + GSTIN, Zoho export with extra columns): recognised on drop, names give the GSTINs
const cf = await classify('demo_rev_customers.xlsx', fx('demo_rev_customers.xlsx'), async () => {
  throw new Error('no pdf');
});
assert.equal(cf[0].kind, 'Customer list');
assert.ok(cf[0].customers!.some(x => x.name === 'Kerala Customer Pvt Ltd' && x.gstin === '32AAACK1111A1Z1'));
assert.ok(!cf[0].customers!.some(x => x.name === 'Cash Sales'), 'no GSTIN, not listed');
assert.equal(parseCustomerList(sh.rows), null, 'a sales register is not a customer list');
const rgl = runRevenue({
  fy: FY,
  books: {
    rows: applyCustomerAliases(glRows, new Map(cf[0].customers!.map(x => [nameKey(x.name), x.gstin] as [string, string]))),
    source: 'gl',
  },
  g1,
  threeB,
  user: emptyUser(),
});
near(line(rgl, 'NOT_REPORTED'), line(r, 'NOT_REPORTED'), 'GL + customer list: same as the register');
near(line(rgl, 'B2C'), line(r, 'B2C'), 'GL + customer list: B2C as the register');
near(line(rgl, 'unx'), [0, 0], 'GL + customer list: ties');
// ignore the interest ledger entirely
const rg2 = runRevenue({
  fy: FY,
  books: { rows: glDocs([dump], { 'Interest Received': 'none' }, FY).docs.map(d => d.row), source: 'gl' },
  g1,
  threeB,
  user: emptyUser(),
});
near(rg2.books.revenue, [2118000, r.books.turnover[1]], 'ignored ledger is left out');

// ---- 4. workbook: formulas, lists, read back
const wbMeta = {
  gstin: '32AAACJ1234K1Z5',
  legalName: 'Demo',
  fy: FY,
  source: 'Sales register',
  files: [],
  audit: [],
  builtAt: 'test',
  g1,
  threeB,
  bookRows: reg,
  reviewer: { [p1.id]: { note: 'Agreed to credit note', by: 'AB 03-12-2026' } },
};
const bytes = await revenueWorkbook(r2, wbMeta);
const rd = await Reader.open(bytes);
for (const s of [
  'Index',
  'Instructions',
  'Summary',
  'Books_to_GSTR1',
  'GSTR1_to_3B',
  'Month_wise',
  'B2C_Month',
  'Month_3B',
  ITEMS_SHEET,
  'G1_Rows',
  '3B_Rows',
  'Lists',
])
  assert.ok(rd.has(s), s);
const back = readItemsSheet(await readRows(rd, ITEMS_SHEET, 1));
assert.equal(back.length, r2.items.length);
assert.equal(back.find(x => x.id === p1.id)!.reason, 'Cancelled invoice');
assert.equal(back.find(x => x.id === p1.id)!.revNote, 'Agreed to credit note');
assert.equal(back.find(x => x.id === p1.id)!.revBy, 'AB 03-12-2026');
assert.equal(back.find(x => x.id === dec.id)!.revNote, '');
assert.equal(back.find(x => x.id === dec.id)!.b2c, '');
assert.equal(back.find(x => x.id === r2.items.find(i => i.bNo === 'CS/0425')!.id)!.b2c, 'Apr-25');
// nil / exempt entries: the Filing month column carries their Table 8 month and is read back
{
  const ex = r.items.find(i => i.kind === 'nil' && i.hasB)!;
  const un = emptyUser();
  un.nilm = { [ex.bIds.join(',')]: '2025-07' };
  const rn = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: un });
  const rd2 = await Reader.open(await revenueWorkbook(rn, wbMeta));
  const back2 = readItemsSheet(await readRows(rd2, ITEMS_SHEET, 1));
  assert.equal(back2.find(x => x.id === ex.id)!.b2c, 'Jul-25');
  // removed from Table 8: the workbook formula must also give "not reported" (checked by the recalculation, REV_OUT2)
  if (process.env.REV_OUT2) {
    const un2 = emptyUser();
    un2.nilm = { [ex.bIds.join(',')]: '' };
    const rx2 = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: un2 });
    const { writeFileSync } = await import('fs');
    writeFileSync(process.env.REV_OUT2, await revenueWorkbook(rx2, wbMeta));
  }
}
// a workbook made before the column was renamed ("B2CS month" -> "Filing month") is still read back
{
  const old = readItemsSheet([
    ['Id', 'Your reason', 'B2CS month', 'Remark'],
    ['X1', '', 'Jun-25', 'older file'],
  ]);
  assert.equal(old[0].b2c, 'Jun-25');
  const now = readItemsSheet([
    ['Id', 'Your reason', 'Filing month', 'Remark'],
    ['X1', '', 'Jul-25', ''],
  ]);
  assert.equal(now[0].b2c, 'Jul-25');
}
// ---- export with payment of tax: register has the taxable value but no IGST, GSTR-1 EXP has it
{
  const ej = {
    gstin: '32AAACJ1234K1Z5',
    fp: '042025',
    exp: [
      {
        exp_typ: 'WPAY',
        inv: [{ inum: 'EXP/001', idt: '10-04-2025', val: 118000, itms: [{ txval: 100000, rt: 18, iamt: 18000 }] }],
      },
    ],
  };
  const eg = processGstr1([{ name: 'e', json: ej }], FY, '2026-27', []).rows;
  const eb = [['10-04-2025', 'EXP/001', 'Foreign Co', '', '', 'EXP-WP', 'INV', '', '', '', 0, 100000, 0, 0, 0, 0]];
  const er = runRevenue({ fy: FY, books: { rows: eb, source: 'register' }, g1: eg, threeB: [], user: emptyUser() });
  assert.equal(er.items.find(i => i.bNo === 'EXP/001')!.reason, 'EXP_TAX');
  near(line(er, 'EXP_TAX'), [0, 18000], 'export IGST not in the register');
  near(line(er, 'unx'), [0, 0], 'export: nothing unexplained');
}
// ---- exports in the offline tool's JSON have no exp_typ: tax charged → WPAY (4C), none → WOPAY (5A)
{
  const nj = {
    gstin: '32AAACJ1234K1Z5',
    fp: '042025',
    exp: [
      {
        inv: [
          { inum: 'X1', idt: '10-04-2025', val: 100, itms: [{ txval: 100, rt: 0 }] },
          { inum: 'X2', idt: '11-04-2025', val: 118, itms: [{ txval: 100, rt: 18, iamt: 18 }] },
        ],
      },
    ],
  };
  const keys = processGstr1([{ name: 'n', json: nj }], FY, '2026-27', []).rows.map(r => r.key);
  assert.deepEqual(keys, ['5A', '4C']);
}
// write the workbook for the LibreOffice recalculation check (test/revenue_recalc.py)
if (process.env.REV_OUT) {
  const { writeFileSync } = await import('fs');
  writeFileSync(process.env.REV_OUT, bytes);
}
console.log('revenue: register, GL dump, reasons, B2CS months and workbook OK');
