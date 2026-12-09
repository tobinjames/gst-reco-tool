// Sales bound to the section contract: what it needs from the case, its inputs, its status line.
// The calculation, summary, exceptions and items are the pure functions in engine/sales/section.ts.
import { isReviewed } from '../../case/commands';
import { toEngineDecisions } from '../../case/decisions';
import type { Section } from '../../case/section';
import { monthsOf } from '../../engine/ledgers/types';
import { DEFAULT_MATCH, type MatchOptions, type ReconRow } from '../../engine/purchases/recon';
import {
  deriveSales,
  salesExceptions,
  salesItems,
  salesSummary,
  type SalesInputs,
  type SalesResult,
} from '../../engine/sales/section';
import type { Need } from '../../types/section';

export interface SalesParsed {
  bookRows: ReconRow[];
  rows1: ReconRow[];
}
export const SALES_SLOT = 'sales-register';

export const salesSection: Section<SalesInputs, SalesResult> = {
  id: 'sales',
  title: 'Sales',
  needs(c) {
    const have = new Set(
      c.files.filter(f => f.source === 'portal' && f.kind === 'GSTR-1' && f.status === 'confirmed').flatMap(f => f.periods),
    );
    const months = monthsOf(c.client.fy).filter(m => !have.has(`${m.slice(5)}${m.slice(0, 4)}`));
    const out: Need[] = [];
    if (months.length)
      out.push({ what: 'GSTR-1', where: 'GST portal: Returns > GSTR-1 > Download JSON, one file per month', months });
    if (!c.files.some(f => f.source === SALES_SLOT && f.status === 'confirmed'))
      out.push({ what: 'Sales register', where: 'Your accounts software: export the sales register for the year' });
    return out;
  },
  inputs(c, parsed) {
    const p = parsed as SalesParsed;
    return {
      fy: c.client.fy,
      bookRows: p.bookRows,
      rows1: p.rows1,
      match: (c.setup.matching.annual as MatchOptions | undefined) ?? DEFAULT_MATCH,
      decisions: toEngineDecisions(c, 'sales'),
      remarks: new Map(),
    };
  },
  derive: deriveSales,
  status(r, c, stale, month) {
    const needs = salesSection.needs(c).filter(n => !n.months || !month || n.months.includes(month));
    if (needs.length) return { state: 'missing-files', text: `Missing: ${needs.map(n => n.what).join(', ')}` };
    if (!r) return { state: 'not-run', text: 'Not run yet' };
    if (stale) return { state: 'out-of-date', text: 'Out of date: files or decisions changed since the last run' };
    const open = salesExceptions(r, month).reduce((a, e) => a + e.count, 0);
    if (isReviewed(c, 'sales', month)) return { state: 'reviewed', text: 'Reviewed' };
    return open
      ? { state: 'has-exceptions', text: `${open} item(s) need a look` }
      : { state: 'ready-for-review', text: 'Ready for review' };
  },
  summary: salesSummary,
  exceptions: salesExceptions,
  items: salesItems,
  reports: [{ id: 'revenue-workbook', label: 'Revenue reconciliation workbook', format: 'xlsx' }],
};
