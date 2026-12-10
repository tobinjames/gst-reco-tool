import type { SectionDef } from '../section-view';
import type { PurchasesInputs, PurchasesResult } from '../../engine/purchases/section';
import { suppliersPanel } from './panels';
import { ledgerPanel } from './ledger';
import { summaryPanel } from './summary';
import { suppliersTabHtml } from './suppliers-tab';
import { bulkCategoryHtml, invoiceFiltersHtml, invoiceKeep } from './filters';
import { purchasesSection } from './section';

export const purchasesDef: SectionDef<PurchasesInputs, PurchasesResult> = {
  id: 'purchases',
  section: purchasesSection,
  subtitle: 'GSTR-2B against the purchase register',
  actions: [
    { kind: 'keep-apart', label: 'Keep apart (never match)' },
    { kind: 'ineligible', label: 'Mark ITC ineligible' },
    { kind: 'blocked', label: 'Mark ITC blocked u/s 17(5)' },
    { kind: 'rcm', label: 'Mark as reverse charge' },
    { kind: 'keep-apart', label: 'Release (allow matching again)', bulkOnly: true, value: null },
    { kind: 'category', label: 'Set GSTR-9 category…', bulkOnly: true, value: 'choose' },
    { kind: 'category', label: 'Clear GSTR-9 category', bulkOnly: true, value: null },
  ],
  filters: { html: invoiceFiltersHtml, keep: invoiceKeep, bulk: bulkCategoryHtml },
  tabs: [
    { id: 'overview', label: 'Overview' },
    { id: 'summary', label: 'Summary' },
    { id: 'suppliers', label: 'Suppliers' },
    { id: 'invoices', label: 'Invoices' },
    { id: 'data', label: 'Data & mapping' },
    { id: 'rules', label: 'Match settings' },
  ],
  tabPanel: (tab, c, r, ui) =>
    tab === 'summary'
      ? summaryPanel(r, ui.month)
      : tab === 'suppliers'
        ? suppliersTabHtml(c, r, ui) + suppliersPanel(c, r)
        : tab === 'data'
          ? ledgerPanel(c, r)
          : '',
  pairing: { books: ['In books, not in 2B'], other: ['In 2B, not in books'] },
  keyKinds: ['keep-apart', 'ineligible', 'blocked', 'rcm', 'category', 'match'],
};
