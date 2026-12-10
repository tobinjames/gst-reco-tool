// The Revenue reconciliation workbook built from the case: the same builder the Revenue tab uses, fed by the statements the Sales
// section worked out (so the case's reasons, B2CS months, categories and customer choices are in it).
import type { Case } from '../../case/types';
import { DEFAULT_MATCH } from '../../engine/purchases/recon';
import type { SalesInputs, SalesResult } from '../../engine/sales/section';
import { revenueWorkbook, type RevMeta } from '../../reports/revworkbook';
import { DEFAULT_CUST, defaults, describe } from '../settings';

export interface RevenueExtras {
  files: { name: string; kind: string; note: string }[];
  /** "dd-mm-yyyy hh:mm" */
  builtAt: string;
}
export async function revenueWorkbookFromCase(
  c: Case,
  inp: SalesInputs,
  r: SalesResult,
  x: RevenueExtras,
): Promise<{ bytes: Uint8Array; name: string }> {
  const st = r.statement;
  const rv = inp.revenue;
  if (!st || !rv) throw new Error('The revenue workbook needs the sales register and the GSTR-1 files.');
  const meta: RevMeta = {
    gstin: c.client.gstin,
    legalName: c.client.name,
    fy: c.client.fy,
    source: r.gl ? 'Day book / GL dump (revenue ledgers)' : 'Sales register',
    files: x.files,
    audit: [],
    notes: [],
    builtAt: x.builtAt,
    g1: rv.g1,
    threeB: rv.threeB,
    bookRows: r.booksUsed ?? rv.rows,
    ledgers: r.gl?.ledgers.map(l => ({ ...l, cls: l.cls ?? l.guess ?? null })),
    settings: describe('revenue', { ...defaults('revenue'), match: DEFAULT_MATCH, cust: DEFAULT_CUST }),
  };
  return { bytes: await revenueWorkbook(st, meta), name: `Revenue_Reco_${c.client.gstin}_${c.client.fy}.xlsx` };
}
