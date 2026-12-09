import type { SectionDef } from '../section-view';
import type { PurchasesInputs, PurchasesResult } from '../../engine/purchases/section';
import { suppliersPanel } from './panels';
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
  panels: suppliersPanel,
  keyKinds: ['keep-apart', 'ineligible', 'blocked', 'rcm', 'category', 'match'],
};
