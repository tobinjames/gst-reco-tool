// The shared "Check the GL dump" step for Input Reco (purchases) and Revenue reco (sales).
// One set of choices per client (ledger roles, voucher types, single vouchers, period) is saved under `jjgl:<gstin>`; ledger classes of
// revenue stay under `jjrev:cls:<gstin>` and GST account types under `jjflow:acc:<gstin>`, as before. Both tabs read the same keys, so a change
// made on either tab changes both.
import {
  AccMap,
  GlCtl,
  GlPurchases,
  PUR_ROLE_LABEL,
  PurRole,
  effectiveAccMap,
  purchasesFromGl,
  LedgerInfo,
  voucherKey,
} from './glpurchases';
import { DOC_KINDS, kindOf } from './moves';
import { BookFile } from '../ledgers/types';
import { guessAccount, isGstName } from '../parse/flowbooks';
import { GlResult, REV_CLASS_LABEL, RevClass, glDocs, guessRevenue } from './revledgers';
import { Api, Vm, VmLedger } from '../../app/glctl-ui';
import { r2, store } from '../../lib/util';

export const glCtlKey = (g: string) => `jjgl:${g || '-'}`;
export const accKey = (g: string) => `jjflow:acc:${g || '-'}`;
export const clsKey = (g: string) => `jjrev:cls:${g || '-'}`;
export const readCtl = (g: string): GlCtl => (store.get(glCtlKey(g)) as GlCtl) || {};
/** the set-up for the sales side: on the Annual return tab the Revenue reco workpaper's voucher types are kept apart (see main.ts) */
export const readSalesCtl = (g: string): GlCtl => ({ ...readCtl(g), ...((store.get(`jjglrev:${g}`) as GlCtl) ?? {}) });
export function saveCtl(g: string, c: GlCtl) {
  for (const k of ['roles', 'types', 'vouchers'] as const) if (c[k] && !Object.keys(c[k]!).length) delete c[k];
  if (!c.from) delete c.from;
  if (!c.to) delete c.to;
  store.set(glCtlKey(g), c);
}
const readAcc = (g: string): AccMap => (store.get(accKey(g)) as AccMap) || {};
const readCls = (g: string): Record<string, RevClass> => (store.get(clsKey(g)) as Record<string, RevClass>) || {};

/** role ids of the panel: GST accounts (kept in the shared GST account mapping), purchase roles (jjgl) and revenue classes (jjrev:cls) */
const REV_ROLES = (['taxable', 'export', 'exempt', 'nongst', 'nosupply', 'none'] as RevClass[]).map(c => ({
  id: `rev_${c}`,
  label: `Sales: ${REV_CLASS_LABEL[c]}`,
}));
export const GL_ROLES = [
  { id: 'input', label: 'GST: input tax (ITC)' },
  { id: 'output', label: 'GST: output tax' },
  { id: 'rcm', label: 'GST: RCM payable' },
  { id: 'gst', label: 'GST: other account' },
  ...(Object.keys(PUR_ROLE_LABEL) as PurRole[]).map(id => ({ id, label: `Purchases: ${PUR_ROLE_LABEL[id]}` })),
  ...REV_ROLES,
];
const ACC_OF: Record<string, 'input' | 'output' | 'rcm_payable' | 'ignore'> = {
  input: 'input',
  output: 'output',
  rcm: 'rcm_payable',
  gst: 'ignore',
};

export interface GlSource {
  gstin: string;
  fy: string;
  books: BookFile[];
  master: LedgerInfo[];
}

