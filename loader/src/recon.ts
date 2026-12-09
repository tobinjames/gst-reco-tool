import { nameKey } from './suppliers';
// Invoice-level reconciliation: purchase register vs GSTR-2B, sales register vs GSTR-1
import { fyOfDate, r2 } from './util';
import { Category, CatChoices, CatFacts, DEFAULT_KW, Keywords, categoryOf, treatByLabel } from './gstr9cat';
import { isSuperseded } from './gstr2b';

export const normNo = (s: unknown) =>
  String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
const digits = (s: unknown) =>
  String(s ?? '')
    .replace(/\D/g, '')
    .replace(/^0+/, '');
const nz = (v: unknown) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')) || 0);
const tax = (a: number[]) => r2(a[1] + a[2] + a[3] + a[4]);

/** how documents are paired. Defaults = the Loader's Standard preset */
export interface MatchOptions {
  rules: { exact: boolean; digits: boolean; tail: boolean; dateAmt: boolean; otherGstin: boolean; supplierTotal: boolean };
  /** amount tolerance in rupees */
  tol: number;
  /** extra tolerance in % of the amount, for the digits / last-digits rules */
  pct: number;
  /** GSTIN + date + amount rule: dates may differ by this many days */
  days: number;
  /** compare tax only, or taxable value and tax */
  compare: 'tax' | 'both';
}
export const DEFAULT_MATCH: MatchOptions = {
  rules: { exact: true, digits: true, tail: true, dateAmt: true, otherGstin: true, supplierTotal: true },
  tol: 1,
  pct: 1,
  days: 3,
  compare: 'both',
};
export const MATCH_PRESETS: Record<string, MatchOptions> = {
  Strict: {
    rules: { exact: true, digits: false, tail: false, dateAmt: false, otherGstin: false, supplierTotal: false },
    tol: 1,
    pct: 0,
    days: 0,
    compare: 'both',
  },
  Standard: DEFAULT_MATCH,
  Lenient: {
    rules: { exact: true, digits: true, tail: true, dateAmt: true, otherGstin: true, supplierTotal: true },
    tol: 10,
    pct: 2,
    days: 7,
    compare: 'tax',
  },
};
export function describeMatch(o: MatchOptions) {
  const names: [keyof MatchOptions['rules'], string][] = [
    ['exact', 'invoice no.'],
    ['digits', 'digits of no.'],
    ['tail', 'last digits'],
    ['dateAmt', `GSTIN+date±${o.days}d+amount`],
    ['otherGstin', 'no.+amount with other GSTIN'],
    ['supplierTotal', 'supplier totals'],
  ];
  return `Matching: manual codes, ${names
    .filter(([k]) => o.rules[k])
    .map(([, n]) => n)
    .join(
      ', ',
    )}; tolerance Rs ${o.tol}${o.pct ? ` / ${o.pct}%` : ''}; compares ${o.compare === 'tax' ? 'tax only' : 'taxable value and tax'}.`;
}
/**
 * One row of a Recon_* sheet: text, numbers, blanks and the GSTR-9 category tag in one array, read by column number here and
 * in the sheet writers and the flow tab. A precise tuple type per sheet is a later step (the redesign replaces these rows with
 * typed records); until then this stays loose on purpose.
 */
export type ReconRow = any[];
/** per-supplier counts and totals while the supplier summary is built */
interface SupAgg {
  name: string;
  nb: number;
  nr: number;
  tb: number;
  tr: number;
  ob: number;
  or: number;
  vd: number;
}
/** documents the user separated: never paired automatically (Match code X) */
export type KeepApart = Set<string>;
const dayNo = (d: string) => {
  const m = String(d).match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) / 86400000 : NaN;
};

/** Excel serial / dd-mm-yyyy / yyyy-mm-dd → dd-mm-yyyy */
export function toDate(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[3]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return s;
}

/** what a document carries besides its amounts: the columns of the books row or the 2B row it was read from (all text) */
interface DocExtra {
  // books side
  type?: string;
  status?: string;
  claimFy?: string;
  itcType?: string;
  hsn?: string;
  // 2B side
  bfy?: string;
  period?: string;
  section?: string;
  avl?: string;
  rcm?: string;
  dfy?: string;
  // sales side (GSTR-1 documents)
  rfy?: string;
  dt?: string;
  // set while matching
  why?: string;
  urd?: string;
  eligMarked?: string;
  rcmMarked?: string;
  gstinFrom?: string;
}
interface Doc {
  id: string;
  gstin: string;
  name: string;
  no: string;
  date: string;
  amt: number[];
  extra: DocExtra;
  used?: boolean;
  /** 'N' for a credit note / purchase return: never paired with an invoice of the same number */
  cls?: string;
}
export type Manual = Map<string, { b: Set<string>; r: Set<string> }>;
const merge = (l: Doc[]): Doc => ({
  ...l[0],
  id: l.map(d => d.id).join(','),
  no: l.map(d => d.no).join(' + '),
  amt: l.reduce((a, d) => a.map((v, i) => r2(v + d.amt[i])), [0, 0, 0, 0, 0]),
});
/** last run of digits (leading zeros dropped) - "INV/26-27/00451" → "451" */
const tailDigits = (s: unknown) => (String(s ?? '').match(/(\d+)\D*$/)?.[1] ?? '').replace(/^0+/, '');
/** the shorter number is the tail of the longer one, or both end in the same run of digits (3+ digits) */
const suffixMatch = (a: unknown, b: unknown) => {
  const x = normNo(a),
    y = normNo(b);
  if (!x || !y) return false;
  const [sh, lo] = x.length <= y.length ? [x, y] : [y, x];
  if (sh.length >= 4 && lo.endsWith(sh)) return true;
  const ta = tailDigits(a),
    tb = tailDigits(b);
  return ta.length >= 3 && ta === tb;
};
/** rows given the same Match code are paired first; several documents on a side are added together */
function applyManual(books: Doc[], ret: Doc[], manual: Manual, notes: string[]) {
  const pairs: { b?: Doc; r?: Doc; basis: string; code?: string }[] = [];
  for (const [code, g] of manual) {
    const bs = books.filter(d => !d.used && g.b.has(d.id)),
      rs = ret.filter(d => !d.used && g.r.has(d.id));
    if (!bs.length || !rs.length) {
      notes.push(
        `Match code ${code}: needs at least one row from each side (found ${bs.length} books, ${rs.length} return) - ignored`,
      );
      continue;
    }
    [...bs, ...rs].forEach(d => (d.used = true));
    pairs.push({ b: merge(bs), r: merge(rs), basis: `Manual (${code})`, code });
  }
  return pairs;
}
const remarkOf = (remarks: Map<string, string>, id: string) =>
  remarks.get(id) ??
  id
    .split(/[~,]/)
    .map(x => remarks.get(x))
    .find(Boolean) ??
  '';
