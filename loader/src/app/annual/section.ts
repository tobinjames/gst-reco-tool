// The Annual return bound to the section contract. It reads the other sections' inputs and decisions from the same case:
// the purchase and sales registers, the GSTN files, and the decisions made in Purchases and Sales.
import { isReviewed } from '../../case/commands';
import { decisionsOf, toEngineDecisions } from '../../case/decisions';
import type { Case } from '../../case/types';
import type { Section } from '../../case/section';
import { DEFAULT_KW } from '../../engine/purchases/gstr9cat';
import { DEFAULT_MATCH, type MatchOptions } from '../../engine/purchases/recon';
import {
  annualExceptions,
  annualHash,
  annualItems,
  annualSummary,
  deriveAnnual,
  type AnnualInputs,
  type AnnualResult,
} from '../../engine/annual/section';
import { monthsOf } from '../../engine/ledgers/types';
import type { InFile } from '../../types/files';
import type { Need } from '../../types/section';
import { DEFAULT_CUST, defaults } from '../settings';
import { userOf } from '../sales/section';
import type { RawRow } from '../../lib/util';
import type { ThreeB } from '../../engine/parse/gstr3b';
import { reversalsFor } from '../purchases/reversals';
import { BOOKS_SLOT as PURCHASE_SLOT } from '../purchases/section';
import { SALES_SLOT } from '../sales/section';

export interface AnnualParsed {
  files: InFile[];
  purchases: unknown[][];
  sales: unknown[][];
  template: Uint8Array;
  /** GSTR-1 rows and GSTR-3B files for the sales statements, and the customer list when there is one */
  g1?: RawRow[];
  threeB?: ThreeB[];
  customerList?: { name: string; gstin: string }[];
}
export const ANNUAL_KINDS = ['GSTR-1', 'GSTR-2B', 'GSTR-3B', 'GSTR-9 (portal)', 'GSTR-9 8A (portal)'];

/** a sentence naming the sections the return is worked from that have not been reviewed ('' when all are) */
export function upstreamNote(c: Case): string {
  const un = (['purchases', 'sales', 'ledgers'] as const).filter(s => !isReviewed(c, s));
  return un.length
    ? ` Not yet reviewed: ${un.map(s => (s === 'ledgers' ? 'GST ledgers' : s[0].toUpperCase() + s.slice(1))).join(', ')}.`
    : '';
}
export const annualSection: Section<AnnualInputs, AnnualResult> = {
  id: 'annual',
  title: 'Annual return',
  needs(c) {
    const out: Need[] = [];
    for (const [kind, where] of [
      ['GSTR-2B', 'GST portal: Returns > GSTR-2B > Download JSON, one file per month'],
      ['GSTR-1', 'GST portal: Returns > GSTR-1 > Download JSON, one file per month'],
    ] as const) {
      const have = new Set(
        c.files.filter(f => f.source === 'portal' && f.kind === kind && f.status === 'confirmed').flatMap(f => f.periods),
      );
      const months = monthsOf(c.client.fy).filter(m => !have.has(`${m.slice(5)}${m.slice(0, 4)}`));
      if (months.length) out.push({ what: kind, where, months });
    }
    for (const [slot, what] of [
      [PURCHASE_SLOT, 'Purchase register'],
      [SALES_SLOT, 'Sales register'],
    ] as const)
      if (!c.files.some(f => f.source === slot && f.status === 'confirmed'))
        out.push({ what, where: 'Your accounts software: export it for the year' });
    return out;
  },
  inputs(c, parsed) {
    const p = parsed as AnnualParsed;
    const decisions = { purchases: toEngineDecisions(c, 'purchases'), sales: toEngineDecisions(c, 'sales') };
    const match = (c.setup.matching.annual as MatchOptions | undefined) ?? DEFAULT_MATCH;
    const extra = { match, keywords: DEFAULT_KW, decisions, wpTol: defaults('annual').wpTol, reversals: reversalsFor(c) };
    return {
      // what the result depends on: the files and registers by content, the decisions that count, the settings
      key: {
        fy: c.client.fy,
        gstin: c.client.gstin,
        name: c.client.name,
        files: p.files.map(f => f.hash),
        decisions: [...decisionsOf(c, 'purchases'), ...decisionsOf(c, 'sales')].map(d => [d.section, d.kind, d.key, d.value]),
        match,
        reversals: reversalsFor(c) ?? null,
        customerList: p.customerList ?? null,
      },
      revenue: p.g1
        ? {
            fy: c.client.fy,
            match: (c.setup.matching.annual as MatchOptions | undefined) ?? DEFAULT_MATCH,
            decisions: decisions.sales,
            revenue: {
              rows: p.sales as never,
              g1: p.g1,
              threeB: p.threeB ?? [],
              user: userOf(c),
              customers: {
                list: p.customerList ?? [],
                rules: { ...DEFAULT_CUST },
                chosen: Object.fromEntries(decisionsOf(c, 'sales', 'customer-match').map(d => [d.key, String(d.value ?? '')])),
              },
            },
          }
        : undefined,
      template: p.template,
      files: p.files,
      fy: c.client.fy,
      gstin: c.client.gstin,
      legalName: c.client.name,
      sales: p.sales,
      purchases: p.purchases,
      extra,
    };
  },
  derive: deriveAnnual,
  status(r, c, stale) {
    const needs = annualSection.needs(c);
    if (needs.length) return { state: 'missing-files', text: `Missing: ${needs.map(n => n.what).join(', ')}` };
    if (!r) return { state: 'not-run', text: 'Not run yet' };
    if (stale) return { state: 'out-of-date', text: 'Out of date: files or decisions changed since the last run' };
    const open = annualExceptions(r).reduce((a, e) => a + e.count, 0);
    // the return is worked from the other sections: say so when they have not been reviewed (a warning, not a block)
    const upstream = upstreamNote(c);
    if (isReviewed(c, 'annual')) return { state: 'reviewed', text: `Reviewed.${upstream}` };
    return open
      ? { state: 'has-exceptions', text: `${open} check(s) and review line(s) on the GSTR-9 workbook.${upstream}` }
      : { state: 'ready-for-review', text: `Ready for review.${upstream}` };
  },
  summary: annualSummary,
  exceptions: annualExceptions,
  items: annualItems,
  reports: [
    { id: 'gstr9-workbook', label: 'GSTR-9 workbook', format: 'xlsx' },
    { id: 'gstr9-json', label: 'GSTR-9 upload JSON (from the workbook saved in Excel)', format: 'json' },
  ],
};
export { annualHash };
