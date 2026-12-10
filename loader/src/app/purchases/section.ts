// Purchases bound to the section contract: what it needs from the case, its inputs, and its status line.
// The calculation, summary, exceptions and items are the pure functions in engine/purchases/section.ts.
import { purchasesFromGl, type LedgerInfo } from '../../engine/books/glpurchases';
import type { BookFile } from '../../engine/ledgers/types';
import { GL_SLOT, glCtlOf, sourceOf } from './ledger';
import type { RegPreview } from '../../engine/parse/regrows';
import { matchSettings } from '../matching';
import { isReviewed } from '../../case/commands';
import { decisionsOf, toEngineDecisions } from '../../case/decisions';
import { applyAliases } from '../../engine/purchases/suppliers';
import type { Section } from '../../case/section';
import type { ReconRow } from '../../engine/purchases/recon';
import {
  derivePurchases,
  purchasesExceptions,
  purchasesItems,
  purchasesSummary,
  type PurchasesInputs,
  type PurchasesResult,
} from '../../engine/purchases/section';
import type { Need } from '../../types/section';
import { monthsOf as fyMonths } from '../../engine/ledgers/types';

/** the parsed file contents the section reads; the app (or a test) supplies them */
export interface PurchasesParsed {
  bookRows: ReconRow[];
  rows2b: ReconRow[];
  /** the register files as read (for the mapping screen) and how many GSTR-2B files went in */
  registers?: RegPreview[];
  twoBFiles?: number;
  /** ledger dumps and the ledger master (chart of accounts), for purchases built from a dump */
  glBooks?: BookFile[];
  master?: LedgerInfo[];
}
export const BOOKS_SLOT = 'purchase-register';

export const purchasesSection: Section<PurchasesInputs, PurchasesResult> = {
  id: 'purchases',
  title: 'Purchases',
  needs(c) {
    const have = new Set(c.files.filter(f => f.source === 'portal' && f.status === 'confirmed').flatMap(f => f.periods));
    const months = fyMonths(c.client.fy).filter(m => !have.has(`${m.slice(5)}${m.slice(0, 4)}`));
    const out: Need[] = [];
    if (months.length)
      out.push({ what: 'GSTR-2B', where: 'GST portal: Returns > GSTR-2B > Download JSON, one file per month', months });
    if (sourceOf(c) === 'ledger') {
      if (!c.files.some(f => f.source === GL_SLOT && f.status === 'confirmed'))
        out.push({
          what: 'Ledger / GL dump',
          where:
            'Your accounts software: export all ledgers with their vouchers for the year (and your chart of accounts, slot Chart of accounts)',
        });
    } else if (!c.files.some(f => f.source === BOOKS_SLOT && f.status === 'confirmed'))
      out.push({ what: 'Purchase register', where: 'Your accounts software: export the purchase register for the year' });
    return out;
  },
  inputs(c, parsed) {
    const p = parsed as PurchasesParsed;
    // confirmed supplier names fill the GSTIN into a copy of the books rows (the loaded rows stay as they were)
    const aliases = new Map<string, string>();
    for (const d of decisionsOf(c, 'purchases', 'supplier-alias')) aliases.set(d.key, String(d.value ?? ''));
    const confirmed = new Map([...aliases].filter(([, g]) => g));
    // no register: the purchase invoices are built from the ledger dump
    const gl =
      sourceOf(c) === 'ledger' && p.glBooks?.length
        ? purchasesFromGl(p.glBooks, c.client.fy, p.master ?? [], undefined, glCtlOf(c, p.glBooks, p.master ?? []))
        : undefined;
    const base = gl ? gl.rows : p.bookRows;
    let bookRows = base;
    if (confirmed.size) {
      bookRows = base.map(r => r.slice());
      applyAliases(bookRows, confirmed);
    }
    return {
      fy: c.client.fy,
      bookRows,
      rawBookRows: confirmed.size ? base : undefined,
      gl,
      aliases,
      nameMin: matchSettings(c, 'itc').supNameMin / 100,
      rows2b: p.rows2b,
      match: matchSettings(c, 'itc').match,
      keywords: matchSettings(c, 'itc').kw,
      decisions: toEngineDecisions(c, 'purchases'),
      remarks: new Map(),
    };
  },
  derive: derivePurchases,
  status(r, c, stale, month) {
    const needs = purchasesSection.needs(c).filter(n => !n.months || !month || n.months.includes(month));
    if (needs.length) return { state: 'missing-files', text: `Missing: ${needs.map(n => n.what).join(', ')}` };
    if (!r) return { state: 'not-run', text: 'Not run yet' };
    if (stale) return { state: 'out-of-date', text: 'Out of date: files or decisions changed since the last run' };
    const open = purchasesExceptions(r, month).reduce((a, e) => a + e.count, 0);
    if (isReviewed(c, 'purchases', month)) return { state: 'reviewed', text: 'Reviewed' };
    return open
      ? { state: 'has-exceptions', text: `${open} item(s) need a look` }
      : { state: 'ready-for-review', text: 'Ready for review' };
  },
  summary: purchasesSummary,
  exceptions: purchasesExceptions,
  items: purchasesItems,
  reports: [{ id: 'itc-workbook', label: 'ITC reconciliation workbook', format: 'xlsx' }],
};
