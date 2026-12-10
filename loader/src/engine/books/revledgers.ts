// Revenue reconciliation, books side without a sales register: revenue ledgers picked from a day book / GL dump / detailed
// ledgers (read by flow/books.ts), classified by the user, and turned into invoice-level rows in the Books_Sales layout
// (the layout register.ts normalise() writes and recon.ts reconSales() reads).
import type { BookFile, BookLine, Head } from '../ledgers/types';
import { headOfName, isGstName } from '../parse/flowbooks';
import { AccMap, GlCtl, LedgerInfo, effectiveAccMap, ledgerMasterMap, voucherKey } from './glpurchases';
import { isOutputTax, kindOf, mirrorLines, sideOf } from './moves';
import { serial } from '../../io/xlsxbook';
import { alnumKey, fyOfDate, r2 } from '../../lib/util';

/** what a revenue ledger holds */
export type RevClass = 'taxable' | 'export' | 'exempt' | 'nongst' | 'nosupply' | 'none';
export const REV_CLASS_LABEL: Record<RevClass, string> = {
  taxable: 'Taxable sales / income',
  export: 'Exports / SEZ (zero rated)',
  exempt: 'Nil-rated / exempt',
  nongst: 'Non-GST supply',
  nosupply: 'Not a supply: show as excluded',
  none: 'Not revenue: ignore the ledger',
};
export const REV_CLASSES = Object.keys(REV_CLASS_LABEL) as RevClass[];

const SALES =
  /\b(sales?|turnover|revenue|income|receipts?|commission|brokerage|service charges?|fees? received|job ?work|rent(al)?|scrap|export)\b/i;
const NOT_REVENUE =
  /\b(purchases?|expenses?|cost|payable|receivable|debtors?|creditors?|bank|cash|capital|loan|advance|deposit|provision|reserve|suspense|depreciation|salary|wages|tds|tcs)\b/i;
const NO_SUPPLY =
  /\b(interest|dividend|forex|foreign exchange|exchange (gain|difference|fluctuation)|discount (received|earned)|rebate|profit on sale of (investment|shares|mutual)|gain on|insurance claim|bad debts? recovered|round(ing)? off|subsidy|grant)\b/i;

/** a suggested class for an account that looks like revenue, else null (not shown by default) */
export function guessRevenue(name: string, group = ''): RevClass | null {
  if (isGstName(name)) return null;
  const g = group.toLowerCase();
  const income = /income/.test(g) && !/expense/.test(g);
  if (!income && (!SALES.test(name) || NOT_REVENUE.test(name)) && !NO_SUPPLY.test(name)) return null;
  if (NO_SUPPLY.test(name)) return income || /income|gain|received|earned|interest|dividend/i.test(name) ? 'nosupply' : null;
  if (/\b(export|sez|zero[- ]?rated|overseas)\b/i.test(name)) return 'export';
  if (/\b(exempt|nil[- ]?rated|nil)\b/i.test(name)) return 'exempt';
  if (/\bnon[- ]?gst\b/i.test(name)) return 'nongst';
  return 'taxable';
}

export interface GlDoc {
  /** Books_Sales layout row + [16] ledgers, [17] class, [18] voucher type, [19] file/rows, [20] review flag */
  row: any[];
  cls: RevClass;
}
export interface GlResult {
  docs: GlDoc[];
  /** revenue lines used, for the Books_Lines sheet */
  lines: { l: BookLine; cls: RevClass; doc: string }[];
  /** totals per ledger (all revenue-looking or classified ledgers), for the ledger card and the Ledgers sheet */
  ledgers: { name: string; cls: RevClass | null; guess: RevClass | null; dr: number; cr: number; lines: number }[];
  outsideFy: number;
  /** vouchers with output tax but no revenue line (e.g. tax-only journals) */
  taxOnly: number;
  /** invoices whose revenue ledger is not classed yet (counted as taxable sales, flagged for review) */
  unclassed: number;
  /** taxable invoices whose customer has no GSTIN in the ledger master (B2C unless GSTR-1 says otherwise) */
  noGstin: number;
  /** every voucher with output GST or a revenue line, and what became of it (also the left-out ones) */
  list: GlSaleVoucher[];
  /** every ledger of the dump, with the output GST on its vouchers (for the shared "Check the GL dump" panel) */
  all: { name: string; group: string; vouchers: number; dr: number; cr: number; gst: number }[];
  /** voucher types found, with how many carry output GST */
  types: { type: string; vouchers: number; withGst: number }[];
  /** output GST of all vouchers with output GST (net credit), before anything is left out */
  dumpOutput: number;
}
export interface GlSaleVoucher {
  key: string;
  date: string;
  vchType: string;
  vchNo: string;
  party: string;
  taxable: number;
  /** output GST of the voucher (net credit) */
  tax: number;
  outcome: 'invoice' | 'credit' | 'review' | 'skip' | 'reversal';
  reason: string;
  candidates: string[];
  narration: string;
}

