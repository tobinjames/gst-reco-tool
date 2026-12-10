// Purchases as a section: 2B against the books register, derived as a pure function of its inputs, with the summary, exceptions
// and items the shell shows. Wraps reconPurchases (recon.ts) unchanged, so results equal today's Recon_Purchases rows.
import { summarise, type Summary } from './summary';
import type { GlPurchases } from '../books/glpurchases';
import { r2 } from '../../lib/util';
import type { Decisions } from '../../types/build';
import type { Exception, Figure, Table } from '../../types/section';
import { DEFAULT_KW, type Category, type Keywords } from './gstr9cat';
import { supplierSuggestions, suppliersFromRows, type Suggestion } from './suppliers';
import { DEFAULT_MATCH, reconPurchases, type MatchOptions, type ReconRow } from './recon';

export interface PurchasesInputs {
  fy: string;
  /** Books_Purchase rows (the layout reconPurchases reads) */
  bookRows: ReconRow[];
  /** RAW_2B rows from the parsed GSTR-2B files */
  rows2b: ReconRow[];
  match: MatchOptions;
  keywords: Keywords;
  decisions: Decisions;
  /** remarks typed on rows, by key (as today) */
  remarks: Map<string, string>;
  /** supplier names are suggested for GSTIN-less books rows from this similarity (0..1); default 0.55 */
  nameMin?: number;
  /** names the person confirmed or rejected, by name key (GSTIN, or '' for "not in 2B"): confirmed ones are applied before matching */
  aliases?: Map<string, string>;
  /** the books rows before aliases were applied (derive suggests from these); defaults to bookRows */
  rawBookRows?: ReconRow[];
  /** the purchase invoices built from a ledger dump when there is no register (for the screen that checks them) */
  gl?: GlPurchases;
}
export interface PurchaseItem {
  /** the books document id `B|GSTIN|no` or, for a 2B-only item, the 2B id `R|GSTIN|no`: decisions are recorded under it */
  key: string;
  status: string;
  basis: string;
  gstin: string;
  supplier: string;
  booksNo: string;
  twoBNo: string;
  date: string;
  /** books tax (CGST, SGST, IGST, cess) and 2B tax */
  books: number[];
  twoB: number[];
  /** 2B period YYYY-MM, or '' */
  month: string;
  itcAvailable: string;
  /** the GSTR-9 category the engine gave the item (nature, treatment, correct position, and where each came from) */
  category?: Category;
  row: ReconRow;
}
export interface PurchasesResult {
  items: PurchaseItem[];
  stats: { matched: number; booksOnly: number; twoBOnly: number; valueDiff: number };
  suppliers: ReconRow[];
  notes: string[];
  /** books suppliers without a GSTIN, with the 2B suppliers they may be (names already confirmed are marked by the alias) */
  names: Suggestion[];
  /** every supplier in 2B, for picking one by hand */
  suppliers2b: { gstin: string; name: string }[];
  /** set when the books were built from a ledger dump */
  gl?: GlPurchases;
  /** books against 2B before matching: the whole year ('') and each month (YYYY-MM) */
  summaries: Record<string, Summary>;
}
function summariesOf(inp: PurchasesInputs): Record<string, Summary> {
  const all = summarise(inp.bookRows, inp.rows2b, { gl: inp.gl });
  const out: Record<string, Summary> = { '': all };
  for (const m of all.months) out[m] = summarise(inp.bookRows, inp.rows2b, { month: m, gl: inp.gl });
  return out;
}
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const tax = (a: number[]) => r2(a.reduce((x, y) => x + y, 0));
const monthOfDate = (d: string) => (/^\d{2}-\d{2}-\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}` : '');
const monthOf2b = (p: string) =>
  /^\d{2}\/\d{4}$/.test(p) ? `${p.slice(3)}-${p.slice(0, 2)}` : /^\d{6}$/.test(p) ? `${p.slice(2)}-${p.slice(0, 2)}` : '';

export function derivePurchases(inp: PurchasesInputs): PurchasesResult {
  const notes: string[] = [];
  const d = inp.decisions;
  const out = reconPurchases(
    inp.bookRows,
    inp.rows2b,
    inp.fy,
    nextFy(inp.fy),
    inp.remarks,
    d.manual,
    notes,
    inp.match,
    d.keepApart,
    d.rcm,
    d.cat,
    inp.keywords,
  );
  const items = out.rows.map((r): PurchaseItem => {
    const g = String(r[2] ?? '').toUpperCase();
    // the id the engine gave the pair (`B-id~2B-id`): credit notes end in `|CN` and merged documents join their ids, so it is
    // read from the row, never rebuilt
    const [bid, rid] = String(r[28] ?? '').split('~');
    const key = bid || rid;
    const period = String(r[20] ?? '');
    return {
      key,
      status: String(r[0]),
      basis: String(r[1] ?? ''),
      gstin: g,
      supplier: String(r[3] ?? ''),
      booksNo: String(r[4] ?? ''),
      twoBNo: String(r[5] ?? ''),
      date: String(r[6] ?? ''),
      books: [9, 10, 11, 12].map(i => num(r[i])),
      twoB: [14, 15, 16, 17].map(i => num(r[i])),
      month: monthOf2b(period) || monthOfDate(String(r[6] ?? '')),
      itcAvailable: String(r[22] ?? ''),
      category: (r as { cat?: Category }).cat,
      row: r,
    };
  });
  const sup2b = suppliersFromRows(inp.rows2b);
  // suggestions are made from the rows as loaded: a confirmed alias already filled its GSTIN in, so it would no longer show
  const names = supplierSuggestions(inp.rawBookRows ?? inp.bookRows, sup2b, inp.nameMin ?? 0.55);
  const suppliers2b = [...sup2b.values()]
    .map(s => ({ gstin: s.gstin, name: s.name }))
    .sort((a, b) => (a.name || a.gstin).localeCompare(b.name || b.gstin));
  return { items, stats: out.stats, suppliers: out.supRows, notes, names, suppliers2b, gl: inp.gl, summaries: summariesOf(inp) };
}
const nextFy = (fy: string) => {
  const a = +fy.slice(0, 4) + 1;
  return `${a}-${String((a + 1) % 100).padStart(2, '0')}`;
};
export const defaultPurchasesInputs = (
  fy: string,
  bookRows: ReconRow[],
  rows2b: ReconRow[],
  decisions: Decisions,
): PurchasesInputs => ({
  fy,
  bookRows,
  rows2b,
  match: DEFAULT_MATCH,
  keywords: DEFAULT_KW,
  decisions,
  remarks: new Map(),
});

const inMonth = (it: PurchaseItem, month?: string) => !month || it.month === month;
const sum = (xs: PurchaseItem[], side: 'books' | 'twoB') => r2(xs.reduce((a, it) => a + tax(it[side]), 0));

export function purchasesSummary(r: PurchasesResult, month?: string): Figure[] {
  const xs = r.items.filter(i => inMonth(i, month));
  const n = (f: (i: PurchaseItem) => boolean) => xs.filter(f).length;
  const matched = (i: PurchaseItem) => i.status.startsWith('Matched');
  return [
    { id: 'docs', label: 'Documents', value: xs.length, unit: 'count' },
    {
      id: 'matched',
      label: 'Matched',
      value: n(matched),
      unit: 'count',
      drill: { status: [...new Set(xs.filter(matched).map(i => i.status))] },
    },
    {
      id: 'books-only',
      label: 'In books, not in 2B',
      value: n(i => i.status === 'In books, not in 2B'),
      unit: 'count',
      drill: { status: ['In books, not in 2B'] },
    },
    {
      id: 'two-b-only',
      label: 'In 2B, not in books',
      value: n(i => i.status === 'In 2B, not in books'),
      unit: 'count',
      drill: { status: ['In 2B, not in books'] },
    },
    {
      id: 'value-diff',
      label: 'Matched, value differs',
      value: n(i => i.status === 'Matched - value difference'),
      unit: 'count',
      drill: { status: ['Matched - value difference'] },
    },
    { id: 'tax-books', label: 'Tax in books', value: sum(xs, 'books'), unit: 'rupees' },
    { id: 'tax-2b', label: 'Tax in 2B', value: sum(xs, 'twoB'), unit: 'rupees' },
    { id: 'tax-diff', label: 'Difference (books − 2B)', value: r2(sum(xs, 'books') - sum(xs, 'twoB')), unit: 'rupees' },
  ];
}
export function purchasesExceptions(r: PurchasesResult, month?: string): Exception[] {
  const xs = r.items.filter(i => inMonth(i, month));
  const c = (s: string) => xs.filter(i => i.status === s).length;
  const out: Exception[] = [];
  const add = (code: string, status: string, text: string, action: string, decisions: Exception['decisions']) => {
    const count = c(status);
    if (count) out.push({ code, text, count, action, decisions, drill: { status: [status] } });
  };
  add(
    'P-BOOKS-ONLY',
    'In books, not in 2B',
    'Booked, but the supplier has not reported it in GSTR-2B',
    'Ask the supplier to file, or mark it as reverse charge or ineligible',
    ['rcm', 'ineligible', 'blocked', 'urd', 'match'],
  );
  add(
    'P-2B-ONLY',
    'In 2B, not in books',
    'In GSTR-2B but not in the books',
    'Check whether the invoice is yours and book it, or note why not',
    ['match', 'keep-apart'],
  );
  add(
    'P-VALUE-DIFF',
    'Matched - value difference',
    'Matched, but the amounts differ',
    'Check the invoice and correct the books or the claim',
    ['match', 'category'],
  );
  return out;
}
const COLS: Table['columns'] = [
  { id: 'status', label: 'Status', kind: 'text' },
  { id: 'gstin', label: 'Supplier GSTIN', kind: 'text' },
  { id: 'supplier', label: 'Supplier', kind: 'text' },
  { id: 'booksNo', label: 'Invoice no. (books)', kind: 'text' },
  { id: 'twoBNo', label: 'Invoice no. (2B)', kind: 'text' },
  { id: 'date', label: 'Date', kind: 'date' },
  { id: 'books', label: 'Tax in books', kind: 'amount' },
  { id: 'twoB', label: 'Tax in 2B', kind: 'amount' },
];
export function purchasesItems(r: PurchasesResult, month?: string): Table {
  return {
    columns: COLS,
    rows: r.items
      .filter(i => inMonth(i, month))
      .map(i => ({
        key: i.key,
        status: i.status,
        gstin: i.gstin,
        cells: [i.status, i.gstin, i.supplier, i.booksNo, i.twoBNo, i.date, tax(i.books), tax(i.twoB)],
      })),
  };
}