const group = <T>(list: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(x);
  }
  return m;
};
const sumAmt = (rows: number[][]) => rows.reduce((a, b) => a.map((v, i) => r2(v + (b[i] || 0))), [0, 0, 0, 0, 0]);

/** pair docs: exact key, then digits-only number, then GSTIN+date+amount, then number+amount across GSTINs */
function pair(books: Doc[], ret: Doc[], gstinMatters: boolean, o: MatchOptions = DEFAULT_MATCH) {
  const TOL = o.tol;
  const near = (x: number, y: number, pct: boolean) => Math.abs(x - y) <= Math.max(TOL, pct ? (Math.abs(y) * o.pct) / 100 : 0);
  /** amounts agree: tax, and taxable value too when the options say so */
  const amtOk = (d: Doc, b: Doc, pct = false) =>
    near(tax(d.amt), tax(b.amt), pct) && (o.compare === 'tax' || near(d.amt[0], b.amt[0], pct));
  const pairs: { b?: Doc; r?: Doc; basis: string }[] = [];
  const idx = new Map<string, Doc[]>();
  const add = (k: string, d: Doc) => {
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k)!.push(d);
  };
  ret.forEach(d => add(`${gstinMatters ? d.gstin : ''}|${normNo(d.no)}|${d.cls ?? ''}`, d));
  const take = (k: string, ok: (d: Doc) => boolean = () => true) => {
    const l = idx.get(k);
    const d = l?.find(x => !x.used && ok(x));
    if (d) d.used = true;
    return d;
  };
  if (o.rules.exact)
    for (const b of books.filter(x => !x.used)) {
      const r = take(`${gstinMatters ? b.gstin : ''}|${normNo(b.no)}|${b.cls ?? ''}`);
      if (r) {
        b.used = true;
        pairs.push({ b, r, basis: 'Invoice no.' });
      }
    }
  // indexes over the return documents, so each rule looks up its few candidates instead of scanning every document
  // (candidates come back in the order of `ret`, so results are the same as a full scan)
  const pos = new Map<Doc, number>();
  ret.forEach((d, i) => pos.set(d, i));
  const index = (key: (d: Doc) => string[]) => {
    const m = new Map<string, Doc[]>();
    for (const d of ret)
      for (const k of new Set(key(d)))
        if (k) {
          if (!m.has(k)) m.set(k, []);
          m.get(k)!.push(d);
        }
    return m;
  };
  const last4 = (s: unknown) => {
    const x = normNo(s);
    return x.length >= 4 ? x.slice(-4) : '';
  };
  const tailKey = (s: unknown) => {
    const t = tailDigits(s);
    return t.length >= 3 ? t : '';
  };
  const byGstin = index(d => [d.gstin || '-']),
    byDigits = index(d => [digits(d.no)]),
    byTail = index(d => [`L${last4(d.no)}`, `T${tailKey(d.no)}`].filter(k => k.length > 1)),
    byNo = index(d => [normNo(d.no)]);
  /** unused return documents under the given keys of an index, in `ret` order */
  const from = (m: Map<string, Doc[]>, keys: string[]) => {
    const seen = new Set<Doc>(),
      out: Doc[] = [];
    for (const k of keys) for (const d of m.get(k) ?? []) if (!d.used && !seen.has(d)) seen.add(d) && out.push(d);
    return keys.length > 1 ? out.sort((a, b) => pos.get(a)! - pos.get(b)!) : out;
  };
  /** candidates for a books document: same GSTIN when it matters (small list), else by the rule's own key */
  const free = (b: Doc, m: Map<string, Doc[]>, keys: string[]) =>
    gstinMatters ? from(byGstin, [b.gstin || '-']) : from(m, keys);
  if (o.rules.digits)
    for (const b of books.filter(x => !x.used)) {
      const dg = digits(b.no);
      if (!dg) continue;
      const r = free(b, byDigits, [dg]).find(
        d => (!gstinMatters || d.gstin === b.gstin) && digits(d.no) === dg && amtOk(d, b, true),
      );
      if (r) {
        r.used = b.used = true;
        pairs.push({ b, r, basis: 'Digits of invoice no.' });
      }
    }
  if (o.rules.tail)
    for (const b of books.filter(x => !x.used)) {
      const r = free(
        b,
        byTail,
        [`L${last4(b.no)}`, `T${tailKey(b.no)}`].filter(k => k.length > 1),
      ).find(
        d =>
          (!gstinMatters || d.gstin === b.gstin) &&
          suffixMatch(d.no, b.no) &&
          near(tax(d.amt), tax(b.amt), true) &&
          near(d.amt[0], b.amt[0], true),
      );
      if (r) {
        r.used = b.used = true;
        pairs.push({ b, r, basis: 'Last digits of invoice no.' });
      }
    }
  if (o.rules.dateAmt)
    for (const b of books.filter(x => !x.used)) {
      if (!b.gstin) continue;
      const bd = dayNo(b.date);
      const near0 = (d: Doc) => d.date === b.date || Math.abs(dayNo(d.date) - bd) <= o.days;
      const cands = from(byGstin, [b.gstin]).filter(
        d => d.gstin === b.gstin && near0(d) && near(tax(d.amt), tax(b.amt), false) && near(d.amt[0], b.amt[0], false),
      );
      const r = cands.sort((x, y) => Math.abs(dayNo(x.date) - bd) - Math.abs(dayNo(y.date) - bd))[0];
      if (r) {
        r.used = b.used = true;
        pairs.push({
          b,
          r,
          basis: r.date === b.date ? 'GSTIN + date + amount' : `GSTIN + date (±${Math.abs(dayNo(r.date) - bd)}d) + amount`,
        });
      }
    }
  if (gstinMatters && o.rules.otherGstin)
    for (const b of books.filter(x => !x.used)) {
      const r = from(byNo, [normNo(b.no)]).find(d => normNo(d.no) === normNo(b.no) && amtOk(d, b));
      if (r) {
        r.used = b.used = true;
        pairs.push({ b, r, basis: 'Invoice no. + amount (GSTIN differs)' });
      }
    }
  for (const b of books.filter(x => !x.used)) pairs.push({ b, basis: '' });
  for (const r of ret.filter(x => !x.used)) pairs.push({ r, basis: '' });
  return pairs;
}

