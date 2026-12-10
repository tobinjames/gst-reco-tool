// The GST ledger flow workbook built from the case: the same builders the GST ledger flow tab uses (flow engine, year bridge, ITC
// three-way against 2B, links), fed by the Ledgers section's inputs, which carry the case's account types and line changes.
import { DEFAULT_MATCH } from '../../engine/purchases/recon';
import { run } from '../../engine/ledgers/engine';
import { itcThreeWay } from '../../engine/ledgers/itc3';
import { buildLinks } from '../../engine/ledgers/links';
import type { LedgersInputs } from '../../engine/ledgers/section';
import { yearRecon } from '../../engine/ledgers/year';
import { flowWorkbook } from '../../reports/flowworkbook';
import type { Case } from '../../case/types';
import { defaults, describe } from '../settings';

export interface FlowExtras {
  /** RAW_2B rows (the layout process2b gives), when the case has GSTR-2B: adds the ITC three-way and the links to returns */
  raw2b?: unknown[][];
  /** the files that were read, for the Inputs sheet */
  files: { name: string; kind: string; note: string }[];
  /** "dd-mm-yyyy hh:mm" */
  builtAt: string;
}
export async function flowWorkbookFromCase(
  c: Case,
  inp: LedgersInputs,
  x: FlowExtras,
): Promise<{ bytes: Uint8Array; name: string }> {
  const res = run(inp);
  const raw2b = (x.raw2b ?? []) as Parameters<typeof itcThreeWay>[2];
  const year = yearRecon(res, inp, { has2b: raw2b.length > 0, journalEdits: { edits: {}, manual: [] } });
  const itc = raw2b.length ? itcThreeWay(res, inp, raw2b, undefined, DEFAULT_MATCH) : null;
  const lk = buildLinks(res, inp, { itc, g1: null, salesReg: null, purReg: null });
  const bytes = await flowWorkbook(res, {
    gstin: c.client.gstin,
    legalName: c.client.name,
    fy: c.client.fy,
    from: inp.from,
    to: inp.to,
    builtAt: x.builtAt,
    audit: [],
    notes: [],
    year,
    itc,
    links: lk.byId,
    tie: lk.tie,
    settings: describe('flow', defaults('flow')),
    files: x.files,
  });
  return { bytes, name: `GST_Flow_${c.client.gstin}_${c.client.fy}.xlsx` };
}
