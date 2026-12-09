import type { AnnualInputs, AnnualResult } from '../../engine/annual/section';
import type { SectionDef } from '../section-view';
import { annualSection } from './section';

export const annualDef: SectionDef<AnnualInputs, AnnualResult> = {
  id: 'annual',
  section: annualSection,
  subtitle: 'GSTR-9 from the other sections of this case',
  actions: [],
  keyKinds: [],
  tools: [
    { id: 'json', label: 'Make the GSTR-9 upload JSON: drop the workbook after opening and saving it in Excel', accept: '.xlsx' },
  ],
  downloads: (c, r) => [
    { label: 'Download the GSTR-9 workbook', name: `GSTR9_${c.client.gstin}_${c.client.fy}.xlsx`, bytes: r.bytes },
  ],
};