const DEBTOR_GROUP = /debtor|customer|receivable|sundry/i;
const NOT_CUSTOMER_GROUP = /bank|cash|duties|tax|tds|tcs|provision|loan|capital|salary|staff/i;
const NOT_VOUCHER = /\b(purchase|payment|receipt|contra|debit note)\b/i;

/** turn GL lines into invoice-level rows: one row per voucher and class; tax from the output GST lines of the voucher */
export function glDocs(
  files: BookFile[],
  classes: Record<string, RevClass>,
  fy: string,
  opts: { acc?: AccMap; master?: LedgerInfo[]; ctl?: GlCtl } = {},
): GlResult {
  const mm = ledgerMasterMap(opts.master ?? []);
  const ctl = opts.ctl ?? {};
  const tkey = (x: string) => x.slice(6) + x.slice(3, 5) + x.slice(0, 2);
  const inPeriod = (d: string) => (!ctl.from || tkey(d) >= tkey(ctl.from)) && (!ctl.to || tkey(d) <= tkey(ctl.to));
  // the GST account mapping shared with the flow and Input Reco tabs: output-tax accounts and their head
  const am = effectiveAccMap(
    files.filter(f => f.format !== 'ledger'),
    opts.acc ?? {},
  );
  const outHead = (n: string) => {
    const a = am[n];
    if (a) return a.type === 'output' ? (a.head && a.head !== 'ALL' ? a.head : headOfName(n)) : null;
    return isOutputTax(n) ? headOfName(n) : null;
  };
  const isGstAcc = (n: string) => isGstName(n) || !!am[n];
  const lines = files.flatMap(f => f.lines);
  const ledgers = new Map<string, GlResult['ledgers'][number]>();
  for (const l of lines) {
    const guess = guessRevenue(l.account, l.accGroup);
    const cls = classes[l.account] ?? guess;
    if (!cls && !guess) continue;
    let a = ledgers.get(l.account);
    if (!a) ledgers.set(l.account, (a = { name: l.account, cls: cls ?? null, guess, dr: 0, cr: 0, lines: 0 }));
    a.dr = r2(a.dr + l.dr);
    a.cr = r2(a.cr + l.cr);
    a.lines++;
  }
  const clsOf = (acc: string): RevClass | null => {
    const c = classes[acc] ?? ledgers.get(acc)?.guess ?? null;
    return c && c !== 'none' ? c : null;
  };
  const byV = new Map<string, BookLine[]>();
  for (const l of lines) {
    const k = `${l.file}|${l.vkey}`;
    if (!byV.has(k)) byV.set(k, []);
    byV.get(k)!.push(l);
  }
  // single-ledger exports: each file is one ledger, so join the lines of one voucher across files by date + voucher no.
  if (files.every(f => f.format === 'ledger') && files.length > 1) {
    byV.clear();
    for (const l of lines) {
      const k = `${l.date}|${l.vchNo || l.file + '#' + l.row}`;
      if (!byV.has(k)) byV.set(k, []);
      byV.get(k)!.push(l);
    }
  }
  const out: GlResult = {
    docs: [],
    lines: [],
    ledgers: [...ledgers.values()],
    outsideFy: 0,
    taxOnly: 0,
    unclassed: 0,
    noGstin: 0,
    list: [],
    all: [],
    types: [],
    dumpOutput: 0,
  };
  {
    // every ledger and voucher type, with the output GST on its vouchers (the whole dump, whatever is left out later)
    const al = new Map<string, GlResult['all'][number]>();
    const seen = new Map<string, Set<string>>();
    const ty = new Map<string, { type: string; vouchers: number; withGst: number }>();
    for (const [vk, vl] of byV) {
      const net = r2(vl.filter(l => outHead(l.account)).reduce((a, l) => a + l.cr - l.dr, 0));
      const t =
        ty.get(vl[0].vchType) || ty.set(vl[0].vchType, { type: vl[0].vchType, vouchers: 0, withGst: 0 }).get(vl[0].vchType)!;
      t.vouchers++;
      if (vl.some(l => outHead(l.account))) {
        t.withGst++;
        out.dumpOutput = r2(out.dumpOutput + net);
      }
      for (const l of vl) {
        let a = al.get(l.account);
        if (!a)
          al.set(
            l.account,
            (a = {
              name: l.account,
              group: mm.get(alnumKey(l.account))?.group || l.accGroup || '',
              vouchers: 0,
              dr: 0,
              cr: 0,
              gst: 0,
            }),
          );
        a.dr = r2(a.dr + l.dr);
        a.cr = r2(a.cr + l.cr);
        let sv = seen.get(l.account);
        if (!sv) seen.set(l.account, (sv = new Set()));
        if (!sv.has(vk)) {
          sv.add(vk);
          a.vouchers++;
          if (!isGstAcc(l.account)) a.gst = r2(a.gst + net);
        }
      }
    }
    out.all = [...al.values()];
    out.types = [...ty.values()];
  }
  const used = new Set<string>();
  const nk = (x: string) =>
    x
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
      .replace(/^0+/, '');
  for (const [, vl0] of byV) {
    // a voucher the user made a sale of, that the automatic rules read as a purchase: seen from this side (debit and credit swapped)
    let vl = vl0;
    const asK = kindOf(ctl.vouchers?.[voucherKey(vl0[0])]);
    if (asK && sideOf(asK) === 'sales' && !vl0.some(l => outHead(l.account))) {
      const inHead = (a: string) =>
        am[a]?.type === 'input' ? ((am[a].head && am[a].head !== 'ALL' ? am[a].head : headOfName(a)) as Head | null) : null;
      if (vl0.some(l => inHead(l.account))) {
        vl = mirrorLines(vl0, inHead, 'output', am).lines;
        out.dumpOutput = r2(out.dumpOutput + vl.filter(l => outHead(l.account)).reduce((a, l) => a + l.cr - l.dr, 0));
      }
    }
    const tax = vl.filter(l => outHead(l.account));
    let rev = vl.filter(l => clsOf(l.account));
    // the customer: a ledger of a debtor group (ledger master), else the party on the voucher, else the largest other debit
    const others = (l: BookLine) => !isGstAcc(l.account) && !clsOf(l.account);
    const debtor = vl.filter(others).find(l => {
      const g = mm.get(alnumKey(l.account))?.group ?? '';
      return g && DEBTOR_GROUP.test(g) && !NOT_CUSTOMER_GROUP.test(g.replace(/sundry debtors?/i, ''));
    });
    const f = vl[0];
    const dec = ctl.vouchers?.[voucherKey(f)];
    const tOver = ctl.types?.[f.vchType];
    const sv: GlSaleVoucher = {
      key: voucherKey(f),
      date: f.date,
      vchType: f.vchType,
      vchNo: f.vchNo,
      party: '',
      taxable: 0,
      tax: r2(tax.reduce((a, l) => a + l.cr - l.dr, 0)),
      outcome: 'skip',
      reason: '',
      candidates: [],
      narration: vl.find(l => l.narration)?.narration ?? '',
    };
    if (tax.length || rev.length) out.list.push(sv);
    const skipV = (reason: string) => {
      sv.outcome = 'skip';
      sv.reason = reason;
    };
    const kind = kindOf(dec);
    if (dec === 'exclude' || kind === 'exclude') {
      skipV('Excluded by you');
      continue;
    }
    if (kind && sideOf(kind) === 'purchase') {
      skipV('Moved to the purchase register by you');
      continue;
    }
    // the class the user chose for the whole voucher (export, exempt, non-GST); a sale or credit note is taxable
    const forcedCls: RevClass | null =
      kind === 'export' || kind === 'exempt' || kind === 'nongst' ? kind : kind ? 'taxable' : null;
    if (tOver === 'out' && !dec) {
      skipV(`Voucher type "${f.vchType}" is excluded`);
      continue;
    }
    if (!inPeriod(f.date)) {
      skipV('Outside the period you set');
      continue;
    }
    let review = '';
    if (!rev.length) {
      // output tax credited with no classed revenue ledger: a sale booked to some other ledger (journals): count it, flag it
      const net = tax.reduce((a, l) => a + l.cr - l.dr, 0);
      const sg = net >= 0 ? 1 : -1;
      const cand = vl.filter(l => others(l) && sg * (l.cr - l.dr) > 0 && l.account !== (debtor?.account ?? l.party));
      if (!tax.length || !net || (NOT_VOUCHER.test(f.vchType) && !(tOver === 'in' || dec)) || !cand.length) {
        if (tax.length) out.taxOnly++;
        if (tax.length)
          skipV(
            !net
              ? 'Output GST nets to nil'
              : !cand.length
                ? 'Output GST with no revenue ledger (tax journal)'
                : `Voucher type "${f.vchType}" is not a sale`,
          );
        if (tax.length && !net) sv.outcome = 'reversal';
        continue;
      }
      rev = cand;
      review = `Review: ${[...new Set(cand.map(l => l.account))].join(', ')} not classed as revenue; counted as taxable sales`;
      for (const l of cand)
        if (!ledgers.has(l.account)) ledgers.set(l.account, { name: l.account, cls: null, guess: null, dr: 0, cr: 0, lines: 0 });
      for (const l of cand) {
        const a = ledgers.get(l.account)!;
        a.dr = r2(a.dr + l.dr);
        a.cr = r2(a.cr + l.cr);
        a.lines++;
      }
      out.ledgers = [...ledgers.values()];
      out.unclassed++;
    }
    if (fyOfDate(f.date) !== fy) {
      out.outsideFy++;
      skipV(`Outside ${fy}`);
      continue;
    }
    const party =
      debtor?.account ||
      vl.find(l => l.party)?.party ||
      vl
        .filter(l => !clsOf(l.account) && !isGstAcc(l.account))
        .sort((a, b) => b.dr - a.dr)
        .map(l => l.account)[0] ||
      '';
    const gstin = mm.get(alnumKey(party))?.gstin ?? '';
    sv.party = party;
    // "Count it as a sale" (or a type chosen on the registers) is the user's confirmation of a voucher that needed a look
    const confirmed = dec === 'include' || (!!kind && sideOf(kind) === 'sales');
    const wasReview = !!review;
    if (confirmed) review = '';
    sv.outcome = review ? 'review' : 'invoice';
    sv.reason = review
      ? `Ledger not classed as revenue: counted as taxable (${[...new Set(rev.map(l => l.account))].join(', ')})`
      : wasReview
        ? 'Sales invoice (confirmed by you)'
        : 'Sales invoice';
    const vt = f.vchType.toLowerCase();
    const classes2: RevClass[] = [...new Set(rev.map(l => forcedCls ?? clsOf(l.account) ?? ('taxable' as RevClass)))];
    classes2.forEach((c, ci) => {
      const ls = rev.filter(l => (forcedCls ?? clsOf(l.account) ?? 'taxable') === c);
      const tx = r2(ls.reduce((s, l) => s + l.cr - l.dr, 0));
      // tax goes with the taxable (or export) part of the voucher
      const taxHere =
        ci === classes2.findIndex(x => x === 'taxable' || x === 'export') ||
        (ci === 0 && !classes2.some(x => x === 'taxable' || x === 'export'));
      const h = { CGST: 0, SGST: 0, IGST: 0, CESS: 0 } as Record<string, number>;
      if (taxHere) for (const t of tax) h[outHead(t.account)!] = r2(h[outHead(t.account)!] + t.cr - t.dr);
      const tot = tx + h.CGST + h.SGST + h.IGST + h.CESS;
      const dt =
        kind === 'credit_note'
          ? 'CN'
          : kind
            ? 'INV'
            : /credit note|sales return|rejection/.test(vt) || tot < 0
              ? 'CN'
              : /debit note/.test(vt)
                ? 'DN'
                : 'INV';
      const taxSum = h.CGST + h.SGST + h.IGST + h.CESS;
      const type =
        c === 'export'
          ? taxSum
            ? 'EXP-WP'
            : 'EXP-WOP'
          : c === 'exempt'
            ? 'EXEMPT'
            : c === 'nongst'
              ? 'NON-GST'
              : c === 'nosupply'
                ? 'NOSUPPLY'
                : 'B2B';
      let no = (f.ref || f.vchNo || `${f.date}/${f.row}`) + (classes2.length > 1 && ci ? `-${c}` : '');
      // a Payment 10 and a Journal 10 are not one invoice
      if (used.has(nk(no))) no = `${f.vchType} ${no}`;
      for (let n = 2; used.has(nk(no)); n++) no = `${no}#${n}`;
      used.add(nk(no));
      const ab = (x: number) => r2(Math.abs(x));
      const row = [
        serial(f.date) ?? f.date,
        no,
        party,
        gstin,
        '',
        type,
        dt,
        '',
        '',
        null,
        tx ? Math.round((Math.abs(taxSum) / Math.abs(tx)) * 1000) / 10 : null,
        ab(tx),
        ab(h.CGST),
        ab(h.SGST),
        ab(h.IGST),
        ab(h.CESS),
        [...new Set(ls.map(l => l.account))].join(', '),
        c,
        f.vchType,
        `${f.file} rows ${vl.map(l => l.row).join(', ')}`,
        review,
      ];
      if (c === 'taxable' && !gstin) out.noGstin++;
      sv.taxable = r2(sv.taxable + (dt === 'CN' ? -1 : 1) * ab(tx));
      if (dt === 'CN' && !review) {
        sv.outcome = 'credit';
        sv.reason = 'Credit note';
      }
      if (c !== 'taxable' && !review) sv.reason = `${sv.outcome === 'credit' ? 'Credit note' : 'Invoice'}: ${REV_CLASS_LABEL[c]}`;
      out.docs.push({ row, cls: c });
      for (const l of ls) out.lines.push({ l, cls: c, doc: no });
    });
  }
  out.ledgers.sort(
    (a, b) => +(b.cls !== null && b.cls !== 'none') - +(a.cls !== null && a.cls !== 'none') || b.cr - b.dr - (a.cr - a.dr),
  );
  return out;
}