// ---------------------------------------------------------------- purchases vs 2B
/** Books_Purchase row of a debit note / purchase return (negative amounts) → 'N' */
const GSTIN_OK = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
/** ITC eligibility the user set by hand on a books invoice. Kept in the same set as the RCM marks (`INELIG:` / `BLOCKED:` + id),
 * shown in the ITC status column with "(you)" and read back from there. Such an invoice is never claimable in the workbook. */
export const ELIG_MARKS = {
  INELIG: 'Ineligible (you)',
  BLOCKED: 'Blocked 17(5) (you)',
} as const;
export const eligMarkOf = (status: string): 'INELIG' | 'BLOCKED' | '' =>
  status === ELIG_MARKS.INELIG ? 'INELIG' : status === ELIG_MARKS.BLOCKED ? 'BLOCKED' : '';
/** Unregistered-supplier tag (Tobin, Dec 2026), set per supplier in the Suppliers view. Kept in the same set as the RCM marks as
 *  `URD:<key>` (RCM applies: tax paid in cash under reverse charge, credit in 3B 4A(3)) or `URDN:<key>` (no RCM: no ITC), the key
 *  being the GSTIN, or `N:` + the normalised name when there is none. Written as Match code URD / URDN on every row of the supplier. */
export type UrdMark = 'URD' | 'URDN';
export const URD_CODES: UrdMark[] = ['URD', 'URDN'];
const urdName = (n: string) =>
  'N:' +
  String(n)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
/** the marks (keys) that stand for a supplier: its GSTIN and its name */
export const urdKeys = (gstin: string, name: string) =>
  [
    String(gstin ?? '')
      .trim()
      .toUpperCase(),
    String(name ?? '').trim() ? urdName(name) : '',
  ].filter(k => k && k !== 'N:');
export const urdMarkOf = (marks: Set<string>, gstin: string, name: string): UrdMark | '' => {
  const ks = urdKeys(gstin, name);
  for (const c of URD_CODES) if (ks.some(k => marks.has(`${c}:${k}`))) return c;
  return '';
};
const URD_WHY =
  'Supplier tagged as unregistered: not compared with 2B. Reverse charge applies: tax paid in cash (3B 3.1(d)), credit in 3B 4A(3) once paid; GSTR-9 Table 6C';
const URDN_WHY =
  'Supplier tagged as unregistered, no reverse charge: not compared with 2B. No ITC is allowed on this invoice (treated as ineligible)';
const RCM_UNREG_WHY =
  'Marked as RCM, supplier unregistered: not in 2B. Tax is paid in cash under reverse charge (3B 3.1(d)); ITC is claimed in 3B 4A(3) after payment';
const ELIG_NOTE = 'ITC marked by you as not claimable (ineligible or blocked u/s 17(5)): left out of the claimable ITC';
const RCM_NOTE =
  'Marked as RCM: tax is paid in cash under reverse charge (3B 3.1(d)); ITC is claimed in 3B 4A(3) after payment, not from 2B';
