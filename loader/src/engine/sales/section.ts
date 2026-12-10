// Sales as a section: the sales register against GSTR-1, derived as a pure function of its inputs, with the summary, exceptions
// and items the shell shows. Wraps reconSales (recon.ts) unchanged, so results equal today's Recon_Sales rows.
import { r2 } from '../../lib/util';
import type { Decisions } from '../../types/build';
import type { Exception, Figure, Table } from '../../types/section';
import type { RawRow } from '../../lib/util';
import type { ThreeB } from '../parse/gstr3b';
import { DEFAULT_MATCH, reconSales, type MatchOptions, type ReconRow } from '../purchases/recon';
import { glDocs, type GlResult, type RevClass } from '../books/revledgers';
import type { BookFile } from '../ledgers/types';
import { nameKey } from '../purchases/suppliers';
import {
  applyCustomerAliases,
  customerSuggestions,
  customersFromG1,
  resolveCustomers,
  type CustMapping,
  type CustRules,
  type CustSuggestion,
} from './customers';
import { ymLabel } from '../ledgers/types';
import { REASONS, emptyUser, runRevenue, type BooksIn, type RevResult, type UserState } from './engine';

export interface SalesInputs {
  fy: string;
  /** Books_Sales rows (the layout reconSales reads) */
  bookRows: ReconRow[];
  /** RAW_GSTR1 rows from the parsed GSTR-1 files */
  rows1: ReconRow[];
  match: MatchOptions;
  decisions: Decisions;
  remarks: Map<string, string>;
  /** what the revenue statements (books → GSTR-1 → GSTR-3B) are worked from; without it only the invoice matching runs */
  revenue?: {
    /** the sales register rows, customers' GSTINs filled in where the person confirmed a name */
    rows: ReconRow[];
    /** processGstr1() rows of every GSTR-1 */
    g1: RawRow[];
    threeB: ThreeB[];
    /** reasons, B2CS months and categories the person chose */
    user: UserState;
    /** customers without a GSTIN are named from GSTR-1, the customer list and the rules; the person's own choices win
     *  (name key → GSTIN, '' = unregistered) */
    /** no sales register: the sales are read from the books ledger dump (revenue ledgers as the person classed them) */
    gl?: { books: BookFile[]; classes: Record<string, RevClass> };
    customers?: {
      list: { name: string; gstin: string }[];
      rules: CustRules & { nameMin: number };
      chosen: Record<string, string>;
    };
  };
}
/** a books customer with no GSTIN, what the tool concluded and how */
export interface CustomerRow {
  key: string;
  name: string;
  docs: number;
  /** '' = unregistered (B2C); undefined = left for the person */
  gstin: string | undefined;
  how: string;
  detail: string;
  /** the suggestion behind it (candidates in GSTR-1); absent when the name only came from the customer list */
  sug?: CustSuggestion;
}
export interface SalesItem {
  /** the books document id `B|I|no` or, for a GSTR-1-only item, `R|I|no`: decisions are recorded under it */
  key: string;
  status: string;
  basis: string;
  gstin: string;
  customer: string;
  booksNo: string;
  g1No: string;
  date: string;
  /** YYYY-MM from the GSTR-1 period, else the books date */
  month: string;
  /** taxable value and tax, in books and in GSTR-1 (null when the side is absent) */
  books: { taxable: number; tax: number } | null;
  g1: { taxable: number; tax: number } | null;
  row: ReconRow;
}
export interface SalesResult {
  items: SalesItem[];
  stats: { matched: number; booksOnly: number; g1Only: number; valueDiff: number };
  monthly: ReconRow[];
  notes: string[];
  /** the statements, when the inputs carried what they need */
  statement?: RevResult;
  /** customers named without a GSTIN (empty without a register or GSTR-1) */
  customers?: CustomerRow[];
  /** the register rows the statements were worked from (customers' GSTINs filled in): the revenue workbook lists them */
  booksUsed?: ReconRow[];
  /** when the sales came from a ledger dump: its revenue ledgers (with the class in use) and what could not be placed */
  gl?: Pick<GlResult, 'ledgers' | 'outsideFy' | 'taxOnly' | 'unclassed' | 'noGstin'>;
}
const nextFy = (fy: string) => {
  const a = +fy.slice(0, 4) + 1;
  return `${a}-${String((a + 1) % 100).padStart(2, '0')}`;
};
const monthOfDate = (d: string) => (/^\d{2}-\d{2}-\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}` : '');
const monthOfPeriod = (p: string) => (/^\d{2}\/\d{4}$/.test(p) ? `${p.slice(3)}-${p.slice(0, 2)}` : '');
const pair = (t: unknown, x: unknown) => (typeof t === 'number' && typeof x === 'number' ? { taxable: t, tax: x } : null);

/** the books the sales are worked from: the register's rows, or (no register) the invoices read from the ledger dump */
export interface BooksUsed {
  rows: ReconRow[];
  source: 'register' | 'gl';
  gl?: GlResult;
}
export function booksOf(inp: Pick<SalesInputs, 'fy' | 'bookRows' | 'revenue'>): BooksUsed {
  const g = inp.revenue?.gl;
  if (!inp.bookRows.length && g?.books.length) {
    const gl = glDocs(g.books, g.classes, inp.fy);
    return { rows: gl.docs.map(d => d.row), source: 'gl', gl };
  }
  return { rows: inp.bookRows, source: 'register' };
}
export function deriveSales(inp: SalesInputs): SalesResult {
  const bk = booksOf(inp);
  const notes: string[] = [];
  const d = inp.decisions;
  const out = reconSales(bk.rows, inp.rows1, inp.fy, nextFy(inp.fy), inp.remarks, d.manual, notes, inp.match, d.keepApart);
  const items = out.rows.map((r): SalesItem => {
    const id = String(r[22] ?? '');
    const [b, g] = id.split('~');
    return {
      key: b || g,
      status: String(r[0]),
      basis: String(r[1] ?? ''),
      gstin: String(r[2] || r[3] || '').toUpperCase(),
      customer: String(r[4] ?? ''),
      booksNo: String(r[6] ?? ''),
      g1No: String(r[7] ?? ''),
      date: String(r[8] || r[9] || ''),
      month: monthOfPeriod(String(r[11] ?? '')) || monthOfDate(String(r[8] ?? '')),
      books: pair(r[12], r[13]),
      g1: pair(r[14], r[15]),
      row: r,
    };
  });
  const { statement, customers, booksUsed } = deriveStatement(inp, bk);
  return {
    items,
    stats: out.stats,
    monthly: out.monthly,
    notes,
    statement,
    customers,
    booksUsed,
    gl: bk.gl
      ? {
          ledgers: bk.gl.ledgers,
          outsideFy: bk.gl.outsideFy,
          taxOnly: bk.gl.taxOnly,
          unclassed: bk.gl.unclassed,
          noGstin: bk.gl.noGstin,
        }
      : undefined,
  };
}

/** the revenue statements, and the customers named on the way, from the inputs (nothing without the revenue part) */
export function deriveStatement(
  inp: Pick<SalesInputs, 'fy' | 'match' | 'decisions' | 'revenue'> & { bookRows?: ReconRow[] },
  used?: BooksUsed,
): {
  statement?: RevResult;
  customers?: CustomerRow[];
  booksUsed?: ReconRow[];
} {
  const d = inp.decisions;
  const rv = inp.revenue;
  if (!rv) return {};
  const bk = used ?? booksOf({ fy: inp.fy, bookRows: inp.bookRows ?? rv.rows, revenue: rv });
  const source = bk.source;
  let rows = (bk.source === 'gl' ? bk.rows : rv.rows) as BooksIn['rows'];
  let customers: CustomerRow[] | undefined;
  if (rv?.customers && rows.length) {
    // the same steps as the Revenue tab: customers seen in GSTR-1 and the customer list, suggestions for those without a GSTIN,
    // then the rules and the person's own choices decide which GSTIN each gets
    const cu = rv.customers;
    const dir = customersFromG1(rv.g1, rows as never[][], cu.list, inp.match.tol);
    const sug = dir.size
      ? customerSuggestions(rows as never[][], dir, {
          minScore: cu.rules.nameMin / 100,
          tol: inp.match.tol,
          compare: inp.match.compare,
        })
      : [];
    const byName = new Map<string, Set<string>>();
    for (const x of cu.list) {
      const k = nameKey(x.name);
      if (k) (byName.get(k) ?? byName.set(k, new Set()).get(k)!).add(x.gstin);
    }
    const listAliases = new Map<string, string>();
    for (const [k, gs] of byName) if (gs.size === 1) listAliases.set(k, [...gs][0]);
    const map: Map<string, CustMapping> = resolveCustomers(sug, cu.rules, listAliases, cu.chosen);
    const aliases = new Map([...map].map(([k, m]) => [k, m.gstin] as [string, string]));
    if (aliases.size) rows = applyCustomerAliases(rows as never[][], aliases) as BooksIn['rows'];
    const bySug = new Map(sug.map(x => [x.key, x]));
    customers = [...new Set([...sug.map(x => x.key), ...map.keys()])].map(k => {
      const x = bySug.get(k);
      const m = map.get(k);
      return {
        key: k,
        name: x?.name ?? k,
        docs: x?.docs ?? 0,
        gstin: m?.gstin,
        how: m?.how ?? '',
        detail: m?.detail ?? '',
        sug: x,
      };
    });
  }
  const statement = rv
    ? runRevenue({
        fy: inp.fy,
        books: { rows, source },
        g1: rv.g1,
        threeB: rv.threeB,
        user: rv.user ?? emptyUser(),
        match: inp.match,
        manual: d.manual,
        keepApart: d.keepApart,
      })
    : undefined;
  return { statement, customers, booksUsed: rv ? rows : undefined };
}
/** the compared documents as rows for the Annual workbook (sheet Revenue_Compare), in the order of Rev_Items, and how many statements
 *  still have a difference nothing explains */
export function revenueCompare(r: RevResult): { rows: unknown[][]; unexplained: number } {
  const items = [...r.items].sort(
    (a, b) =>
      REASONS.findIndex(x => x.code === a.reason) - REASONS.findIndex(x => x.code === b.reason) ||
      (a.bYm || a.gYm).localeCompare(b.bYm || b.gYm) ||
      (a.bNo || a.gNo).localeCompare(b.bNo || b.gNo),
  );
  const rows = items.map(it => [
    it.id,
    it.status,
    it.party,
    it.gstin,
    it.type,
    it.dt,
    it.bNo,
    it.gNo,
    it.bDate,
    ymLabel(it.bYm),
    it.gSection,
    ymLabel(it.gYm),
    it.hasB ? r2(it.b[0]) : 0,
    it.hasB ? r2(it.b[1]) : 0,
    r2(it.g[0]),
    r2(it.g[1]),
    it.reason === 'B2C' ? 0 : r2(it.g[0] - it.b[0]),
    it.reason === 'B2C' ? 0 : r2(it.g[1] - it.b[1]),
    REASONS.find(x => x.code === it.reason)?.label ?? it.reason,
    ymLabel(it.kind === 'nil' ? (it.hasB ? it.cm : '') : it.b2cMonth),
    it.remark,
    it.basis,
  ]);
  const unexplained = [...r.st1, ...r.st2].filter(
    l => l.kind === 'unexplained' && Math.abs(l.amt[0]) + Math.abs(l.amt[1]) >= 1,
  ).length;
  return { rows, unexplained };
}
export const defaultSalesInputs = (fy: string, bookRows: ReconRow[], rows1: ReconRow[], decisions: Decisions): SalesInputs => ({
  fy,
  bookRows,
  rows1,
  match: DEFAULT_MATCH,
  decisions,
  remarks: new Map(),
});

const inMonth = (it: SalesItem, month?: string) => !month || it.month === month;
const tax = (xs: SalesItem[], side: 'books' | 'g1') => r2(xs.reduce((a, i) => a + (i[side]?.tax ?? 0), 0));
const taxable = (xs: SalesItem[], side: 'books' | 'g1') => r2(xs.reduce((a, i) => a + (i[side]?.taxable ?? 0), 0));

export function salesSummary(r: SalesResult, month?: string): Figure[] {
  const xs = r.items.filter(i => inMonth(i, month));
  const n = (s: string) => xs.filter(i => i.status === s).length;
  const matched = (i: SalesItem) => i.status.startsWith('Matched');
  return [
    { id: 'docs', label: 'Documents', value: xs.length, unit: 'count' },
    {
      id: 'matched',
      label: 'Matched',
      value: xs.filter(matched).length,
      unit: 'count',
      drill: { status: [...new Set(xs.filter(matched).map(i => i.status))] },
    },
    {
      id: 'books-only',
      label: 'In books, not in GSTR-1',
      value: n('In books, not in GSTR-1'),
      unit: 'count',
      drill: { status: ['In books, not in GSTR-1'] },
    },
    {
      id: 'g1-only',
      label: 'In GSTR-1, not in books',
      value: n('In GSTR-1, not in books'),
      unit: 'count',
      drill: { status: ['In GSTR-1, not in books'] },
    },
    {
      id: 'value-diff',
      label: 'Matched, value differs',
      value: n('Matched - value difference'),
      unit: 'count',
      drill: { status: ['Matched - value difference'] },
    },
    { id: 'taxable-books', label: 'Taxable value in books', value: taxable(xs, 'books'), unit: 'rupees' },
    { id: 'taxable-g1', label: 'Taxable value in GSTR-1', value: taxable(xs, 'g1'), unit: 'rupees' },
    { id: 'tax-diff', label: 'Tax difference (books − GSTR-1)', value: r2(tax(xs, 'books') - tax(xs, 'g1')), unit: 'rupees' },
  ];
}
export function salesExceptions(r: SalesResult, month?: string): Exception[] {
  const xs = r.items.filter(i => inMonth(i, month));
  const out: Exception[] = [];
  const add = (code: string, status: string, text: string, action: string, decisions: Exception['decisions']) => {
    const count = xs.filter(i => i.status === status).length;
    if (count) out.push({ code, text, count, action, decisions, drill: { status: [status] } });
  };
  add(
    'S-BOOKS-ONLY',
    'In books, not in GSTR-1',
    'Sold in the books, but not reported in GSTR-1',
    'Report it by 30 Nov of the next year (Table 10) or pay the tax through DRC-03',
    ['match', 'keep-apart'],
  );
  add(
    'S-G1-ONLY',
    'In GSTR-1, not in books',
    'Reported in GSTR-1 but not in the books',
    'Check the books for a missing or cancelled document',
    ['match', 'keep-apart'],
  );
  add(
    'S-VALUE-DIFF',
    'Matched - value difference',
    'Matched, but the amounts differ',
    'Amend through GSTR-1 (Table 10-11) or explain',
    ['match', 'reason'],
  );
  add(
    'S-GSTIN-DIFF',
    'Matched - GSTIN differs',
    'Matched, but the customer GSTIN differs',
    'Correct the GSTIN in the books or in GSTR-1',
    ['match'],
  );
  return out;
}
const COLS: Table['columns'] = [
  { id: 'status', label: 'Status', kind: 'text' },
  { id: 'gstin', label: 'Customer GSTIN', kind: 'text' },
  { id: 'customer', label: 'Customer', kind: 'text' },
  { id: 'booksNo', label: 'Invoice no. (books)', kind: 'text' },
  { id: 'g1No', label: 'Invoice no. (GSTR-1)', kind: 'text' },
  { id: 'date', label: 'Date', kind: 'date' },
  { id: 'taxableBooks', label: 'Taxable in books', kind: 'amount' },
  { id: 'taxableG1', label: 'Taxable in GSTR-1', kind: 'amount' },
];
export function salesItems(r: SalesResult, month?: string): Table {
  return {
    columns: COLS,
    rows: r.items
      .filter(i => inMonth(i, month))
      .map(i => ({
        key: i.key,
        status: i.status,
        gstin: i.gstin,
        cells: [i.status, i.gstin, i.customer, i.booksNo, i.g1No, i.date, i.books?.taxable ?? 0, i.g1?.taxable ?? 0],
      })),
  };
}
