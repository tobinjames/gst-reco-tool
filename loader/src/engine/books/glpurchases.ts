// Purchase invoices from a GL dump, for clients with no purchase register.
// A voucher that debits an input-GST account (and is not a sales voucher) is one purchase invoice (or a debit note when the tax is credited):
// the supplier is the party ledger on the other side, the tax is the input-GST lines, the taxable value is the rest of the debit side.
// An optional ledger master (ledger, group, GSTIN) says which ledgers are suppliers and gives their GSTIN.
import { AccHead, AccType, BookFile, BookLine, Head } from '../ledgers/types';
import { accountsOf, contraOf, guessAccount, guessByUse, headOfName, isGstName } from '../parse/flowbooks';
import { alnumKey, r2, GSTIN_RE } from '../../lib/util';
import { DocKind, isOutputTax, kindOf, mirrorLines, sideOf } from './moves';

export interface LedgerInfo {
  name: string;
  gstin: string;
  group: string;
}
export interface GlPurchases {
  rows: any[][];
  /** vouchers with input GST but no supplier (bank charges without a party, adjustments): not invoices */
  nonInvoice: { date: string; voucher: string; account: string; tax: number }[];
  /** invoices whose supplier has no GSTIN in the ledger master (matched to 2B by name) */
  noGstin: number;
  vouchers: number;
  /** every voucher that has input GST, with what became of it (also the skipped ones) */
  list: GlVoucher[];
  ledgers: GlLedger[];
  types: { type: string; vouchers: number; withGst: number; out: boolean; ret: boolean }[];
  /** net input GST of all vouchers with input GST in the dump (before anything is skipped) */
  dumpInput: number;
  /** Purchase / bill vouchers that post to a GST-looking ledger (whatever its role): to warn when no invoice could be built */
  purchaseGstVouchers: number;
}

/** vouchers that never carry purchase ITC */
const NOT_PURCHASE = /\b(sales?|receipt|export|proforma|credit note|invoice - sales)\b/i;
/** ledger names that are not suppliers (tax, salary, TDS, refund accounts) when no ledger master says otherwise */
const NOT_SUPPLIER_NAME =
  /\b(salary|salaries|wages|payable|receivables?|refund|round(?:ing)?[ -]?off|tds|tcs|provision|accrued|prepaid|suspense)\b/i;
const SUPPLIER_GROUP = /creditor|supplier|vendor|payable|sundry|accounts_payable/i;
const NOT_SUPPLIER_GROUP = /bank|cash|salary|salaries|staff|employee|loan|capital|duties|tax|tds|provision/i;

export function ledgerMasterMap(list: LedgerInfo[]) {
  const m = new Map<string, LedgerInfo>();
  for (const l of list) m.set(alnumKey(l.name), l);
  return m;
}

/** the GST account mapping the GST ledger flow tab uses: the user's confirmed choices (saved per client), the rest guessed from the names */
export type AccMap = Record<string, { type: AccType; head: AccHead | '' }>;
export function effectiveAccMap(files: BookFile[], saved: AccMap = {}): AccMap {
  const out: AccMap = {};
  for (const a of accountsOf(files.filter(f => f.format !== 'ledger'))) {
    const s = saved[a.name];
    if (s) out[a.name] = s;
    else if (a.gst) {
      const { type, head } = guessByUse(a);
      out[a.name] = { type, head };
    }
  }
  return out;
}
/** the input-tax accounts of a mapping, with their tax head */
const inputHeads = (m: AccMap) =>
  new Map(
    Object.entries(m)
      .filter(([, v]) => v.type === 'input')
      .map(([k, v]) => [k, (v.head && v.head !== 'ALL' ? v.head : headOfName(k)) as Head | null] as const)
      .filter(([, h]) => !!h) as [string, Head][],
  );