/** the panel's ledger list: one list for the whole dump, with the role in force whichever tab you are on */
function ledgersOf(src: GlSource, mode: 'purchase' | 'sales', p: GlPurchases, s: GlResult | null): VmLedger[] {
  const cls = readCls(src.gstin);
  const acc = effectiveAccMap(
    src.books.filter(b => b.format !== 'ledger'),
    readAcc(src.gstin),
  );
  const sales = new Map((s?.all ?? []).map(l => [l.name, l]));
  return p.ledgers.map(l => {
    let role: string = l.role,
      auto: string = l.auto,
      why = l.why;
    const a = acc[l.name];
    if (a?.type === 'output') {
      role = auto = 'output';
      why = 'GST account mapped as output tax';
    }
    const c = cls[l.name];
    const g = guessRevenue(l.name, l.group);
    if (!l.overridden && !l.gstAccount && g) {
      auto = `rev_${g}`;
      if (!c) {
        role = auto;
        why = 'looks like a revenue ledger';
      }
    }
    if (c) {
      role = `rev_${c}`;
      why = 'you set this';
    }
    const overridden = l.overridden || !!c || (!!a && !!readAcc(src.gstin)[l.name]);
    if (readAcc(src.gstin)[l.name] && l.gstAccount) why = 'you set this';
    const sl = sales.get(l.name);
    return {
      name: l.name,
      group: l.group,
      vouchers: mode === 'sales' && sl ? sl.vouchers : l.vouchers,
      dr: l.dr,
      cr: l.cr,
      gst: mode === 'sales' ? (sl?.gst ?? 0) : l.gst,
      role,
      auto,
      why: overridden ? (why === l.why ? 'you set this' : why) : why,
      overridden,
    };
  });
}

export function glApi(src: GlSource, after: () => void): Api {
  const g = src.gstin;
  const c = readCtl(g);
  return {
    period: { from: c.from || '', to: c.to || '' },
    saved: {
      roles: Object.keys(c.roles || {}).length + Object.keys(readCls(g)).length,
      types: Object.keys(c.types || {}).length,
      vouchers: Object.keys(c.vouchers || {}).length,
    },
    setRole(names, role) {
      const ctl = readCtl(g);
      const acc = readAcc(g);
      const cls = readCls(g);
      for (const n of names) {
        delete ctl.roles?.[n];
        delete acc[n];
        delete cls[n];
        if (!role) continue;
        if (role in ACC_OF) acc[n] = { type: ACC_OF[role], head: guessAccount(n).head };
        else if (role.startsWith('rev_')) cls[n] = role.slice(4) as RevClass;
        else {
          (ctl.roles ||= {})[n] = role as PurRole;
          // a GST-looking name the user says is a supplier or cost is not a GST account
          if (
            effectiveAccMap(
              src.books.filter(b => b.format !== 'ledger'),
              {},
            )[n]
          )
            acc[n] = { type: 'ignore', head: '' };
        }
      }
      store.set(accKey(g), acc);
      store.set(clsKey(g), cls);
      saveCtl(g, ctl);
      after();
    },
    setType(type, use) {
      const ctl = readCtl(g);
      if (!use) delete ctl.types?.[type];
      else (ctl.types ||= {})[type] = use;
      saveCtl(g, ctl);
      after();
    },
    setVoucher(keys, d) {
      const ctl = readCtl(g);
      for (const k of keys) {
        if (!d) delete ctl.vouchers?.[k];
        else (ctl.vouchers ||= {})[k] = d as any;
      }
      saveCtl(g, ctl);
      after();
    },
    setPeriod(from, to) {
      const ok = (x: string) => !x || /^\d{2}-\d{2}-\d{4}$/.test(x);
      if (!ok(from) || !ok(to)) return void alert('Dates are written dd-mm-yyyy, for example 01-04-2025');
      const ctl = readCtl(g);
      ctl.from = from;
      ctl.to = to;
      saveCtl(g, ctl);
      after();
    },
    resetAll() {
      saveCtl(g, {});
      store.set(clsKey(g), {});
      after();
    },
  };
}

const PUR_DECISIONS = [
  { id: 'include', label: 'Make it an invoice' },
  { id: 'exclude', label: 'Exclude (both tabs)' },
  { id: 'rcm', label: 'Mark reverse charge' },
  { id: 'blocked', label: 'Mark blocked credit (no ITC)' },
];
const SALE_DECISIONS = [
  { id: 'include', label: 'Count it as a sale' },
  { id: 'exclude', label: 'Exclude (both tabs)' },
];