/** a Recon_Purchases row carrying its GSTR-9 category (written by withHelpers after the helper columns) */
const withCat = (row: ReconRow, c: Category) => Object.assign(row, { cat: c });
const noteCls = (r: ReconRow) => (nz(r[12]) + nz(r[13]) + nz(r[14]) + nz(r[15]) + nz(r[16]) < 0 ? 'N' : '');
/** facts for the default GSTR-9 category of a document (books side, or 2B side when only 2B has it) */
const factsOf = (b: Doc | undefined, r: Doc | undefined, marks: Set<string>, compared = false): CatFacts => {
  const d = (b ?? r)!;
  const em = b ? (marks.has('BLOCKED:' + b.id) ? 'BLOCKED' : marks.has('INELIG:' + b.id) ? 'INELIG' : '') : '';
  return {
    gstin: d.gstin,
    name: d.name,
    type: b?.extra.type ?? '',
    itcType: b?.extra.itcType ?? '',
    status: em ? '' : (b?.extra.status ?? ''),
    claimFy: b?.extra.claimFy ?? '',
    date: b?.date ?? '',
    hsn: b?.extra.hsn ?? '',
    section: r?.extra.section ?? '',
    avl: r?.extra.avl ?? '',
    rcmMarked: !!b?.extra.rcmMarked,
    urd: b ? urdMarkOf(marks, b.gstin, b.name) : '',
    elig: em,
    hasBooks: !!b,
    no2b: compared && !!b && !r,
  };
};
export function reconPurchases(
  bookRows: ReconRow[],
  b2bRows: ReconRow[],
  cy: string,
  ny: string,
  remarks: Map<string, string>,
  manual: Manual = new Map(),
  notes: string[] = [],
  o: MatchOptions = DEFAULT_MATCH,
  keepApart: KeepApart = new Set(),
  /** books invoices the user marked as reverse charge (RCM): ids `B|GSTIN|no`, saved as Match code "RCM" */
  rcm: Set<string> = new Set(),
  /** the user's GSTR-9 category choices (by document id) and the vendor-name keywords for the defaults */
  cat: CatChoices = new Map(),
  kw: Keywords = DEFAULT_KW,
) {
  const TOL = o.tol;
  // Books_Purchase columns: A date, B no, C supplier, D GSTIN, E type, F ITC type, G status, H claimed FY, ... M taxable, N C, O S, P I, Q cess
  const COMPARED = new Set(['B2B', 'SEZ-SERVICES', 'RCM-REG', 'IMPG', 'IMPG-SEZ']);
  const books: Doc[] = [],
    notCompared: Doc[] = [];
  const bl = bookRows.filter(r => r && [12, 13, 14, 15, 16].some(i => nz(r[i]) !== 0));
  for (const [, rows] of group(
    bl,
    r =>
      `${String(r[3] ?? '')
        .trim()
        .toUpperCase()}|${normNo(r[1])}|${String(r[4] ?? '')}|${noteCls(r)}`,
  )) {
    const f = rows[0];
    const cls = noteCls(f);
    const d: Doc = {
      cls,
      id: `B|${String(f[3] ?? '')
        .trim()
        .toUpperCase()}|${normNo(f[1])}${cls ? '|CN' : ''}`,
      gstin: String(f[3] ?? '')
        .trim()
        .toUpperCase(),
      name: String(f[2] ?? ''),
      no: String(f[1] ?? ''),
      date: toDate(f[0]),
      amt: sumAmt(rows.map(r => [nz(r[12]), nz(r[13]), nz(r[14]), nz(r[15]), nz(r[16])])),
      extra: {
        type: String(f[4] ?? ''),
        status: String(f[6] ?? ''),
        claimFy: String(f[7] ?? ''),
        itcType: String(f[5] ?? ''),
        hsn: String(f[8] ?? ''),
      },
    };
    const zeroTax = Math.abs(tax(d.amt)) < 0.01;
    if (zeroTax) d.extra.why = 'No GST charged - nothing to match in 2B';
    // credit that may not be claimed (ineligible / blocked u/s 17(5)): by the GSTR-9 category (a choice, or a vendor-name keyword)
    // or by one of the older marks; either way it is left out of the claimable ITC
    const ex = treatByLabel(categoryOf(d.id, cat, factsOf(d, undefined, rcm), cy, ny, kw).treatment)?.excl;
    for (const k of ['INELIG', 'BLOCKED'] as const)
      if (ex === k) {
        d.extra.status = ELIG_MARKS[k];
        d.extra.eligMarked = '1';
      }
    const urd = urdMarkOf(rcm, d.gstin, d.name);
    if (urd) {
      // supplier tagged as unregistered: never compared with 2B (its credit, if any, is under reverse charge)
      d.extra.urd = urd;
      // RCM applies: Table 6C (and 4G). No RCM: any credit taken is ordinary credit (3B 4A(5), Table 6B) that has to be reversed
      d.extra.type = urd === 'URD' ? 'RCM-UNREG' : 'B2B';
      d.extra.why = urd === 'URD' ? URD_WHY : URDN_WHY;
    } else if (rcm.has(d.id)) {
      // marked as reverse charge by the user: the supplier does not charge GST, so it is not an ordinary 2B invoice
      d.extra.rcmMarked = '1';
      d.extra.type = GSTIN_OK.test(d.gstin) ? 'RCM-REG' : 'RCM-UNREG';
      if (!d.gstin) d.extra.why = RCM_UNREG_WHY;
    }
    (!zeroTax &&
    !urd &&
    (COMPARED.has(d.extra.type as string) || !d.extra.type || (!d.gstin && d.extra.type === 'RCM-UNREG' && !d.extra.rcmMarked))
      ? books
      : notCompared
    ).push(d);
  }
  // RAW_2B columns: A key, B-F amounts (T,C,S,I,Cess), G source, H 2B FY, I period, J section, K GSTIN, L name, M doc type, N no, O date, P doc FY, Q avail, R rcm, S ims
  const pool = b2bRows.filter(
    r =>
      r &&
      ['B2B', 'B2BA', 'CDNR', 'CDNRA', 'ECOM', 'ECOMA', 'IMPG', 'IMPGSEZ'].includes(String(r[9])) &&
      !isSuperseded(r) &&
      (String(r[7]) === cy || (String(r[7]) === ny && String(r[15]) !== ny)),
  );
  const ret: Doc[] = [];
  // credit notes are kept apart from invoices of the same number
  const retCls = (r: ReconRow) => (String(r[12]) === 'CN' ? 'N' : '');
  for (const [, rows] of group(pool, r => `${String(r[10] ?? '').toUpperCase()}|${normNo(r[13])}|${retCls(r)}`)) {
    const amended = rows.filter(r => String(r[9]).endsWith('A'));
    const use = amended.length
      ? amended.filter(
          r =>
            String(r[8]).slice(2) + String(r[8]).slice(0, 2) ===
            amended
              .map(x => String(x[8]).slice(2) + String(x[8]).slice(0, 2))
              .sort()
              .pop(),
        )
      : rows;
    const f = use[0];
    ret.push({
      cls: retCls(f),
      id: `R|${String(f[10] ?? '').toUpperCase()}|${normNo(f[13])}${retCls(f) ? '|CN' : ''}`,
      gstin: String(f[10] ?? '').toUpperCase(),
      name: String(f[11] ?? ''),
      no: String(f[13] ?? ''),
      date: String(f[14] ?? ''),
      amt: sumAmt(use.map(r => [nz(r[1]), nz(r[2]), nz(r[3]), nz(r[4]), nz(r[5])])),
      extra: {
        bfy: String(f[7]),
        period: String(f[8]),
        section: String(f[9]),
        avl: String(f[16] ?? ''),
        rcm: String(f[17] ?? ''),
        dfy: String(f[15] ?? ''),
      },
    });
  }
  // books without supplier GSTIN: take it from 2B - by exact (normalised) supplier name, else by invoice no. + amount
  const byName = new Map<string, Set<string>>();
  for (const r of ret)
    if (r.gstin && r.name) {
      const k = nameKey(r.name);
      if (!byName.has(k)) byName.set(k, new Set());
      byName.get(k)!.add(r.gstin);
    }
  const retByNo = group(ret, r => normNo(r.no));
  let inferred = 0,
    noGstin = 0;
  for (const b of books) {
    if (b.gstin || /^IMPG/.test(b.extra.type as string)) continue;
    noGstin++;
    const k = nameKey(b.name);
    let g = k && byName.get(k)?.size === 1 ? [...byName.get(k)!][0] : '';
    let how = 'supplier name';
    // approximate names are not guessed here: the Loader suggests them and the user confirms (suppliers.ts)
    if (!g) {
      const r = (retByNo.get(normNo(b.no)) ?? []).find(r => Math.abs(tax(r.amt) - tax(b.amt)) <= TOL);
      if (r) {
        g = r.gstin;
        how = 'invoice no. + amount';
      }
    }
    if (g) {
      b.gstin = g;
      b.id = `B|${g}|${normNo(b.no)}${b.cls ? '|CN' : ''}`;
      b.extra.gstinFrom = how;
      inferred++;
    }
  }
  if (noGstin)
    notes.push(
      `${noGstin} purchase invoice(s) had no supplier GSTIN in books; ${inferred} were given the GSTIN found in 2B (by supplier name or invoice no. + amount)${noGstin - inferred ? `, ${noGstin - inferred} could not be identified` : ''}. See "Match basis" in Recon_Purchases.`,
    );
  // marked as RCM and not in 2B (2B lists reverse-charge invoices of registered suppliers, but not every one): nothing to
  // match, so they go with the other documents that are not compared
  if (rcm.size) {
    const inManual = new Set([...manual.values()].flatMap(g => [...g.b]));
    const in2b = new Set(ret.map(r => `${r.gstin}|${normNo(r.no)}`));
    for (let i = books.length - 1; i >= 0; i--) {
      const b = books[i];
      if (!b.extra.rcmMarked || inManual.has(b.id) || in2b.has(`${b.gstin}|${normNo(b.no)}`)) continue;
      b.extra.why = RCM_NOTE + ' (not found in 2B)';
      notCompared.push(...books.splice(i, 1));
    }
  }
  const isImp = (d: Doc) => /^IMPG/.test(d.extra.section || d.extra.type || '');
  // imports have no supplier GSTIN in books: match on BOE number only
  const man = applyManual(books, ret, manual, notes);
  // documents the user separated stay unmatched
  const apart = [...books, ...ret].filter(d => !d.used && keepApart.has(d.id));
  apart.forEach(d => (d.used = true));
  const pairs = [
    ...man,
    ...pair(
      books.filter(b => !isImp(b)),
      ret.filter(r => !isImp(r)),
      true,
      o,
    ),
    ...pair(books.filter(isImp), ret.filter(isImp), false, o),
    ...apart.map(d => (d.id.startsWith('B|') ? { b: d, basis: '' } : { r: d, basis: '' })),
  ];
  // supplier total: leftover unmatched documents of a supplier that add up to the same taxable value and tax on both sides
  const leftB = pairs.filter(p => p.b && !p.r),
    leftR = pairs.filter(p => p.r && !p.b);
  if (o.rules.supplierTotal) {
    const rByG = group(
      leftR.filter(p => !keepApart.has(p.r!.id)),
      p => p.r!.gstin,
    );
    const gone = new Set<(typeof pairs)[number]>(),
      totals: ((typeof pairs)[number] & { total?: boolean })[] = [];
    for (const [g, bl] of group(
      leftB.filter(p => !keepApart.has(p.b!.id)),
      p => p.b!.gstin,
    )) {
      const rl = rByG.get(g) ?? [];
      if (!g || !rl.length) continue;
      const B = merge(bl.map(p => p.b!)),
        R = merge(rl.map(p => p.r!));
      if (Math.abs(tax(B.amt) - tax(R.amt)) <= TOL && Math.abs(B.amt[0] - R.amt[0]) <= TOL) {
        for (const p of [...bl, ...rl]) gone.add(p);
        totals.push({ b: B, r: R, basis: `Supplier total (${bl.length} books / ${rl.length} 2B docs)`, total: true });
      }
    }
    if (gone.size) {
      const keep = pairs.filter(p => !gone.has(p));
      pairs.length = 0;
      pairs.push(...keep, ...totals);
    }
  }
  // hints for what is still unmatched: same supplier, invoice no. ends the same (amounts differ)
  const hint = new Map<string, string>();
  const stillR = pairs.filter(p => p.r && !p.b).map(p => p.r!);
  const stillRByG = group(stillR, r => r.gstin);
  for (const p of pairs.filter(p => p.b && !p.r)) {
    const c = (stillRByG.get(p.b!.gstin) ?? []).filter(r => suffixMatch(r.no, p.b!.no));
    if (c.length) {
      const txt = c.map(r => `${r.no} (tax ${tax(r.amt).toLocaleString('en-IN')})`).join(', ');
      hint.set(p.b!.id, `Possible match in 2B: ${txt} - give both rows the same Match code to confirm`);
      c.forEach(r =>
        hint.set(
          r.id,
          `Possible match in books: ${p.b!.no} (tax ${tax(p.b!.amt).toLocaleString('en-IN')}) - same Match code to confirm`,
        ),
      );
    }
  }
  // otherwise: point out unmatched documents of the same supplier on the other side
  const stillB = pairs.filter(p => p.b && !p.r).map(p => p.b!);
  const stillBByG = group(stillB, b => b.gstin);
  const sameSup = (list: Map<string, Doc[]>, d: Doc, side: string) => {
    const o = d.gstin ? (list.get(d.gstin) ?? []) : [];
    return o.length
      ? `Same supplier has ${o.length} unmatched ${side} doc(s): ${o
          .slice(0, 3)
          .map(x => `${x.no} (tax ${tax(x.amt).toLocaleString('en-IN')})`)
          .join(', ')}${o.length > 3 ? ', …' : ''} - match manually with a Match code if they are the same`
      : '';
  };
  for (const b of stillB)
    if (!hint.has(b.id)) {
      const t = sameSup(stillRByG, b, '2B');
      if (t) hint.set(b.id, t);
    }
  for (const r of stillR)
    if (!hint.has(r.id)) {
      const t = sameSup(stillBByG, r, 'books');
      if (t) hint.set(r.id, t);
    }
  const availed = (s: string) => /^(Availed|Reclaimed|Reversed)/.test(s);
  const out: ReconRow[] = [];
  for (const { b, r, basis, code, total } of pairs as { b?: Doc; r?: Doc; basis: string; code?: string; total?: boolean }[]) {
    let status: string,
      effect = '';
    if (b && r) {
      const dT = Math.abs(b.amt[0] - r.amt[0]),
        dX = Math.abs(tax(b.amt) - tax(r.amt));
      if (code) status = 'Matched - manual';
      else if (total) status = 'Matched - supplier total';
      else if (basis.includes('GSTIN differs')) status = 'Matched - supplier GSTIN differs';
      else if (basis !== 'Invoice no.') status = 'Matched - invoice no. differs';
      else if (r.extra.bfy === ny) status = 'Matched - in next FY 2B';
      else if (dT > TOL || dX > TOL) status = 'Matched - value difference';
      else status = 'Matched';
      if (total)
        effect = "Invoice numbers differ but the supplier's unmatched totals agree - correct the numbers in books if needed";
      else if (code && (dT > TOL || dX > TOL))
        effect = `Manual match with difference: taxable ${r2(b.amt[0] - r.amt[0])}, tax ${r2(tax(b.amt) - tax(r.amt))} - ITC limited to 2B`;
      else if (r.extra.bfy === ny) effect = 'In next-FY 2B: if availed by 30 Nov next FY → 8C and 13; included in 8A';
      else if (r.extra.dfy && r.extra.dfy !== cy) effect = 'Previous-FY invoice in this FY 2B: if availed this FY → 6A1';
      else if (dX > TOL) effect = 'Tax differs from 2B: ITC limited to 2B; check 8D';
      if (r.extra.avl === 'N') effect = (effect ? effect + '; ' : '') + '2B shows ITC not available';
      if (b.extra.rcmMarked) effect = (effect ? effect + '; ' : '') + RCM_NOTE;
      if (b.extra.eligMarked) effect = (effect ? effect + '; ' : '') + ELIG_NOTE;
    } else if (b) {
      status = 'In books, not in 2B';
      effect =
        hint.get(b.id) ??
        (availed(b.extra.status as string)
          ? 'ITC availed but invoice not in 2B - not eligible u/s 16(2)(aa): follow up with supplier or reverse'
          : 'Not availed: no GSTR-9 effect');
    } else {
      status = 'In 2B, not in books';
      effect =
        hint.get(r!.id) ??
        (r!.extra.avl === 'N'
          ? '2B: ITC not available'
          : r!.extra.bfy === ny
            ? 'Next-FY 2B: book and avail by 30 Nov next FY (8C / 13)'
            : 'In 8A but not availed → 8E (or 8F if ineligible); or book the invoice');
    }
    const B = b?.amt ?? [null, null, null, null, null],
      R = r?.amt ?? [null, null, null, null, null];
    const id = `${b?.id ?? ''}~${r?.id ?? ''}`;
    const catg = categoryOf(((b ?? r) as Doc).id, cat, factsOf(b, r, rcm, true), cy, ny, kw);
    const basisTxt = b?.extra.gstinFrom ? `${basis}${basis ? '; ' : ''}GSTIN from 2B (${b.extra.gstinFrom})` : basis;
    out.push(
      withCat(
        [
          status,
          basisTxt,
          (b ?? r)!.gstin,
          b?.name || r?.name || '',
          b?.no ?? '',
          r?.no ?? '',
          b?.date ?? '',
          r?.date ?? '',
          ...B,
          ...R,
          r2((b?.amt[0] ?? 0) - (r?.amt[0] ?? 0)),
          r2((b ? tax(b.amt) : 0) - (r ? tax(r.amt) : 0)),
          r?.extra.period ? r.extra.period.slice(0, 2) + '/' + r.extra.period.slice(2) : '',
          r?.extra.section ?? '',
          r?.extra.avl ?? '',
          b?.extra.status ?? '',
          b?.extra.claimFy ?? '',
          effect,
          code ?? (keepApart.has((b ?? r)!.id) ? 'X' : b?.extra.rcmMarked ? 'RCM' : ''),
          remarkOf(remarks, id),
          id,
        ],
        catg,
      ),
    );
  }
  for (const d of notCompared) {
    const id = `${d.id}~`;
    out.push(
      withCat(
        [
          'Not compared (RCM / ISD / imports)',
          d.extra.urd
            ? 'Unregistered supplier (tagged)'
            : d.extra.rcmMarked
              ? 'RCM (marked)'
              : d.extra.why
                ? 'No GST'
                : d.extra.type,
          d.gstin,
          d.name,
          d.no,
          '',
          d.date,
          '',
          ...d.amt,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          '',
          '',
          '',
          d.extra.status,
          d.extra.claimFy,
          d.extra.why ?? 'Not in 2B scope (RCM from unregistered, import of services, ISD)',
          d.extra.urd || (d.extra.rcmMarked ? 'RCM' : ''),
          remarkOf(remarks, id),
          id,
        ],
        categoryOf(d.id, cat, factsOf(d, undefined, rcm), cy, ny, kw),
      ),
    );
  }
  const order = [
    'In books, not in 2B',
    'In 2B, not in books',
    'Matched - value difference',
    'Matched - invoice no. differs',
    'Matched - supplier GSTIN differs',
    'Matched - supplier total',
    'Matched - in next FY 2B',
    'Matched - manual',
    'Matched',
    'Not compared (RCM / ISD / imports)',
  ];
  out.sort(
    (a, b) =>
      order.indexOf(a[0]) - order.indexOf(b[0]) ||
      String(a[2]).localeCompare(String(b[2])) ||
      String(a[4] || a[5]).localeCompare(String(b[4] || b[5])),
  );
  // supplier summary
  const sup = new Map<string, SupAgg>();
  for (const row of out) {
    if (row[0].startsWith('Not compared')) continue;
    const g = row[2] || '(no GSTIN)';
    const s = sup.get(g) || { name: row[3], nb: 0, nr: 0, tb: 0, tr: 0, ob: 0, or: 0, vd: 0 };
    if (row[4]) {
      s.nb++;
      s.tb += (row[9] || 0) + (row[10] || 0) + (row[11] || 0) + (row[12] || 0);
    }
    if (row[5]) {
      s.nr++;
      s.tr += (row[14] || 0) + (row[15] || 0) + (row[16] || 0) + (row[17] || 0);
    }
    if (row[0] === 'In books, not in 2B') s.ob++;
    if (row[0] === 'In 2B, not in books') s.or++;
    if (row[0] === 'Matched - value difference') s.vd++;
    if (!s.name) s.name = row[3];
    sup.set(g, s);
  }
  const supRows = [...sup.entries()]
    .map(([g, s]) => [
      g,
      s.name,
      s.nb,
      s.nr,
      r2(s.tb),
      r2(s.tr),
      r2(s.tb - s.tr),
      s.ob,
      s.or,
      s.vd,
      Math.abs(s.tb - s.tr) <= TOL ? 'Yes' : 'No',
      remarks.get('S|' + g) ?? '',
    ])
    .sort((a, b) => Math.abs(b[6] as number) - Math.abs(a[6] as number));
  const count = (st: string) => out.filter(r => r[0] === st).length;
  return {
    rows: out,
    supRows,
    stats: {
      matched: out.filter(r => r[0].startsWith('Matched')).length,
      booksOnly: count('In books, not in 2B'),
      twoBOnly: count('In 2B, not in books'),
      valueDiff: count('Matched - value difference'),
    },
  };
}

