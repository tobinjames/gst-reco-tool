import type { SectionDef } from '../section-view';
import type { PurchasesInputs, PurchasesResult } from '../../engine/purchases/section';
import { suppliersPanel } from './panels';
import { ledgerPanel } from './ledger';
import { summaryPanel } from './summary';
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
  ],
  panels: (c, r, ui) => summaryPanel(r, ui.month) + ledgerPanel(c, r) + suppliersPanel(c, r),
  pairing: { books: ['In books, not in 2B'], other: ['In 2B, not in books'] },
  keyKinds: ['keep-apart', 'ineligible', 'blocked', 'rcm', 'category', 'match'],
};