/** the view model of the panel, for either tab */
/** the view model of the panel, for either tab, with the type each voucher was given by the user and the GST ledger lines */
export function glVm(src: GlSource, mode: 'purchase' | 'sales', opts: { cls?: Record<string, RevClass> } = {}): Vm {
  const vm = glVmBase(src, mode, opts);
  const ctl = readCtl(src.gstin);
  for (const v of vm.vouchers) v.as = kindOf(ctl.vouchers?.[v.key]) ?? undefined;
  vm.docKinds = DOC_KINDS;
  const dumps = src.books.filter(b => b.format !== 'ledger');
  const am = effectiveAccMap(dumps, readAcc(src.gstin));
  const use: Record<string, string> = { input: 'Input tax (ITC)', output: 'Output tax', rcm_payable: 'RCM payable' };
  vm.gstLines = dumps
    .flatMap(b => b.lines)
    .filter(l => (am[l.account] && am[l.account].type !== 'ignore') || (!am[l.account] && isGstName(l.account)))
    .map(l => ({
      key: voucherKey(l),
      date: l.date,
      vchType: l.vchType,
      vchNo: l.vchNo,
      account: l.account,
      use: use[am[l.account]?.type ?? guessAccount(l.account).type] ?? 'GST ledger',
      dr: l.dr,
      cr: l.cr,
    }));
  return vm;
}