// ---------------------------------------------------------------- sales vs GSTR-1
export function reconSales(
  bookRows: ReconRow[],
  g1Rows: ReconRow[],
  cy: string,
  ny: string,
  remarks: Map<string, string>,
  manual: Manual = new Map(),
  notes: string[] = [],
  o: MatchOptions = DEFAULT_MATCH,
  keepApart: KeepApart = new Set(),
) {
  const TOL = o.tol;
  // Books_Sales: A date, B no, C customer, D GSTIN, E POS, F type, G doc type, H HSN, I UQC, J qty, K rate, L taxable, M C, N S, O I, P cess
  const bl = bookRows.filter(r => r && [11, 12, 13, 14, 15].some(i => nz(r[i]) !== 0));
  const cls = (dt: string | undefined) => (dt === 'CN' || dt === 'DN' ? 'N' : 'I');
  const books: Doc[] = [];
  for (const [, rows] of group(bl, r => `${cls(String(r[6] ?? ''))}|${normNo(r[1])}`)) {
    const f = rows[0];
    books.push({
      id: `B|${cls(String(f[6] ?? ''))}|${normNo(f[1])}`,
      gstin: String(f[3] ?? '')
        .trim()
        .toUpperCase(),
      name: String(f[2] ?? ''),
      no: String(f[1] ?? ''),
      date: toDate(f[0]),
      amt: sumAmt(rows.map(r => [nz(r[11]), nz(r[12]), nz(r[13]), nz(r[14]), nz(r[15])])).map(Math.abs),
      extra: { type: String(f[5] ?? ''), dt: String(f[6] ?? 'INV') },
    });
  }
  // RAW_GSTR1: A key, B-F amounts, G return FY, H period, I section, J doc type, K no, L date, M doc FY, N party, O pos, P rate, Q rcm, R file
  const DOCSEC = ['B2B', 'B2BA', 'B2CL', 'B2CLA', 'EXP', 'EXPA', 'CDNR', 'CDNRA', 'CDNUR', 'CDNURA'];
  const pool = g1Rows.filter(
    r =>
      r && DOCSEC.includes(String(r[8])) && (String(r[6]) === cy || (String(r[6]) === ny && ['10', '11'].includes(String(r[0])))),
  );
  const ret: Doc[] = [];
  for (const [, rows] of group(pool, r => `${cls(String(r[9]))}|${normNo(r[10])}`)) {
    const orig = rows.filter(r => !String(r[8]).endsWith('A'));
    const amd = rows.filter(r => String(r[8]).endsWith('A'));
    let a = sumAmt(orig.map(r => [1, 2, 3, 4, 5].map(i => Math.abs(nz(r[i])))));
    for (const r of amd) {
      const sg = ['4L', '5K', '11'].includes(String(r[0])) ? -1 : 1;
      a = a.map((v, i) => r2(v + sg * Math.abs(nz(r[i + 1]))));
    }
    const f = orig[0] ?? rows[0];
    const latest =
      rows
        .map(r => String(r[7]))
        .sort((x, y) => (x.slice(2) + x.slice(0, 2)).localeCompare(y.slice(2) + y.slice(0, 2)))
        .pop() || '';
    ret.push({
      id: `R|${cls(String(f[9]))}|${normNo(f[10])}`,
      gstin: String(f[13] ?? '').toUpperCase(),
      name: '',
      no: String(f[10] ?? ''),
      date: String(f[11] ?? ''),
      amt: a,
      extra: { section: String(f[8]), period: latest, rfy: String(f[6]), dt: String(f[9]) },
    });
  }
  // documents compared: everything except B2C small / exempt / advances in books; B2C books docs join only if GSTR-1 has them as B2CL
  const SKIP = new Set(['B2C', 'EXEMPT', 'NIL', 'NON-GST', 'ADVANCE']);
  const bMain = books.filter(b => !SKIP.has(b.extra.type as string));
  // B2C and nil / exempt / non-GST books documents are not compared by default, but one that GSTR-1 reports under the same
  // number (a large B2C, an export or SEZ supply the register read as exempt or B2C) still joins it
  const bB2c = books.filter(b => ['B2C', 'EXEMPT', 'NIL', 'NON-GST'].includes(b.extra.type as string));
  const man = applyManual(books, ret, manual, notes);
  const apart = [...books, ...ret].filter(d => !d.used && keepApart.has(d.id));
  apart.forEach(d => (d.used = true));
  const pairs = pair(bMain, ret, false, o);
  const apartRows = apart.map(d => (d.id.startsWith('B|') ? { b: d, basis: '' } : { r: d, basis: '' }));
  // B2C books documents reported as B2C large / CDNUR
  const b2cMatches: typeof pairs = [];
  const retLeft = new Map(
    ret.filter(r => !r.used).map(r => [`${r.extra.dt === 'CN' || r.extra.dt === 'DN' ? 'N' : 'I'}|${normNo(r.no)}`, r]),
  );
  for (const b of bB2c) {
    const r = retLeft.get(`${cls(b.extra.dt)}|${normNo(b.no)}`);
    if (r && !r.used && !b.used) {
      r.used = b.used = true;
      b2cMatches.push({ b, r, basis: b.extra.type === 'B2C' ? 'Invoice no. (B2C large)' : 'Invoice no. (type differs)' });
    }
  }
  const all: { b?: Doc; r?: Doc; basis: string; code?: string }[] = [
    ...man,
    ...pairs.filter(p => !(p.r && !p.b && p.r.used)),
    ...apartRows,
    ...b2cMatches,
  ];
  const out: ReconRow[] = [];
  for (const { b, r, basis, code } of all) {
    let status: string,
      effect = '';
    if (b && r) {
      const dT = Math.abs(b.amt[0] - r.amt[0]),
        dX = Math.abs(tax(b.amt) - tax(r.amt));
      if (code) {
        status = 'Matched - manual';
        if (dT > TOL || dX > TOL)
          effect = `Manual match with difference: taxable ${r2(b.amt[0] - r.amt[0])}, tax ${r2(tax(b.amt) - tax(r.amt))}`;
      } else if (r.extra.rfy === ny) {
        status = 'Matched - reported in next FY';
        effect = 'Reported in next-FY GSTR-1 → Table 10 / 11 (and 14 for tax paid)';
      } else if (b.gstin && r.gstin && b.gstin !== r.gstin) {
        status = 'Matched - GSTIN differs';
        effect = 'Customer GSTIN in GSTR-1 differs from books - amend if wrong';
      } else if (dT > TOL || dX > TOL) {
        status = 'Matched - value difference';
        effect = 'Value differs: amend through GSTR-1 / Table 10-11, or explain';
      } else status = 'Matched';
    } else if (b) {
      status = 'In books, not in GSTR-1';
      effect = 'Not reported: report by 30 Nov next FY (Table 10) or pay through DRC-03';
    } else {
      status = 'In GSTR-1, not in books';
      effect = 'Check books for missing / cancelled document';
    }
    const id = `${b?.id ?? ''}~${r?.id ?? ''}`;
    out.push([
      status,
      basis,
      b?.gstin ?? '',
      r?.gstin ?? '',
      b?.name ?? '',
      b?.extra.dt ?? r?.extra.dt ?? '',
      b?.no ?? '',
      r?.no ?? '',
      b?.date ?? '',
      r?.date ?? '',
      r?.extra.section ?? '',
      r?.extra.period ? r.extra.period.slice(0, 2) + '/' + r.extra.period.slice(2) : '',
      b ? b.amt[0] : null,
      b ? tax(b.amt) : null,
      r ? r.amt[0] : null,
      r ? tax(r.amt) : null,
      r2((b?.amt[0] ?? 0) - (r?.amt[0] ?? 0)),
      r2((b ? tax(b.amt) : 0) - (r ? tax(r.amt) : 0)),
      b?.extra.type ?? '',
      effect,
      code ?? (keepApart.has((b ?? r)!.id) ? 'X' : ''),
      remarkOf(remarks, id),
      id,
    ]);
  }
  const order = [
    'In books, not in GSTR-1',
    'In GSTR-1, not in books',
    'Matched - value difference',
    'Matched - GSTIN differs',
    'Matched - reported in next FY',
    'Matched - manual',
    'Matched',
  ];
  out.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || String(a[6] || a[7]).localeCompare(String(b[6] || b[7])));

  // ---- month-wise
  const months = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => String(m).padStart(2, '0') + (m >= 4 ? cy.slice(0, 4) : String(+cy.slice(0, 4) + 1)),
  );
  const M = new Map(months.map(m => [m, { bt: 0, gt: 0, bx: 0, gx: 0, bb: 0, gb: 0, be: 0, ge: 0 }]));
  for (const r of bl) {
    const d = toDate(r[0]);
    if (fyOfDate(d) !== cy) continue;
    const type = String(r[5] ?? ''),
      dt = String(r[6] ?? 'INV');
    if (type === 'ADVANCE') continue;
    const m = M.get(d.slice(3, 5) + d.slice(6, 10));
    if (!m) continue;
    const sg = dt === 'CN' ? -1 : 1;
    const t = Math.abs(nz(r[11])) * sg,
      x = (Math.abs(nz(r[12])) + Math.abs(nz(r[13])) + Math.abs(nz(r[14])) + Math.abs(nz(r[15]))) * sg;
    if (['EXEMPT', 'NIL', 'NON-GST'].includes(type)) {
      m.be += t;
      continue;
    }
    m.bt += t;
    m.bx += x;
    if (type === 'B2C') m.bb += t;
  }
  const NEG = new Set(['4I', '4L', '5H', '5K']);
  for (const r of g1Rows) {
    if (!r || String(r[6]) !== cy) continue;
    const key = String(r[0] ?? '');
    if (!key || key === '4F' || key.startsWith('1')) continue;
    const m = M.get(String(r[7]));
    if (!m) continue;
    const sg = NEG.has(key) ? -1 : 1;
    const t = nz(r[1]) * sg,
      x = (nz(r[2]) + nz(r[3]) + nz(r[4]) + nz(r[5])) * sg;
    if (['5D', '5E', '5F'].includes(key)) {
      m.ge += t;
      continue;
    }
    m.gt += t;
    m.gx += x;
    if (key === '4A') m.gb += t;
  }
  const MN = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
  const monthly = months.map((p, i) => {
    const m = M.get(p)!;
    return [
      `${MN[i]} ${p.slice(2)}`,
      r2(m.bt),
      r2(m.gt),
      r2(m.bt - m.gt),
      r2(m.bx),
      r2(m.gx),
      r2(m.bx - m.gx),
      r2(m.bb),
      r2(m.gb),
      r2(m.bb - m.gb),
      r2(m.be),
      r2(m.ge),
      r2(m.be - m.ge),
      remarks.get('M|' + p) ?? '',
    ];
  });
  const tot = [
    'Total',
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(j => r2(monthly.reduce((a, r) => a + (r[j] as number), 0))),
    '',
  ];
  const count = (st: string) => out.filter(r => r[0] === st).length;
  return {
    rows: out,
    monthly: [...monthly, tot],
    months,
    stats: {
      matched: out.filter(r => r[0].startsWith('Matched')).length,
      booksOnly: count('In books, not in GSTR-1'),
      g1Only: count('In GSTR-1, not in books'),
      valueDiff: count('Matched - value difference'),
    },
  };
}
