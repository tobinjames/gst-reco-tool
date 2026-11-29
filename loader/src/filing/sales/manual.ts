// Manual entry: one invoice at a time with one or more rate lines (small clients without a proper sales register).
// The same derivations and the same validation as an uploaded register; Source is "manual".
import { Row } from '../common';
import { FillContext, fillRows } from './fill';

export interface ManualLine {
  rate: number;
  taxable: number;
  hsn?: string;
  uqc?: string;
  qty?: number;
  cess?: number;
}
export interface ManualInvoice {
  docType?: 'Invoice' | 'Credit note' | 'Debit note' | 'Advance' | 'Advance adjustment';
  docNo: string;
  /** yyyy-mm-dd */
  docDate: string;
  partyName?: string;
  partyGstin?: string;
  /** place of supply state code; the supplier's own state when empty */
  pos?: string;
  /** section code, when the user decides it; otherwise it is proposed */
  section?: string;
  reverseCharge?: boolean;
  originalDocNo?: string;
  originalDocDate?: string;
  returnPeriod?: string;
  remarks?: string;
  lines: ManualLine[];
}

/** the Sales rows of a manually entered invoice (one row per rate line, tax worked out from the rate and the place of supply) */
export function manualRows(inv: ManualInvoice, ctx: FillContext, who: string, at: string): Row[] {
  const base = (l: ManualLine): Row => ({
    'Doc Type': inv.docType ?? 'Invoice',
    'Doc No': inv.docNo.trim(),
    'Doc Date': inv.docDate,
    'Party Name': inv.partyName ?? '',
    'Party GSTIN': (inv.partyGstin ?? '').trim().toUpperCase(),
    POS: inv.pos ?? '',
    'Reverse Charge': inv.reverseCharge ? 'Y' : 'N',
    'HSN/SAC': l.hsn ?? '',
    UQC: l.uqc ?? '',
    Qty: l.qty ?? 0,
    'Rate %': l.rate,
    'Taxable Value': l.taxable,
    Cess: l.cess ?? 0,
    ...(inv.section ? { 'Section Code': inv.section } : {}),
    ...(inv.originalDocNo ? { 'Original Doc No': inv.originalDocNo } : {}),
    ...(inv.originalDocDate ? { 'Original Doc Date': inv.originalDocDate } : {}),
    ...(inv.returnPeriod ? { 'Return Period': inv.returnPeriod } : {}),
    ...(inv.remarks ? { Remarks: inv.remarks } : {}),
    Source: 'manual',
    'Entered By': who,
    'Entered At': at,
  });
  return fillRows(inv.lines.map(base), ctx);
}
