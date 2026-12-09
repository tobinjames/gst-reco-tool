import type { SectionDef } from '../section-view';
import type { SalesInputs, SalesResult } from '../../engine/sales/section';
import { statementPanel } from './panels';
import { salesSection } from './section';

export const salesDef: SectionDef<SalesInputs, SalesResult> = {
  id: 'sales',
  section: salesSection,
  subtitle: 'the sales register against GSTR-1',
  actions: [{ kind: 'keep-apart', label: 'Keep apart (never match)' }],
  pairing: { books: ['In books, not in GSTR-1'], other: ['In GSTR-1, not in books'] },
  panels: statementPanel,
  keyKinds: ['keep-apart', 'match'],
};
