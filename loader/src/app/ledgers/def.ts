import type { LedgersInputs, LedgersResult } from '../../engine/ledgers/section';
import type { SectionDef } from '../section-view';
import { ledgersSection } from './section';

export const ledgersDef: SectionDef<LedgersInputs, LedgersResult> = {
  id: 'ledgers',
  section: ledgersSection,
  subtitle: 'portal ledgers against the books',
  // moving a line or changing an account's type is done on the old GST ledger flow page for now
  actions: [],
  keyKinds: [],
};
