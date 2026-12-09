import type { SectionDef } from '../section-view';
import type { SalesInputs, SalesResult } from '../../engine/sales/section';
import { salesSection } from './section';

export const salesDef: SectionDef<SalesInputs, SalesResult> = {
  id: 'sales',
  section: salesSection,
  subtitle: 'the sales register against GSTR-1',
  actions: [{ kind: 'keep-apart', label: 'Keep apart (never match)' }],
  keyKinds: ['keep-apart', 'match'],
};
