// The Annual return as a section: the GSTR-9 / 9C workbook built from the case (the other sections' registers and decisions go in),
// and the summary the tool reads from it with its own formula reader, so the figures show without opening Excel.
// The build and the reading are the existing functions, unchanged: only what goes in and how it is drawn is new.
import type { Exception, Figure, Table } from '../../types/section';
import type { InFile } from '../../types/files';
import type { ReconExtra } from '../../types/build';
import { deriveStatement, revenueCompare, type SalesInputs } from '../sales/section';
import { buildWorkbook, type BuildResult } from './build/annual';
import { readDash9, SRC_LABEL, type Dash9, type D9Issue } from './dash9';

export interface AnnualInputs {
  /** what the result depends on, small enough to hash: files by content hash, decisions, settings */
  key: unknown;
  template: Uint8Array;
  files: InFile[];
  fy: string;
  gstin: string;
  legalName: string;
  sales: unknown[][];
  purchases: unknown[][];
  extra: ReconExtra & { wpTol: number };
  /** what the sales statements are worked from, so the Revenue_Compare sheet can be filled (the Sales section's own inputs) */
  revenue?: Pick<SalesInputs, 'fy' | 'match' | 'decisions' | 'revenue'>;
}
export interface AnnualItem {
  key: string;
  status: string;
  month: string;
  gstin: string;
  cells: (string | number)[];
}
export interface AnnualResult {
  /** the workbook, as built (formulas not yet calculated: Excel calculates them when it is opened) */
  bytes: Uint8Array;
  build: Pick<BuildResult, 'warns' | 'summary' | 'counts'>;
  dash: Dash9;
  items: AnnualItem[];
}
export const annualHash = (i: AnnualInputs) => JSON.stringify(i.key);

export async function deriveAnnual(inp: AnnualInputs): Promise<AnnualResult> {
  const st = inp.revenue ? deriveStatement(inp.revenue).statement : undefined;
  const b = await buildWorkbook(inp.template, inp.files, inp.fy, {
    gstin: inp.gstin,
    legalName: inp.legalName,
    sales: inp.sales as never,
    purchases: inp.purchases as never,
    ...inp.extra,
    revenueCompare: st ? (revenueCompare(st) as never) : inp.extra.revenueCompare,
  });
  const dash = await readDash9(b.bytes);
  const rows: AnnualItem[] = dash.rows.map(r => ({
    key: `row:${r.key}`,
    status: `Table ${r.table}`,
    month: '',
    gstin: '',
    cells: [`Table ${r.table}`, r.label, r.vals.final?.tx ?? 0, r.vals.final?.tax ?? 0],
  }));
  const issues: AnnualItem[] = dash.issues.map(i => ({
    key: `issue:${i.n}`,
    status: issueStatus(i),
    month: '',
    gstin: '',
    cells: [issueStatus(i), i.text, i.value, 0],
  }));
  return { bytes: b.bytes, build: { warns: b.warns, summary: b.summary, counts: b.counts }, dash, items: [...issues, ...rows] };
}
export const issueStatus = (i: D9Issue) => `${i.level}: ${i.area}`;

export function annualSummary(r: AnnualResult): Figure[] {
  const check = r.dash.issues.filter(i => i.level === 'Check');
  const review = r.dash.issues.filter(i => i.level === 'Review');
  const final = (key: string) => r.dash.rows.find(x => x.key === key)?.vals.final;
  const out: Figure[] = [
    {
      id: 'checks',
      label: 'Checks to clear',
      value: check.length,
      unit: 'count',
      drill: { status: [...new Set(check.map(issueStatus))] },
    },
    {
      id: 'review',
      label: 'Lines to review',
      value: review.length,
      unit: 'count',
      drill: { status: [...new Set(review.map(issueStatus))] },
    },
    { id: 'ok', label: 'Checks that pass', value: r.dash.ok, unit: 'count' },
  ];
  const t4 = final('4N');
  const t6 = final('6O');
  if (t4) out.push({ id: 't4', label: `Table 4N taxable value (${SRC_LABEL.final})`, value: t4.tx, unit: 'rupees' });
  if (t6) out.push({ id: 't6', label: `Table 6O ITC (${SRC_LABEL.final})`, value: t6.tax, unit: 'rupees' });
  if (r.dash.unavailable) out.push({ id: 'na', label: 'Figures that need Excel', value: r.dash.unavailable, unit: 'count' });
  return out;
}
export function annualExceptions(r: AnnualResult): Exception[] {
  const out: Exception[] = [];
  for (const [level, code, text, action] of [
    [
      'Check',
      'A-CHECK',
      'Checks on the GSTR-9 workbook that do not pass',
      'Open the line, find the difference in the section behind it, and clear it',
    ],
    ['Review', 'A-REVIEW', 'Lines the workbook asks you to review', 'Look at each and note why the figure stands'],
  ] as const) {
    const xs = r.dash.issues.filter(i => i.level === level);
    if (xs.length)
      out.push({ code, text, count: xs.length, action, decisions: [], drill: { status: [...new Set(xs.map(issueStatus))] } });
  }
  return out;
}
const COLS: Table['columns'] = [
  { id: 'status', label: 'Table / kind', kind: 'text' },
  { id: 'what', label: 'What', kind: 'text' },
  { id: 'tx', label: 'Taxable value / amount', kind: 'amount' },
  { id: 'tax', label: 'Tax', kind: 'amount' },
];
export const annualItems = (r: AnnualResult): Table => ({
  columns: COLS,
  rows: r.items.map(i => ({ key: i.key, status: i.status, gstin: i.gstin, cells: i.cells })),
});
