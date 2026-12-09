// A purchase register file -> the Books_Purchase rows the matching reads, with the same automatic choices the old page makes
// (sheet, header row, column mapping, defaults). The new shell uses it so both give the same rows.
import {
  PURCHASE_FIELDS,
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
/** `asPurchases`: read it as a purchase register whatever it looks like (the person chose that slot) */
export async function purchaseRows(name: string, bytes: Uint8Array, fy: string, asPurchases = true): Promise<RegisterRows> {
  const sheets = await readTable(name, bytes);
  let { sheet, header, kind } = pickRegister(name, sheets);
  const rows = sheets[sheet].rows;
  if (asPurchases && kind !== 'purchases') {
    kind = 'purchases' as RegKind;
    header = detectHeader(rows, PURCHASE_FIELDS);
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
    purNoGstin: isMapped(map.gstin) ? 'RCM-UNREG' : 'B2B',
  };
  const n = normalise(kind, rows, header, map, defaults, fy);
  return { rows: n.rows, note: `${n.stats.lines} line(s) from sheet "${sheets[sheet].name}"` };
}