function glVmBase(src: GlSource, mode: 'purchase' | 'sales', opts: { cls?: Record<string, RevClass> } = {}): Vm {
  const ctl = readCtl(src.gstin);
  const accMap = effectiveAccMap(
    src.books.filter(b => b.format !== 'ledger'),
    readAcc(src.gstin),
  );
  const dumps = src.books.filter(b => b.format !== 'ledger');
  const p = purchasesFromGl(dumps, src.fy, src.master, accMap, ctl);
  const s = glDocs(src.books, opts.cls ?? readCls(src.gstin), src.fy, { acc: readAcc(src.gstin), master: src.master, ctl });
  const ledgers = ledgersOf(src, mode, p, s);
  if (mode === 'purchase') {
    const sumTax = (f: (v: GlPurchases['list'][0]) => boolean) => r2(p.list.filter(f).reduce((a, v) => a + v.tax, 0));
    const made = (v: GlPurchases['list'][0]) => v.outcome === 'invoice' || v.outcome === 'review' || v.outcome === 'debit';
    const invTax = r2(p.rows.reduce((a, r) => a + (r[13] || 0) + (r[14] || 0) + (r[15] || 0) + (r[16] || 0), 0));
    const left = new Map<string, number>();
    for (const v of p.list.filter(v => !made(v))) left.set(v.reason, r2((left.get(v.reason) || 0) + v.tax));
    const leftTotal = r2([...left.values()].reduce((a, x) => a + x, 0));
    const am = accMap;
    const ownFiles = src.books.filter(b => b.format === 'ledger' && b.ledger && am[b.ledger]?.type === 'input');
    const own = r2(ownFiles.flatMap(b => b.lines).reduce((a, l) => a + l.dr - l.cr, 0));
    return {
      noun: 'purchase',
      doc: 'invoice',
      roles: GL_ROLES,
      outcomes: [
        { id: 'review', label: 'Needs a look', cls: 'warn', exception: true },
        { id: 'skip', label: 'Skipped', cls: 'grey', exception: true },
        { id: 'reversal', label: 'Nil', cls: 'bad', exception: true },
        { id: 'invoice', label: 'Invoice', cls: 'ok', exception: false },
        { id: 'debit', label: 'Debit note', cls: 'ok', exception: false },
      ],
      decisions: PUR_DECISIONS,
      ledgers,
      types: p.types,
      vouchers: p.list.map(v => ({
        key: v.key,
        date: v.date,
        vchType: v.vchType,
        vchNo: v.vchNo,
        party: v.supplier,
        taxable: v.taxable,
        tax: v.tax,
        outcome: v.outcome,
        reason: v.reason,
        candidates: v.candidates,
        narration: v.narration,
      })),
      recon: [
        { label: 'Input GST on all vouchers with input GST in the dump', value: p.dumpInput },
        ...[...left.entries()].map(([k, v]) => ({ label: `Left out: ${k}`, value: v })),
        {
          label: `Input GST in the ${p.rows.length} invoices / debit notes created`,
          value: invTax,
          strong: true,
          ok: r2(p.dumpInput - leftTotal) === invTax,
        },
        {
          label: 'of which ITC reversed on debit notes (purchase returns)',
          value: sumTax(v => v.outcome === 'debit'),
          note: 'taxable value and GST are negative: books ITC is shown net of returns',
        },
        { label: 'of which blocked credit (17(5)): marked not claimable', value: sumTax(v => v.blocked && made(v)) },
        { label: 'of which reverse charge (not in 2B)', value: sumTax(v => v.rcm && made(v)) },
        { label: 'Invoices with no supplier GSTIN (matched to 2B by name)', value: String(p.noGstin) },
        ownFiles.length
          ? {
              label: 'Input GST ledger export loaded: movement in the period',
              value: own,
              strong: true,
              ok: own === p.dumpInput,
              note: 'a separate ledger export of the same books: it should equal the dump line above',
            }
          : {
              label: 'No separate input GST ledger export loaded',
              value: '–',
              note: 'load the Tally ledger view of the input GST accounts to get a second control on the dump',
            },
      ],
      note: 'Every voucher with input GST in the dump: one that debits input GST becomes an invoice, with the party on the credit side as supplier.',
    };
  }
  // sales
  const made = (v: GlResult['list'][0]) => v.outcome === 'invoice' || v.outcome === 'credit' || v.outcome === 'review';
  const left = new Map<string, number>();
  for (const v of s.list.filter(v => !made(v))) left.set(v.reason, r2((left.get(v.reason) || 0) + v.tax));
  const leftTotal = r2([...left.values()].reduce((a, x) => a + x, 0));
  const docTax = r2(
    s.docs.reduce((a, d) => a + (d.row[6] === 'CN' ? -1 : 1) * (d.row[12] + d.row[13] + d.row[14] + d.row[15]), 0),
  );
  const byClass = new Map<string, number>();
  for (const d of s.docs) byClass.set(d.cls, r2((byClass.get(d.cls) || 0) + (d.row[6] === 'CN' ? -1 : 1) * d.row[11]));
  const pTypes = new Map(s.types.map(t => [t.type, t]));
  return {
    noun: 'sales',
    doc: 'sales invoice',
    roles: GL_ROLES,
    outcomes: [
      { id: 'review', label: 'Needs a look', cls: 'warn', exception: true },
      { id: 'skip', label: 'Skipped', cls: 'grey', exception: true },
      { id: 'reversal', label: 'Nil', cls: 'bad', exception: true },
      { id: 'invoice', label: 'Invoice', cls: 'ok', exception: false },
      { id: 'credit', label: 'Credit note', cls: 'ok', exception: false },
    ],
    decisions: SALE_DECISIONS,
    ledgers,
    types: [...pTypes.values()].map(t => ({ ...t, out: ctl.types?.[t.type] === 'out' })),
    vouchers: s.list.map(v => ({
      key: v.key,
      date: v.date,
      vchType: v.vchType,
      vchNo: v.vchNo,
      party: v.party,
      taxable: v.taxable,
      tax: v.tax,
      outcome: v.outcome,
      reason: v.reason,
      candidates: v.candidates,
      narration: v.narration,
    })),
    recon: [
      { label: 'Output GST on all vouchers with output GST in the dump', value: s.dumpOutput },
      ...[...left.entries()].map(([k, v]) => ({ label: `Left out: ${k}`, value: v })),
      {
        label: `Output GST in the ${s.docs.length} sales lines created`,
        value: docTax,
        strong: true,
        ok: r2(s.dumpOutput - leftTotal) === docTax,
      },
      ...[...byClass.entries()].map(([k, v]) => ({ label: `Turnover: ${REV_CLASS_LABEL[k as RevClass] ?? k}`, value: v })),
      { label: 'Invoices counted as taxable from a ledger not classed as revenue (review)', value: String(s.unclassed) },
      { label: 'Taxable invoices whose customer has no GSTIN', value: String(s.noGstin) },
    ],
    note: 'Every voucher that touches a revenue ledger or output GST in the dump. A sale is built from the revenue ledgers (credit) with the output GST of the same voucher.',
  };
}
