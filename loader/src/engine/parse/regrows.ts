// A purchase register file -> the Books_Purchase rows the matching reads, with the same automatic choices the old page makes
// (sheet, header row, column mapping, defaults). The new shell uses it so both give the same rows.
import {
  PURCHASE_FIELDS,
  SALES_FIELDS,
  detectHeader,
  fieldsOf,
  guessMappingFull,
  isMapped,
  normalise,
  pickRegister,
  readTable,
  type RegKind,
} from './register';
import type { ReconRow } from '../purchases/recon';

export interface RegisterRows {
  rows: ReconRow[];
  /** what was read, in words, for the Files screen */
  note: string;
  /** set when the columns could not be recognised: the person has to map them */
  problem?: string;
}
/** Books rows of a register file for the section that reads it. `as`: the slot the person chose, whatever the file looks like.
 *  For sales, the defaults are the ones the old page makes for the Annual return. */
export async function registerRows(name: string, bytes: Uint8Array, fy: string, as: RegKind): Promise<RegisterRows> {
  const sheets = await readTable(name, bytes);
  let { sheet, header, kind } = pickRegister(name, sheets);
  const rows = sheets[sheet].rows;
  if (kind !== as) {
    kind = as;
    header = detectHeader(rows, as === 'sales' ? SALES_FIELDS : PURCHASE_FIELDS);
  }
  const map = guessMappingFull(rows, header, fieldsOf(kind));
  const missing = fieldsOf(kind)
    .filter(x => x.required && !isMapped(map[x.id]))
    .map(x => x.label);
  if (missing.length) return { rows: [], note: '', problem: 'Columns not recognised: ' + missing.join(', ') };
  const defaults = {
    noGstinZeroTax: 'EXEMPT',
    itcType: 'Inputs',
    status: 'Availed',
    claimFy: fy,
    purNoGstin: kind === 'purchases' && isMapped(map.gstin) ? 'RCM-UNREG' : 'B2B',
  };
  const n = normalise(kind, rows, header, map, defaults, fy);
  return { rows: n.rows, note: `${n.stats.lines} line(s) from sheet "${sheets[sheet].name}"` };
}
export const purchaseRows = (name: string, bytes: Uint8Array, fy: string) => registerRows(name, bytes, fy, 'purchases');
export const salesRows = (name: string, bytes: Uint8Array, fy: string) => registerRows(name, bytes, fy, 'sales');