/** What the user says about the dump (saved per client). Everything is optional: no choices = the automatic rules. */
export type PurRole = 'supplier' | 'expense' | 'asset' | 'blocked' | 'ignore';
export const PUR_ROLE_LABEL: Record<PurRole, string> = {
  supplier: 'Supplier (party)',
  expense: 'Expense / purchase',
  asset: 'Asset (capital goods)',
  blocked: 'Blocked credit u/s 17(5): no ITC',
  ignore: 'Ignore (not a supplier or cost)',
};
export type VDecision = 'include' | 'exclude' | 'rcm' | 'blocked' | { supplier: string } | { as: DocKind };
export interface GlCtl {
  /** ledger name → role chosen by the user */
  roles?: Record<string, PurRole>;
  /** voucher type → whether it can create an invoice (default: sales-type vouchers out, debit notes 'return', the rest in); 'return' = a purchase return: GST on any GST ledger is ITC reversed */
  types?: Record<string, 'in' | 'out' | 'return'>;
  /** voucher key (type|no|date) → decision for one voucher */
  vouchers?: Record<string, VDecision>;
  /** only vouchers dated from..to (dd-mm-yyyy) become invoices; the rest are listed as outside the period */
  from?: string;
  to?: string;
}
export const voucherKey = (l: { vchType: string; vchNo: string; date: string }) => `${l.vchType}|${l.vchNo}|${l.date}`;

export type VOutcome = 'invoice' | 'debit' | 'review' | 'skip' | 'reversal';
export interface GlVoucher {
  key: string;
  date: string;
  vchType: string;
  vchNo: string;
  supplier: string;
  taxable: number;
  /** input GST of the voucher (net, all heads) */
  tax: number;
  outcome: VOutcome;
  /** short reason, the group a summary line is made of */
  reason: string;
  /** other parties the voucher credits (for "several parties") */
  candidates: string[];
  rcm: boolean;
  blocked: boolean;
  asset: boolean;
  narration: string;
  /** the cost accounts of the voucher (the non-GST accounts on the debit side) and their amounts, for a breakup by ledger */
  costs: { account: string; amount: number }[];
}
/** every ledger of the dump with the role the tool gives it */
export interface GlLedger {
  name: string;
  group: string;
  vouchers: number;
  dr: number;
  cr: number;
  /** input GST on the vouchers the ledger appears in (non-GST ledgers) */
  gst: number;
  /** role from the automatic rules and the one in force */
  auto: GlRole;
  role: GlRole;
  why: string;
  overridden: boolean;
  gstAccount: boolean;
}
export type GlRole = PurRole | 'input' | 'rcm' | 'gst' | 'unmapped';

const SALES_TYPE_DEFAULT = (t: string) => NOT_PURCHASE.test(t);
/** voucher types that are purchase returns by default: their GST reverses ITC whichever GST ledger it is posted to */
const RETURN_TYPE_DEFAULT = (t: string) => /\b(debit note|purchase return)s?\b/i.test(t) && !NOT_PURCHASE.test(t);
export type TypeUse = 'in' | 'out' | 'return';
/** what a voucher type does: the user's choice, else the default from its name */
export const typeUse = (ctl: GlCtl, t: string): TypeUse =>
  ctl.types?.[t] || (SALES_TYPE_DEFAULT(t) ? 'out' : RETURN_TYPE_DEFAULT(t) ? 'return' : 'in');
const ASSET_GROUP = /fixed asset|capital|plant|machinery|vehicle/i;
const ASSET_NAME =
  /\b(motor (car|vehicle)|vehicles?|machinery|plant|computers?|laptops?|furniture|equipment|air condition|building)\b/i;
const EXPENSE_GROUP = /expense|purchase|direct cost|cost of/i;
const BANK_GROUP = /bank|cash/i;

