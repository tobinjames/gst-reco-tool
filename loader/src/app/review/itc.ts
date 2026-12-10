// The ITC reconciliation workbook built from the case: the same builder the Input Reco tab uses, fed by the case's files,
// purchase register, matching settings and decisions. (Reversals typed on the old page have no screen in the new shell yet.)
import { reversalsFor } from '../purchases/reversals';
import { toEngineDecisions } from '../../case/decisions';
import type { Case } from '../../case/types';
import { buildItc, type ItcResult } from '../../engine/annual/build/itc';
import { DEFAULT_KW } from '../../engine/purchases/gstr9cat';
import { DEFAULT_MATCH, type MatchOptions } from '../../engine/purchases/recon';
import type { InFile } from '../../types/files';

export interface ItcInputs {
  files: InFile[];
  purchases: unknown[][];
}
export const ITC_KINDS = ['GSTR-2B'];
export async function buildItcFromCase(c: Case, inp: ItcInputs, template: Uint8Array): Promise<ItcResult> {
  return buildItc(
    template,
    inp.files.filter(f => f.kind !== 'Register' && f.kind !== 'Portal ledger' && f.kind !== 'Books ledger'),
    c.client.fy,
    {
      gstin: c.client.gstin,
      legalName: c.client.name,
      purchases: inp.purchases,
      match: (c.setup.matching.itc as MatchOptions | undefined) ?? DEFAULT_MATCH,
      keywords: DEFAULT_KW,
      decisions: { purchases: toEngineDecisions(c, 'purchases') },
      reversals: reversalsFor(c),
    },
  );
}
export const itcFileName = (c: Case, r: ItcResult) => {
  const p = r.periods;
  const label = !p.length ? c.client.fy : p.length === 1 ? p[0] : `${p[0]}-${p[p.length - 1]}`;
  return `ITC_Recon_${c.client.gstin}_${label}.xlsx`;
};
