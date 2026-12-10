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
  type FieldDef,
  type RegDefaults,
  type Mapping,
  type RegKind,
  type RegSheet,
  unusedAmountCols,
  colsOf,
} from './register';
import type { ReconRow } from '../purchases/recon';

export interface RegisterRows {
  rows: ReconRow[];
  /** what was read, in words, for the Files screen */
  note: string;
  /** set when the columns could not be recognised: the person has to map them */
  problem?: string;
}
/** what the person changed from the automatic reading of a register: all optional, anything missing stays automatic */
export interface RegSetup {
  sheet?: number;
  header?: number;
  map?: Mapping;
  /** ITC type, status, and what rows without a supplier GSTIN are (the old page's "Defaults" of a register) */
  defaults?: Partial<Pick<RegDefaults, 'itcType' | 'status' | 'purNoGstin' | 'noGstinZeroTax'>>;
}
const cell = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase();
/** the key a register's mapping is kept under: the kind and the header texts of the automatically picked sheet and header row,
 *  so a new export of the same report (same columns, other months) finds the mapping again */
export function registerSig(kind: RegKind, sheets: RegSheet[], as: RegKind = kind): string {
  const pick = pickRegister('', sheets);
  const rows = sheets[pick.sheet].rows;
  const header = pick.kind === as ? pick.header : detectHeader(rows, fieldsFor(as));
  return `${as}:${(rows[header] || []).map(cell).filter(Boolean).join('|')}`;
}
const fieldsFor = (k: RegKind): FieldDef[] => (k === 'sales' ? SALES_FIELDS : PURCHASE_FIELDS);

interface Resolved {
  sheets: RegSheet[];
  sheet: number;
  header: number;
  kind: RegKind;
  map: Mapping;
  rows: RegSheet['rows'];
}
function resolve(sheets: RegSheet[], name: string, as: RegKind, over: RegSetup | undefined): Resolved {
  let { sheet, header, kind } = pickRegister(name, sheets);
  if (over?.sheet != null && sheets[over.sheet]) {
    sheet = over.sheet;
    header = detectHeader(sheets[sheet].rows, fieldsFor(as));
  } else if (kind !== as) header = detectHeader(sheets[sheet].rows, fieldsFor(as));
  kind = as;
  if (over?.header != null && over.header >= 0) header = over.header;
  const rows = sheets[sheet].rows;
  const auto = guessMappingFull(rows, header, fieldsOf(kind));
  return { sheets, sheet, header, kind, map: { ...auto, ...(over?.map ?? {}) }, rows };
}
const defaultsOf = (r: Resolved, fy: string, over: RegSetup | undefined): RegDefaults => ({
  noGstinZeroTax: over?.defaults?.noGstinZeroTax || 'EXEMPT',
  itcType: over?.defaults?.itcType || 'Inputs',
  status: over?.defaults?.status || 'Availed',
  claimFy: fy,
  purNoGstin: over?.defaults?.purNoGstin || (r.kind === 'purchases' && isMapped(r.map.gstin) ? 'RCM-UNREG' : 'B2B'),
});
/** Books rows of a register file for the section that reads it. `as`: the slot the person chose, whatever the file looks like.
 *  For sales, the defaults are the ones the old page makes for the Annual return. `over`: what the person changed. */
export async function registerRows(
  name: string,
  bytes: Uint8Array,
  fy: string,
  as: RegKind,
  over?: RegSetup,
): Promise<RegisterRows> {
  const sheets = await readTable(name, bytes);
  const r = resolve(sheets, name, as, over);
  const missing = fieldsOf(r.kind)
    .filter(x => x.required && !isMapped(r.map[x.id]))
    .map(x => x.label);
  if (missing.length) return { rows: [], note: '', problem: 'Columns not recognised: ' + missing.join(', ') };
  const n = normalise(r.kind, r.rows, r.header, r.map, defaultsOf(r, fy, over), fy);
  return { rows: n.rows, note: `${n.stats.lines} line(s) from sheet "${sheets[r.sheet].name}"` };
}
export const purchaseRows = (name: string, bytes: Uint8Array, fy: string, over?: RegSetup) =>
  registerRows(name, bytes, fy, 'purchases', over);
export const salesRows = (name: string, bytes: Uint8Array, fy: string, over?: RegSetup) =>
  registerRows(name, bytes, fy, 'sales', over);

/** everything the mapping screen shows about a register file */
export interface RegPreview {
  name: string;
  /** what the file is: a register of purchases or sales, or a chart of accounts */
  kind: RegKind | 'chart';
  sig: string;
  sheets: string[];
  sheet: number;
  header: number;
  fields: { id: string; label: string; required: boolean; multi: boolean }[];
  map: Mapping;
  /** column headings (index = column) and, for each, the first few values */
  columns: { head: string; samples: string[] }[];
  /** required fields with no column */
  missing: string[];
  /** amount columns no field uses: often a ledger column that was missed */
  unused: number[];
  defaults: { itcType: string; status: string; purNoGstin: string };
  /** true when the person changed anything from the automatic reading */
  changed: boolean;
}
const colName = (j: number) => {
  let s = '',
    n = j;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
};
export async function registerPreview(
  name: string,
  bytes: Uint8Array,
  fy: string,
  as: RegKind,
  over?: RegSetup,
): Promise<RegPreview> {
  const sheets = await readTable(name, bytes);
  const r = resolve(sheets, name, as, over);
  const hdr = r.rows[r.header] || [];
  const width = Math.max(hdr.length, ...r.rows.slice(r.header + 1, r.header + 6).map(x => x?.length ?? 0));
  const columns = Array.from({ length: width }, (_, j) => ({
    head: String(hdr[j] ?? '').trim() || `(column ${colName(j)})`,
    samples: r.rows
      .slice(r.header + 1, r.header + 6)
      .map(x => String(x?.[j] ?? '').trim())
      .filter(Boolean)
      .slice(0, 3),
  }));
  const d = defaultsOf(r, fy, over);
  return {
    name,
    kind: as,
    sig: registerSig(as, sheets, as),
    sheets: sheets.map(x => x.name),
    sheet: r.sheet,
    header: r.header,
    fields: fieldsOf(r.kind).map(f => ({ id: f.id, label: f.label, required: !!f.required, multi: !!f.multi })),
    map: r.map,
    columns,
    missing: fieldsOf(r.kind)
      .filter(x => x.required && !isMapped(r.map[x.id]))
      .map(x => x.label),
    unused: unusedAmountCols(r.rows, r.header, r.map).filter(j => !colsOf(r.map.gross).includes(j)),
    defaults: { itcType: d.itcType, status: d.status, purNoGstin: d.purNoGstin },
    changed: !!over && Object.keys(over).length > 0,
  };
}
export const columnLetter = colName;