export function purchasesFromGl(
  files: BookFile[],
  fy: string,
  master: LedgerInfo[] = [],
  accMap?: AccMap,
  ctl: GlCtl = {},
): GlPurchases {
  const am: AccMap = { ...(accMap ?? effectiveAccMap(files)) };
  const inputs = inputHeads(am);
  // a purchase return (Debit Note type, or a voucher the user made a debit note): GST on any input or output tax ledger reverses ITC
  let retMode = false;
  const reversalHead = (name: string): Head | null => {
    const a = am[name] ?? (isGstName(name) ? guessAccount(name) : undefined);
    if (!a || (a.type !== 'input' && a.type !== 'output')) return null;
    return (a.head && a.head !== 'ALL' ? a.head : headOfName(name)) as Head | null;
  };
  const isInput = (name: string): Head | null => inputs.get(name) ?? (retMode ? reversalHead(name) : null);
  const rcmAcc = (name: string) => am[name]?.type === 'rcm_payable';
  const mm = ledgerMasterMap(master);
  const roles = ctl.roles ?? {};
  const out: GlPurchases = {
    rows: [],
    nonInvoice: [],
    noGstin: 0,
    vouchers: 0,
    list: [],
    ledgers: [],
    types: [],
    dumpInput: 0,
    purchaseGstVouchers: 0,
  };
  const byV = new Map<string, BookLine[]>();
  for (const f of files) {
    if (f.format === 'ledger') continue; // a single-ledger export has no other side
    for (const l of f.lines) {
      const k = `${f.name}|${l.vkey}`;
      (byV.get(k) || byV.set(k, []).get(k)!).push(l);
    }
  }
  const groupOf = (acc: string, group: string) => mm.get(alnumKey(acc))?.group || group || '';
  const supplierRank = (acc: string, group: string): number => {
    const r = roles[acc];
    if (r === 'supplier') return 4;
    if (r) return 0;
    const g = groupOf(acc, group);
    if (g) {
      if (SUPPLIER_GROUP.test(g) && !NOT_SUPPLIER_GROUP.test(g.replace(/sundry creditors?/i, ''))) return 3;
      if (NOT_SUPPLIER_GROUP.test(g)) return 0;
    }
    if (isGstName(acc) || NOT_SUPPLIER_NAME.test(acc)) return 0;
    return contraOf(acc, group) === 'party' ? 2 : 0;
  };
  const roleOf = (acc: string, group: string): { role: GlRole; why: string } => {
    if (isInput(acc)) return { role: 'input', why: 'GST account mapped as input tax' };
    if (rcmAcc(acc)) return { role: 'rcm', why: 'GST account mapped as RCM payable' };
    if ((am[acc] && am[acc].type !== 'ignore') || isGstName(acc)) return { role: 'gst', why: 'GST account (not input tax)' };
    const g = groupOf(acc, group);
    if (g && BANK_GROUP.test(g)) return { role: 'ignore', why: `group ${g}` };
    if (g && ASSET_GROUP.test(g)) return { role: 'asset', why: `group ${g}` };
    if (g && SUPPLIER_GROUP.test(g) && !NOT_SUPPLIER_GROUP.test(g.replace(/sundry creditors?/i, '')))
      return { role: 'supplier', why: `group ${g}` };
    if (g && NOT_SUPPLIER_GROUP.test(g)) return { role: 'ignore', why: `group ${g}` };
    if (g && EXPENSE_GROUP.test(g)) return { role: 'expense', why: `group ${g}` };
    if (NOT_SUPPLIER_NAME.test(acc)) return { role: 'ignore', why: 'name (salary, TDS, payable…)' };
    if (ASSET_NAME.test(acc)) return { role: 'asset', why: 'name looks like an asset' };
    const c = contraOf(acc, group);
    if (c === 'bank') return { role: 'ignore', why: 'name looks like a bank / cash account' };
    if (c === 'party') return { role: 'unmapped', why: g ? `group ${g}` : 'no group: guessed to be a party or cost' };
    return { role: 'expense', why: 'name' };
  };
  const inPeriod = (d: string) => {
    const t = (x: string) => x.slice(6) + x.slice(3, 5) + x.slice(0, 2);
    return (!ctl.from || t(d) >= t(ctl.from)) && (!ctl.to || t(d) <= t(ctl.to));
  };
  const used = new Set<string>();
  const ledgers = new Map<string, GlLedger>();
  const typeStat = new Map<string, { type: string; vouchers: number; withGst: number }>();
  const ledgerVouchers = new Map<string, Set<string>>();
  for (const [vk, ls0] of byV) {
    // a voucher the user made a purchase of, that the automatic rules read as a sale: seen from this side (debit and credit swapped)
    let ls = ls0;
    const asK = kindOf(ctl.vouchers?.[voucherKey(ls0[0])]);
    if (asK && sideOf(asK) === 'purchase' && !ls0.some(l => isInput(l.account))) {
      const outHead = (a: string): Head | null =>
        am[a]
          ? am[a].type === 'output'
            ? ((am[a].head && am[a].head !== 'ALL' ? am[a].head : headOfName(a)) as Head | null)
            : null
          : isOutputTax(a)
            ? headOfName(a)
            : null;
      if (ls0.some(l => outHead(l.account))) {
        const m = mirrorLines(ls0, outHead, 'input', am);
        for (const [n, h] of m.synth) inputs.set(n, h);
        ls = m.lines;
      }
    }
    const l0 = ls[0];
    const ts =
      typeStat.get(l0.vchType) || typeStat.set(l0.vchType, { type: l0.vchType, vouchers: 0, withGst: 0 }).get(l0.vchType)!;
    ts.vouchers++;
    const key = voucherKey(l0);
    const dec = ctl.vouchers?.[key];
    const kind = kindOf(dec);
    retMode = typeUse(ctl, l0.vchType) === 'return' || kind === 'debit_note';
    const viaOutput = retMode && !ls.some(l => inputs.has(l.account));
    const gst = ls.filter(l => isInput(l.account));
    const net0 = r2(gst.reduce((a, l) => a + l.dr - l.cr, 0));
    for (const l of ls) {
      let g = ledgers.get(l.account);
      if (!g) {
        const au = roleOf(l.account, l.accGroup);
        const ov = roles[l.account];
        g = {
          name: l.account,
          group: groupOf(l.account, l.accGroup),
          vouchers: 0,
          dr: 0,
          cr: 0,
          gst: 0,
          auto: au.role,
          role: ov ?? au.role,
          why: ov ? 'you set this' : au.why,
          overridden: !!ov,
          gstAccount: !!(am[l.account] || isGstName(l.account)),
        };
        ledgers.set(l.account, g);
      }
      g.dr = r2(g.dr + l.dr);
      g.cr = r2(g.cr + l.cr);
      let vs = ledgerVouchers.get(l.account);
      if (!vs) ledgerVouchers.set(l.account, (vs = new Set()));
      if (!vs.has(vk)) {
        vs.add(vk);
        g.vouchers++;
        if (!g.gstAccount) g.gst = r2(g.gst + net0);
      }
    }
    if (/\b(purchase|bill)s?\b/i.test(l0.vchType) && ls.some(l => isGstName(l.account) || am[l.account]))
      out.purchaseGstVouchers++;
    if (!gst.length) continue;
    ts.withGst++;
    out.dumpInput = r2(out.dumpInput + net0);
    const tax: Record<Head, number> = { IGST: 0, CGST: 0, SGST: 0, CESS: 0 };
    for (const l of gst) tax[isInput(l.account) as Head] = r2(tax[isInput(l.account) as Head] + l.dr - l.cr);
    const net = r2(tax.IGST + tax.CGST + tax.SGST + tax.CESS);
    const v: GlVoucher = {
      key,
      date: l0.date,
      vchType: l0.vchType,
      vchNo: l0.vchNo,
      supplier: '',
      taxable: 0,
      tax: net,
      outcome: 'skip',
      reason: '',
      candidates: [],
      rcm: false,
      blocked: false,
      asset: false,
      narration: ls.find(l => l.narration)?.narration ?? '',
      costs: [],
    };
    out.list.push(v);
    const skip = (reason: string, outcome: VOutcome = 'skip') => {
      v.outcome = outcome;
      v.reason = reason;
    };
    if (dec === 'exclude' || kind === 'exclude') {
      skip('Excluded by you');
      continue;
    }
    if (kind && sideOf(kind) === 'sales') {
      skip('Moved to the sales register by you');
      continue;
    }
    const typeOut = typeUse(ctl, l0.vchType) === 'out';
    if (typeOut && !dec) {
      skip(`Voucher type "${l0.vchType}" is not used for purchases`);
      continue;
    }
    if (!inPeriod(l0.date)) {
      skip('Outside the period you set');
      continue;
    }
    if (net === 0) {
      skip('Nets to nil (entry and its reversal, or no tax)', 'reversal');
      continue;
    }
    out.vouchers++;
    const sign = net > 0 ? 1 : -1;
    // the type the user chose: a debit note on a positive voucher (or a purchase on a negative one) turns every amount round
    const fl = (kind === 'debit_note' && sign > 0) || (kind === 'purchase' && sign < 0) ? -1 : 1;
    // the supplier: the party ledger credited for a purchase (debited for a debit note), the largest first
    const others = ls.filter(l => !isInput(l.account));
    const cands = others
      .filter(l => (sign > 0 ? l.cr > 0 : l.dr > 0))
      .map(l => ({ l, rank: supplierRank(l.account, l.accGroup) }))
      .filter(x => x.rank > 0)
      .sort((a, b) => b.rank - a.rank || (sign > 0 ? b.l.cr - a.l.cr : b.l.dr - a.l.dr));
    const cand = cands[0];
    v.candidates = [...new Set(cands.filter(x => x.rank >= 2).map(x => x.l.account))];
    const named = l0.party && !isInput(l0.party) && !isGstName(l0.party) && !NOT_SUPPLIER_NAME.test(l0.party) ? l0.party : '';
    const picked = dec && typeof dec === 'object' && 'supplier' in dec ? dec.supplier : '';
    // "Make it an invoice" (or a purchase type chosen on the registers) is the user's confirmation: a voucher that needed a look is then a plain document
    const confirmed = dec === 'include' || (!!kind && sideOf(kind) === 'purchase');
    // a voucher the user confirmed but that names no supplier (a bank payment with several expense ledgers): the party is not
    // known, so the document is kept under the ledger it was mostly spent on, marked so it can be told apart and matched by hand
    const spent = others
      .filter(l => (sign > 0 ? l.dr > 0 : l.cr > 0) && !isGstName(l.account) && !am[l.account])
      .sort((a, b) => (sign > 0 ? b.dr - a.dr : b.cr - a.cr))[0];
    const noParty = !picked && !cand?.l.account && !named && confirmed && !!spent;
    const supplier = picked || cand?.l.account || named || (noParty ? `No supplier: ${spent!.account}` : '');
    if (!supplier) {
      const rcmJournal = others.some(l => rcmAcc(l.account)) || gst.some(l => /\b(rcm|reverse charge)\b/i.test(l.account));
      const taxOnly = others.every(l => isGstName(l.account) || !!am[l.account]);
      skip(
        rcmJournal
          ? 'RCM entry: your own liability, not an invoice'
          : taxOnly
            ? 'GST ledgers only (set-off, transfer)'
            : 'No supplier or party ledger found',
      );
      out.nonInvoice.push({
        date: l0.date,
        voucher: `${l0.vchType} ${l0.vchNo}`.trim(),
        account: [...new Set(gst.map(l => l.account))].join(', '),
        tax: net,
      });
      continue;
    }
    v.supplier = supplier;
    // taxable value: everything on the debit side (credit side for a debit note) other than the GST lines
    const side = others.reduce((a, l) => a + (sign > 0 ? l.dr : l.cr), 0);
    const taxable = r2(side) * sign * fl;
    v.taxable = taxable;
    v.tax = r2(net * fl);
    if (fl < 0) for (const h of Object.keys(tax) as Head[]) tax[h] = -tax[h];
    // reverse charge: a credit to an RCM payable account, or the user says so
    const rcm = dec === 'rcm' || kind === 'rcm' || others.some(l => rcmAcc(l.account) && l.cr > 0);
    const costLedgers = others.filter(l => (sign > 0 ? l.dr > 0 : l.cr > 0) && !isGstName(l.account) && !am[l.account]);
    const rolesOf = (acc: string) => roles[acc] ?? roleOf(acc, ls.find(x => x.account === acc)?.accGroup ?? '').role;
    const blocked = dec === 'blocked' || kind === 'blocked' || costLedgers.some(l => rolesOf(l.account) === 'blocked');
    const asset = costLedgers.some(l => rolesOf(l.account) === 'asset');
    v.costs = costLedgers.map(l => ({ account: l.account, amount: r2(sign > 0 ? l.dr : l.cr) * sign }));
    v.rcm = rcm;
    v.blocked = blocked;
    v.asset = asset;
    const info = mm.get(alnumKey(supplier));
    if (!info?.gstin) out.noGstin++;
    const nk = (x: string) =>
      x
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
        .replace(/^0+/, '');
    let ref = ls.find(l => l.ref)?.ref || l0.vchNo;
    if (used.has(nk(ref))) ref = `${l0.vchType} ${ref}`;
    for (let n = 2; used.has(nk(ref)); n++) ref = `${ref}#${n}`;
    used.add(nk(ref));
    out.rows.push([
      l0.date,
      ref,
      supplier,
      info?.gstin || '',
      rcm ? (info?.gstin ? 'RCM-REG' : 'RCM-UNREG') : 'B2B',
      asset ? 'Capital Goods' : 'Inputs',
      blocked ? 'Ineligible' : 'Availed',
      fy,
      null,
      null,
      null,
      null,
      taxable,
      tax.CGST,
      tax.SGST,
      tax.IGST,
      tax.CESS,
    ]);
    const several =
      !picked && v.candidates.length > 1 && !(cand && cand.rank >= 3 && cands.filter(x => x.rank >= 3).length === 1);
    const look = (several || (!picked && !cand)) && !confirmed;
    v.outcome = look ? 'review' : sign * fl > 0 ? 'invoice' : 'debit';
    v.reason = look
      ? several
        ? 'Several parties on the credit side: largest used'
        : 'No party ledger: the voucher party is used as supplier'
      : rcm
        ? 'Reverse charge: tax paid by you, not in 2B'
        : blocked
          ? 'Blocked credit (17(5)): not claimable'
          : sign * fl > 0
            ? 'Purchase invoice'
            : viaOutput
              ? 'Debit note (purchase return)'
              : 'Debit note';
    if (confirmed && (several || (!picked && !cand))) v.reason += ' (confirmed by you)';
  }
  out.ledgers = [...ledgers.values()].sort((a, b) => Math.abs(b.gst) - Math.abs(a.gst) || b.vouchers - a.vouchers);
  out.types = [...typeStat.values()].map(t => ({
    ...t,
    out: typeUse(ctl, t.type) === 'out',
    ret: typeUse(ctl, t.type) === 'return',
  }));
  return out;
}

