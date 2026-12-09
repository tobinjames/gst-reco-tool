// GST ledger flow: link type of every line (phase 1 of linking flow entries to Revenue reco / ITC reco).
// Derived from the bucket the engine already assigns, so existing figures do not move. Nothing is stored in workpapers.
import { INTERNAL, UNMAPPED } from './types';
import type { Result } from './engine';

export type LinkType =
  | 'sales' // output tax, credit notes: Revenue reco (sales register / GSTR-1)
  | 'rcm' // tax on reverse charge: Revenue reco RCM line, ITC reco RCM
  | 'itc' // ITC availed / reclaimed: ITC reco (purchase register / GSTR-2B)
  | 'reversal' // ITC reversed: ITC reco Reversals / Rule 42, GSTR-9 category
  | 'setoff' // ITC used to pay liability
  | 'payment' // cash used to pay tax
  | 'refund'
  | 'deposit'
  | 'fee' // interest, late fee, penalty
  | 'internal' // moves between GST accounts of one block
  | 'unclassified';

export interface LinkInfo {
  type: LinkType;
  label: string;
  /** reco the line belongs to, '' when it is a residual (payment, set-off, refund ...) */
  reco: 'Revenue reco' | 'ITC reco' | '';
  /** documents the line is compared with (the invoice link is added where one is found) */
  against: string[];
  /** true for sales / ITC lines that should be tied to an invoice or a month and head total */
  linkable: boolean;
}

const mk = (type: LinkType, label: string, reco: LinkInfo['reco'], against: string[]): LinkInfo => ({
  type,
  label,
  reco,
  against,
  linkable: reco !== '',
});

const BY_BUCKET: Record<string, LinkInfo> = {
  out_tax: mk('sales', 'Sales', 'Revenue reco', ['GSTR-1', 'Sales register']),
  out_cn: mk('sales', 'Sales (credit notes)', 'Revenue reco', ['GSTR-1', 'Sales register']),
  out_rcm: mk('rcm', 'Reverse charge', 'Revenue reco', ['GSTR-3B 3.1(d)', 'ITC reco RCM']),
  itc_availed: mk('itc', 'ITC', 'ITC reco', ['GSTR-2B', 'Purchase register']),
  itc_rcm: mk('itc', 'ITC on reverse charge', 'ITC reco', ['GSTR-2B', 'Purchase register']),
  itc_reclaimed: mk('itc', 'ITC reclaimed', 'ITC reco', ['GSTR-2B', 'Purchase register']),
  itc_reversed: mk('reversal', 'ITC reversal', 'ITC reco', ['Reversals / Rule 42', 'GSTR-9 category']),
  itc_setoff: mk('setoff', 'Set-off', '', []),
  paid_itc: mk('setoff', 'Set-off', '', []),
  paid_cash: mk('payment', 'Payment of tax', '', []),
  cash_used: mk('payment', 'Payment of tax', '', []),
  itc_refund: mk('refund', 'Refund', '', []),
  cash_refund: mk('refund', 'Refund', '', []),
  cash_deposit: mk('deposit', 'Cash deposit', '', []),
  fee_interest: mk('fee', 'Interest', '', []),
  fee_latefee: mk('fee', 'Late fee', '', []),
  fee_penalty: mk('fee', 'Penalty and others', '', []),
  [INTERNAL]: mk('internal', 'Internal transfer', '', []),
  [UNMAPPED]: mk('unclassified', 'Not classified', '', []),
};

export const linkOfBucket = (bucket: string): LinkInfo => BY_BUCKET[bucket] || BY_BUCKET[UNMAPPED];

/** link of every books and portal entry, by entry id */
export function linksOf(r: Pick<Result, 'books' | 'portal'>): Map<string, LinkInfo> {
  const m = new Map<string, LinkInfo>();
  for (const e of [...r.books, ...r.portal]) m.set(e.id, linkOfBucket(e.bucket));
  return m;
}

/** residual = lines that are neither sales nor ITC: what is left to be payment of tax, set-off or refund */
export const isResidual = (t: LinkType) => ['setoff', 'payment', 'refund', 'deposit', 'fee'].includes(t);

