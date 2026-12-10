import type { LedgersInputs, LedgersResult } from '../../engine/ledgers/section';
import type { SectionDef } from '../section-view';
import { linesPanel } from './panels';
import { ledgersSection } from './section';

export const ledgersDef: SectionDef<LedgersInputs, LedgersResult> = {
  id: 'ledgers',
  section: ledgersSection,
  subtitle: 'portal ledgers against the books',
  actions: [],
  panels: linesPanel,
  keyKinds: [],
};
