// Sales as a section: the sales register against GSTR-1, derived as a pure function of its inputs, with the summary, exceptions
// and items the shell shows. Wraps reconSales (recon.ts) unchanged, so results equal today's Recon_Sales rows.
import { r2 } from '../../lib/util';
import type { Decisions } from '../../types/build';
import type { Exception, Figure, Table } from '../../types/section';
import { DEFAULT_MATCH, reconSales, type MatchOptions, type ReconRow } from '../purchases/recon';

export interface SalesInputs {
  fy: string;
  /** Books_Sales rows (the layout reconSales reads) */
  bookRows: ReconRow[];
  /** RAW_GSTR1 rows from the parsed GSTR-1 files */
  rows1: ReconRow[];
  match: MatchOptions;
  decisions: Decisions;
  remarks: Map<string, string>;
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
}
const nextFy = (fy: string) => {
  const a = +fy.slice(0, 4) + 1;
  return `${a}-${String((a + 1) % 100).padStart(2, '0')}`;
};
const monthOfDate = (d: string) => (/^\d{2}-\d{2}-\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}` : '');
const monthOfPeriod = (p: string) => (/^\d{2}\/\d{4}$/.test(p) ? `${p.slice(3)}-${p.slice(0, 2)}` : '');
const pair = (t: unknown, x: unknown) => (typeof t === 'number' && typeof x === 'number' ? { taxable: t, tax: x } : null);

export function deriveSales(inp: SalesInputs): SalesResult {
  const notes: string[] = [];
  const d = inp.decisions;
  const out = reconSales(inp.bookRows, inp.rows1, inp.fy, nextFy(inp.fy), inp.remarks, d.manual, notes, inp.match, d.keepApart);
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
  return { items, stats: out.stats, monthly: out.monthly, notes };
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