// ======================================================================================================
// Phases 2-3: invoice links (books line -> 2B / GSTR-1 invoice, purchase / sales register) and the tie-out
// by month and tax head against the returns (portal ledgers vs GSTR-2B and GSTR-1).
// ======================================================================================================
import { HEADS, type Head } from './types';
import { ymLabel, type Inputs, type BEntry } from './engine';
import type { Itc3 } from './itc3';
import { tableOfKey } from '../revenue/engine';

export type LinkKind = 'ok' | 'diff' | 'miss' | 'none' | 'res';
export interface EntryLink {
  info: LinkInfo;
  /** the document the line is linked to (invoice no.), '' for a month total or a residual */
  key: string;
  /** what the return says: 2B / GSTR-1 invoice, or the month and head total */
  returnCheck: string;
  /** purchase / sales register check ('' when no register is loaded) */
  registerCheck: string;
  status: string;
  kind: LinkKind;
}

export interface LinkSources {
  itc: Itc3 | null;
  /** RAW_GSTR1 rows: key, taxable, CGST, SGST, IGST, cess, return FY, period, section, doc type, no., date ... */
  g1: any[][] | null;
  /** sales register rows (Books_Sales layout: B no., L taxable, M CGST, N SGST, O IGST, P cess) */
  salesReg: any[][] | null;
  /** purchase register rows (Books_Purchase layout) */
  purReg: any[][] | null;
}

export type Section = 'ITC' | 'Sales' | 'Reversal';
export interface TieRow {
  section: Section;
  month: string;
  head: Head;
  /** positive = credit / liability amount */
  books: number;
  portal: number;
  /** GSTR-2B (ITC) or GSTR-1 (sales); null = not loaded; reversals have none */
  ret: number | null;
  /** purchase / sales register by invoice month; null = not loaded */
  reg: number | null;
  /** portal − return, books − portal, books − return */
  dPortalRet: number | null;
  dBooksPortal: number;
  dBooksRet: number | null;
}
export interface TieOut {
  rows: TieRow[];
  /** counts for the status strip */
  counts: { linked: number; differs: number; notFound: number; residual: number; none: number };
  /** rows whose portal vs return, or books vs portal, difference is above the tolerance */
  differing: number;
  notes: string[];
}

const nk = (x: unknown) =>
  String(x ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
    .replace(/^0+/, '');
const r2 = (x: number) => Math.round(x * 100) / 100;
const num = (v: any) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')) || 0);
const fmt = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const ymOfPeriod = (p: string) => (/^\d{6}$/.test(p) ? `${p.slice(2)}-${p.slice(0, 2)}` : '');
const ymOfAny = (d: any): string => {
  if (typeof d === 'number' && d > 20000) return new Date(Math.round((d - 25569) * 86400000)).toISOString().slice(0, 7);
  const s = String(d ?? '');
  let m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}`;
  m = /^(\d{4})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}` : '';
};
const hIdx: Record<Head, number> = { CGST: 2, SGST: 3, IGST: 4, CESS: 5 }; // RAW_GSTR1 amounts
const sIdx: Record<Head, number> = { CGST: 12, SGST: 13, IGST: 14, CESS: 15 }; // sales register
const pIdx: Record<Head, number> = { CGST: 13, SGST: 14, IGST: 15, CESS: 16 }; // purchase register

const SECTION_OF: Record<string, Section> = {
  itc_availed: 'ITC',
  itc_rcm: 'ITC',
  itc_reclaimed: 'ITC',
  out_tax: 'Sales',
  out_cn: 'Sales',
  itc_reversed: 'Reversal',
};