/** a ledger master (Tally: Ledger, Parent / Under, GSTIN/UIN; Zoho: Contact name, GSTIN): which ledgers are parties, and their GSTIN. null = not one */
export function parseLedgerMaster(rows: any[][]): LedgerInfo[] | null {
  const k = (v: any) =>
    String(v ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9/ ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const H = (rows[i] || []).map(k);
    const nm = H.findIndex(h =>
      /^(ledger( name)?|name|account( name)?|party( name)?|contact name|display name|particulars)$/.test(h),
    );
    const gp = H.findIndex(h => /^(parent|under|group|ledger group|parent group|primary group|account type)$/.test(h));
    const gs = H.findIndex(h => /^(gstin( ?\/ ?uin)?|gst ?(no|number|in)|gstin number|gst identification number gstin)$/.test(h));
    if (nm < 0 || (gp < 0 && gs < 0)) continue;
    if (H.some(h => /^(date|.* date)$|invoice|taxable|voucher|cgst|sgst|igst|bill no|debit|credit|amount/.test(h))) return null;
    const out: LedgerInfo[] = [];
    for (const r of rows.slice(i + 1)) {
      const name = String(r?.[nm] ?? '').trim();
      if (!name) continue;
      const g =
        gs >= 0
          ? String(r?.[gs] ?? '')
              .trim()
              .toUpperCase()
          : '';
      out.push({ name, gstin: GSTIN_RE.test(g) ? g : '', group: gp >= 0 ? String(r?.[gp] ?? '').trim() : '' });
    }
    return out.length && out.some(x => x.gstin || x.group) ? out : null;
  }
  return null;
}
