// Sales bound to the section contract: what it needs from the case, its inputs, its status line.
// The calculation, summary, exceptions and items are the pure functions in engine/sales/section.ts.
import { isReviewed } from '../../case/commands';
import { decisionsOf, toEngineDecisions } from '../../case/decisions';
import type { BookFile } from '../../engine/ledgers/types';
import type { RevClass } from '../../engine/books/revledgers';
import type { RawRow } from '../../lib/util';
import type { ThreeB } from '../../engine/parse/gstr3b';
import { DEFAULT_CUST } from '../settings';
import { emptyUser, type ReasonCode, type UserState } from '../../engine/sales/engine';
import type { Case } from '../../case/types';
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
  /** the GSTR-1 rows as the revenue statements read them, and the GSTR-3B files (both optional: without them only matching runs) */
  g1?: RawRow[];
  threeB?: ThreeB[];
  /** the customer list file, when there is one */
  customerList?: { name: string; gstin: string }[];
  /** the books ledger dump(s), used when there is no sales register */
  glBooks?: BookFile[];
}
export const SALES_SLOT = 'sales-register';
/** the person's reasons, B2CS months and categories as the revenue engine takes them */
export function userOf(c: Case): UserState {
  const u = emptyUser();
  for (const d of decisionsOf(c, 'sales')) {
    if (d.kind === 'reason') u.reasons[d.key] = d.value as { r?: ReasonCode; note?: string };
    else if (d.kind === 'b2c-month') u.b2c[d.key] = d.value as UserState['b2c'][string];
    else if (d.kind === 'sales-category') (u.cat ??= {})[d.key] = d.value as { t: string; note?: string };
  }
  return u;
}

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
    if (!c.files.some(f => (f.source === SALES_SLOT || f.source === 'gl-dump') && f.status === 'confirmed'))
      out.push({
        what: 'Sales register',
        where: 'Your accounts software: export the sales register for the year (or a ledger / GL dump with the sales ledgers)',
      });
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
      revenue: p.g1
        ? {
            rows: p.bookRows,
            g1: p.g1,
            threeB: p.threeB ?? [],
            user: userOf(c),
            gl: p.glBooks?.length
              ? {
                  books: p.glBooks,
                  classes: Object.fromEntries(
                    decisionsOf(c, 'sales', 'revenue-class').map(d => [d.key, String(d.value)]),
                  ) as Record<string, RevClass>,
                }
              : undefined,
            customers: {
              list: p.customerList ?? [],
              rules: { ...DEFAULT_CUST },
              chosen: Object.fromEntries(decisionsOf(c, 'sales', 'customer-match').map(d => [d.key, String(d.value ?? '')])),
            },
          }
        : undefined,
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