export function buildLinks(r: Pick<Result, 'books' | 'portal' | 'months'>, inp: Inputs, src: LinkSources, tol = 1) {
  const byId = new Map<string, EntryLink>();
  const base = (bucket: string): EntryLink => ({
    info: linkOfBucket(bucket),
    key: '',
    returnCheck: '',
    registerCheck: '',
    status: '',
    kind: 'none',
  });
  const inP = (m: string) => m >= inp.from && m <= inp.to;
  const notes: string[] = [];

  // ---- GSTR-1 by invoice no. and by month x head
  const g1 = src.g1 ? src.g1.filter(x => x && x[0] && String(x[6]) === inp.fy) : null;
  const g1Doc = new Map<string, { tax: number; period: string; no: string }>();
  const g1MH = new Map<string, number>();
  if (g1)
    for (const x of g1) {
      const t = tableOfKey(String(x[0]));
      const m = ymOfPeriod(String(x[7]));
      const sg = ['4I', '4L', '5H', '5K'].includes(String(x[0])) ? -1 : 1;
      if (t && t !== 'RCM' && m)
        for (const h of HEADS) g1MH.set(`${m}|${h}`, r2((g1MH.get(`${m}|${h}`) || 0) + sg * num(x[hIdx[h]])));
      const no = nk(x[10]);
      if (no && ['B2B', 'B2BA', 'B2CL', 'B2CLA', 'EXP', 'EXPA', 'CDNR', 'CDNRA', 'CDNUR', 'CDNURA'].includes(String(x[8]))) {
        const tax = HEADS.reduce((s, h) => s + Math.abs(num(x[hIdx[h]])), 0);
        const o = g1Doc.get(no);
        g1Doc.set(no, { tax: r2((o?.tax || 0) + tax), period: String(x[7]), no: String(x[10]) });
      }
    }
  const salesDoc = new Map<string, number>();
  const salesMH = new Map<string, number>();
  if (src.salesReg)
    for (const x of src.salesReg) {
      if (!x) continue;
      const k = nk(x[1]);
      const tax = HEADS.reduce((s, h) => s + num(x[sIdx[h]]), 0);
      if (k) salesDoc.set(k, r2((salesDoc.get(k) || 0) + Math.abs(tax)));
      const m = ymOfAny(x[0]);
      if (m) for (const h of HEADS) salesMH.set(`${m}|${h}`, r2((salesMH.get(`${m}|${h}`) || 0) + num(x[sIdx[h]])));
    }
  const purMH = new Map<string, number>();
  if (src.purReg)
    for (const x of src.purReg) {
      const m = x ? ymOfAny(x[0]) : '';
      if (m) for (const h of HEADS) purMH.set(`${m}|${h}`, r2((purMH.get(`${m}|${h}`) || 0) + num(x[pIdx[h]])));
    }

  // ---- books: sales vouchers (grouped) linked to GSTR-1 / sales register invoices
  const vouchers = new Map<string, BEntry[]>();
  for (const e of r.books)
    if (e.where === 'in' && (e.bucket === 'out_tax' || e.bucket === 'out_cn') && HEADS.includes(e.head as Head)) {
      const k = `${e.line.file}|${e.line.vkey}`;
      (vouchers.get(k) || vouchers.set(k, []).get(k)!).push(e);
    }
  for (const es of vouchers.values()) {
    const l0 = es[0].line;
    const ref = l0.ref || l0.vchNo;
    const tax = Math.abs(es.reduce((s, e) => s + e.effect, 0));
    for (const e of es) {
      const L = base(e.bucket);
      L.key = ref;
      const g = g1Doc.get(nk(ref));
      if (!g1) L.returnCheck = 'GSTR-1 not loaded';
      else if (!g) L.returnCheck = 'Not found as an invoice in GSTR-1 (B2C is reported in total)';
      else if (Math.abs(g.tax - tax) > tol)
        L.returnCheck = `GSTR-1 ${g.no}: tax differs (GSTR-1 ${fmt(g.tax)}, books ${fmt(r2(tax))})`;
      else L.returnCheck = `Linked to GSTR-1 ${g.no}`;
      if (src.salesReg) {
        const s = salesDoc.get(nk(ref));
        L.registerCheck =
          s === undefined
            ? 'Not in sales register'
            : Math.abs(s - tax) > tol
              ? `In sales register, tax differs (register ${fmt(s)}, books ${fmt(r2(tax))})`
              : 'In sales register';
      }
      const bad = !g1 ? 'none' : !g ? 'miss' : Math.abs(g.tax - tax) > tol ? 'diff' : 'ok';
      L.kind = bad;
      L.status = { ok: 'Linked', diff: 'Tax differs', miss: 'Not found in GSTR-1', none: 'GSTR-1 not loaded' }[bad];
      byId.set(e.id, L);
    }
  }

  // ---- books: ITC lines linked to 2B invoices (from the 3-way ITC) and the purchase register
  for (const e of r.books) {
    if (byId.has(e.id)) continue;
    const L = base(e.bucket);
    const st = src.itc?.entryStatus[e.id];
    if (L.info.type === 'itc' && st) {
      L.key = st.bNo || '';
      L.returnCheck = st.kind === 'matched' || st.kind === 'differs' ? `${st.text}` : st.text;
      L.registerCheck = st.pr?.text ?? '';
      L.kind =
        st.kind === 'matched'
          ? 'ok'
          : st.kind === 'differs'
            ? 'diff'
            : st.kind === 'noInvoice'
              ? 'miss'
              : st.kind === 'booksOnly'
                ? 'miss'
                : 'none';
      L.status =
        st.kind === 'matched'
          ? 'Linked'
          : st.kind === 'differs'
            ? 'Tax differs'
            : st.kind === 'noInvoice'
              ? 'No invoice'
              : st.kind === 'booksOnly'
                ? 'Not in 2B'
                : 'Check';
    } else if (L.info.type === 'itc') {
      L.returnCheck = src.itc ? '' : 'GSTR-2B not loaded';
      L.status = src.itc ? 'Not linked' : '2B not loaded';
    } else if (L.info.type === 'reversal') {
      L.returnCheck = 'Month total vs credit ledger (below); invoice-level in Input Reco Reversals / GSTR-9 category';
      L.status = 'Month total';
    } else if (isResidual(L.info.type) || L.info.type === 'internal') {
      L.status = L.info.label;
      L.kind = 'res';
    } else if (L.info.type === 'unclassified') {
      L.status = 'Not classified';
      L.kind = 'miss';
    } else if (L.info.type === 'rcm') {
      L.status = 'Month total';
    }
    byId.set(e.id, L);
  }

  // ---- tie-out by month and head
  const key = (s: Section, m: string, h: Head) => `${s}|${m}|${h}`;
  const acc = new Map<string, { books: number; portal: number }>();
  const bump = (s: Section, m: string, h: Head, side: 'books' | 'portal', v: number) => {
    const k = key(s, m, h);
    const o = acc.get(k) || acc.set(k, { books: 0, portal: 0 }).get(k)!;
    o[side] = r2(o[side] + v);
  };
  for (const e of r.books) {
    const s = SECTION_OF[e.bucket];
    if (s && e.where === 'in' && HEADS.includes(e.head as Head))
      bump(s, e.month, e.head as Head, 'books', s === 'Reversal' ? -e.effect : e.effect);
  }
  for (const p of r.portal) {
    const s = SECTION_OF[p.bucket];
    if (s && p.where === 'in') bump(s, p.month, p.head, 'portal', s === 'Reversal' ? -p.effect : p.effect);
  }
  const b2bMH = src.itc?.b2bMH;
  const rows: TieRow[] = [];
  for (const [k, v] of acc) {
    const [section, month, head] = k.split('|') as [Section, string, Head];
    if (!inP(month)) continue;
    const ret =
      section === 'ITC'
        ? b2bMH
          ? (b2bMH.get(`${month}|${head}`) ?? 0)
          : null
        : section === 'Sales'
          ? g1
            ? (g1MH.get(`${month}|${head}`) ?? 0)
            : null
          : null;
    const reg =
      section === 'ITC'
        ? src.purReg
          ? (purMH.get(`${month}|${head}`) ?? 0)
          : null
        : section === 'Sales'
          ? src.salesReg
            ? (salesMH.get(`${month}|${head}`) ?? 0)
            : null
          : null;
    rows.push({
      section,
      month,
      head,
      books: v.books,
      portal: v.portal,
      ret,
      reg,
      dPortalRet: ret === null ? null : r2(v.portal - ret),
      dBooksPortal: r2(v.books - v.portal),
      dBooksRet: ret === null ? null : r2(v.books - ret),
    });
  }
  // months where a return has tax but neither ledger has an entry
  const seen = new Set(rows.map(x => key(x.section, x.month, x.head)));
  const extra = (s: Section, mh: Map<string, number> | undefined) => {
    if (!mh) return;
    for (const [k, v] of mh) {
      const [month, head] = k.split('|') as [string, Head];
      if (!inP(month) || !v || seen.has(key(s, month, head))) continue;
      rows.push({
        section: s,
        month,
        head,
        books: 0,
        portal: 0,
        ret: v,
        reg: s === 'ITC' ? (src.purReg ? (purMH.get(k) ?? 0) : null) : src.salesReg ? (salesMH.get(k) ?? 0) : null,
        dPortalRet: r2(0 - v),
        dBooksPortal: 0,
        dBooksRet: r2(0 - v),
      });
    }
  };
  extra('ITC', b2bMH);
  extra('Sales', g1 ? g1MH : undefined);
  const order = { ITC: 0, Sales: 1, Reversal: 2 } as const;
  rows.sort(
    (a, b) =>
      order[a.section] - order[b.section] || a.month.localeCompare(b.month) || HEADS.indexOf(a.head) - HEADS.indexOf(b.head),
  );

  // ---- portal lines: the month x head check against the return (2B for credit, GSTR-1 for liability)
  const rowOf = new Map(rows.map(x => [key(x.section, x.month, x.head), x]));
  for (const p of r.portal) {
    const L = base(p.bucket);
    const s = SECTION_OF[p.bucket];
    const t = s && p.where === 'in' ? rowOf.get(key(s, p.month, p.head)) : undefined;
    if (t && s === 'ITC') {
      L.key = `${ymLabel(p.month)} ${p.head}`;
      L.returnCheck =
        t.ret === null
          ? 'GSTR-2B not loaded'
          : `2B ${fmt(t.ret)} vs ledger ${fmt(t.portal)}${Math.abs(t.dPortalRet!) > tol ? ` (difference ${fmt(t.dPortalRet!)})` : ''}`;
      L.kind = t.ret === null ? 'none' : Math.abs(t.dPortalRet!) > tol ? 'diff' : 'ok';
      L.status = t.ret === null ? '2B not loaded' : L.kind === 'ok' ? 'Agrees with 2B' : 'Differs from 2B';
      if (t.reg !== null) L.registerCheck = `Purchase register ${fmt(t.reg)} (by invoice month)`;
    } else if (t && s === 'Sales') {
      L.key = `${ymLabel(p.month)} ${p.head}`;
      L.returnCheck =
        t.ret === null
          ? 'GSTR-1 not loaded'
          : `GSTR-1 ${fmt(t.ret)} vs liability ${fmt(t.portal)}${Math.abs(t.dPortalRet!) > tol ? ` (difference ${fmt(t.dPortalRet!)})` : ''}`;
      L.kind = t.ret === null ? 'none' : Math.abs(t.dPortalRet!) > tol ? 'diff' : 'ok';
      L.status = t.ret === null ? 'GSTR-1 not loaded' : L.kind === 'ok' ? 'Agrees with GSTR-1' : 'Differs from GSTR-1';
      if (t.reg !== null) L.registerCheck = `Sales register ${fmt(t.reg)} (by invoice month)`;
    } else if (s === 'Reversal' && t) {
      L.key = `${ymLabel(p.month)} ${p.head}`;
      L.returnCheck = `Books ${fmt(t.books)} vs credit ledger ${fmt(t.portal)}`;
      L.kind = Math.abs(t.dBooksPortal) > tol ? 'diff' : 'ok';
      L.status = L.kind === 'ok' ? 'Agrees with books' : 'Differs from books';
    } else if (isResidual(L.info.type) || L.info.type === 'internal') {
      L.status = L.info.label;
      L.kind = 'res';
    } else if (L.info.type === 'unclassified') {
      L.status = 'Not classified';
      L.kind = 'miss';
    } else if (L.info.type === 'rcm') L.status = 'Month total';
    byId.set(p.id, L);
  }

  const counts = { linked: 0, differs: 0, notFound: 0, residual: 0, none: 0 };
  for (const L of byId.values()) {
    if (L.kind === 'ok') counts.linked++;
    else if (L.kind === 'diff') counts.differs++;
    else if (L.kind === 'miss') counts.notFound++;
    else if (L.kind === 'res') counts.residual++;
    else counts.none++;
  }
  const differing = rows.filter(
    x => (x.dPortalRet !== null && Math.abs(x.dPortalRet) > tol) || (x.section === 'Reversal' && Math.abs(x.dBooksPortal) > tol),
  ).length;
  if (!src.itc) notes.push('GSTR-2B is not loaded: ITC lines cannot be linked to invoices or checked against 2B.');
  if (!g1) notes.push('GSTR-1 is not loaded: sales lines cannot be linked to invoices or checked against GSTR-1.');
  return { byId, tie: { rows, counts, differing, notes } as TieOut };
}
