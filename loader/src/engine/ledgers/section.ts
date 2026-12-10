// GST ledgers as a section: portal ledgers against the books ledgers, derived as a pure function of its inputs (the flow engine,
// unchanged), with the summary, exceptions and items the shell shows. Reconciling items that nothing explains and cross-checks
// that fail are the exceptions.
import { r2 } from '../../lib/util';
import type { Exception, Figure, Table } from '../../types/section';
import { run, lineSig, type BEntry, type Check, type Inputs, type Item, type Result } from './engine';
import { lineKeys } from './linekey';

export type LedgersInputs = Inputs;
export interface LedgerItem {
  /** the engine's item id, or `check:<area>:<period>:<head>` for a failed cross-check */
  key: string;
  status: string;
  /** the first month the item touches (YYYY-MM), '' if none */
  month: string;
  /** not used for ledgers: here so the shell's item table handles every section alike */
  gstin: string;
  block: string;
  bucket: string;
  text: string;
  amount: number;
}
export interface LedgersResult {
  flow: Result;
  items: LedgerItem[];
  /** the stable key (linekey.ts) of every books line the engine used, by the engine's id for the line */
  lineKey: Record<string, string>;
}
/** the books lines behind the items nothing explains: where a person looks to move a line to another bucket or period */
export function linesBehind(r: LedgersResult): BEntry[] {
  const ids = new Set(r.flow.items.filter(i => !i.explained).flatMap(i => i.books));
  return r.flow.books.filter(e => ids.has(e.id));
}
export const lineSigOf = (e: BEntry) => lineSig(e.line);
const BLOCK_LABEL: Record<string, string> = {
  itc: 'Input tax credit',
  liab: 'Tax liability',
  cash: 'Cash',
  fee: 'Interest and fees',
};
const EXPLAINED = (i: Item) => i.explained;
export const unexplainedStatus = (i: Item) => `Not explained: ${i.category}`;
export const FAILED_CHECK = 'Cross-check failed';

const itemOf = (i: Item): LedgerItem => ({
  key: i.id,
  status: i.explained ? i.category : unexplainedStatus(i),
  month: i.months[0] ?? '',
  gstin: '',
  block: BLOCK_LABEL[i.block] ?? i.block,
  bucket: i.bucket,
  text: i.text,
  amount: r2(i.amt.ALL),
});
const checkOf = (c: Check): LedgerItem => ({
  key: `check:${c.area}:${c.period}:${c.head}`,
  status: FAILED_CHECK,
  month: c.period,
  gstin: '',
  block: c.area,
  bucket: '',
  text: `${c.area}${c.head ? ' ' + c.head : ''}: ${c.aLabel} ${r2(c.a)} against ${c.bLabel} ${r2(c.b)}${c.note ? '. ' + c.note : ''}`,
  amount: r2(c.diff),
});
export function deriveLedgers(inp: LedgersInputs): LedgersResult {
  const flow = run(inp);
  const keys = lineKeys(inp.books).keyOf;
  const lineKey: Record<string, string> = {};
  for (const e of flow.books) {
    const k = keys.get(e.id);
    if (k) lineKey[e.id] = k;
  }
  return { flow, items: [...flow.items.map(itemOf), ...flow.checks.filter(c => !c.ok).map(checkOf)], lineKey };
}

const inMonth = (i: LedgerItem, month?: string) => !month || i.month === month;
export function ledgersSummary(r: LedgersResult, month?: string): Figure[] {
  const xs = r.items.filter(i => inMonth(i, month));
  const n = (f: (i: LedgerItem) => boolean) => xs.filter(f).length;
  const unexplained = (i: LedgerItem) => i.status.startsWith('Not explained');
  const closing = (side: 'flowBooks' | 'flowPortal', block: 'itc' | 'liab' | 'cash') => r2(r.flow[side].closing[block].ALL);
  return [
    { id: 'items', label: 'Reconciling items', value: n(i => i.status !== FAILED_CHECK), unit: 'count' },
    {
      id: 'unexplained',
      label: 'Not explained',
      value: n(unexplained),
      unit: 'count',
      drill: { status: [...new Set(xs.filter(unexplained).map(i => i.status))] },
    },
    {
      id: 'checks',
      label: 'Cross-checks failed',
      value: n(i => i.status === FAILED_CHECK),
      unit: 'count',
      drill: { status: [FAILED_CHECK] },
    },
    { id: 'itc-books', label: 'Closing ITC, books', value: closing('flowBooks', 'itc'), unit: 'rupees' },
    { id: 'itc-portal', label: 'Closing ITC, portal', value: closing('flowPortal', 'itc'), unit: 'rupees' },
    { id: 'liab-books', label: 'Closing liability, books', value: closing('flowBooks', 'liab'), unit: 'rupees' },
    { id: 'liab-portal', label: 'Closing liability, portal', value: closing('flowPortal', 'liab'), unit: 'rupees' },
  ];
}
export function ledgersExceptions(r: LedgersResult, month?: string): Exception[] {
  const xs = r.items.filter(i => inMonth(i, month));
  const out: Exception[] = [];
  const un = xs.filter(i => i.status.startsWith('Not explained'));
  if (un.length)
    out.push({
      code: 'L-UNEXPLAINED',
      text: 'Differences between books and portal that nothing explains',
      count: un.length,
      action: 'Open each, find the entry on either side, and move it to the right month or account',
      decisions: ['line-change', 'books-account'],
      drill: { status: [...new Set(un.map(i => i.status))] },
    });
  const bad = xs.filter(i => i.status === FAILED_CHECK);
  if (bad.length)
    out.push({
      code: 'L-CHECK',
      text: 'Cross-checks that do not tie',
      count: bad.length,
      action: 'Compare the two figures and find what is missing from either side',
      decisions: [],
      drill: { status: [FAILED_CHECK] },
    });
  return out;
}
export const explainedCount = (r: LedgersResult) => r.flow.items.filter(EXPLAINED).length;
const COLS: Table['columns'] = [
  { id: 'status', label: 'Status', kind: 'text' },
  { id: 'block', label: 'Area', kind: 'text' },
  { id: 'bucket', label: 'Bucket', kind: 'text' },
  { id: 'month', label: 'Month', kind: 'text' },
  { id: 'text', label: 'What', kind: 'text' },
  { id: 'amount', label: 'Amount', kind: 'amount' },
];
export function ledgersItems(r: LedgersResult, month?: string): Table {
  return {
    columns: COLS,
    rows: r.items
      .filter(i => inMonth(i, month))
      .map(i => ({
        key: i.key,
        status: i.status,
        gstin: i.gstin,
        cells: [i.status, i.block, i.bucket, i.month, i.text, i.amount],
      })),
  };
}
