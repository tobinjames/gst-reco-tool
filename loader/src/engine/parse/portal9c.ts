// A filed GSTR-9C JSON (GSTN offline tool: gstr9cdata.audited_data). Only what the Reviewer checks need is read: Table 12 (ITC), so
// that 12B of this year can be compared with 12C of last year. Rows go to PY_GSTR9 under keys 9C-12A .. 9C-12F (value in the first column).
import { RawRow, n, r2 } from '../../lib/util';

type J9C = { gstr9cdata?: { audited_data?: { gstin?: string; fp?: string; table12?: Record<string, unknown> } } };

export function isGstr9c(j: unknown) {
  return !!(j as J9C)?.gstr9cdata?.audited_data?.gstin;
}

const T12: [string, string][] = [
  ['9C-12A', 'itc_avail'],
  ['9C-12B', 'itc_book_earl'],
  ['9C-12C', 'itc_book_curr'],
  ['9C-12D', 'itc_avail_audited'],
  ['9C-12E', 'itc_claim'],
  ['9C-12F', 'unrec_itc'],
];

export function processGstr9c(j: unknown): { rows: RawRow[]; gstin: string; fy: string } {
  const a = (j as J9C)?.gstr9cdata?.audited_data ?? {};
  const t12: Record<string, unknown> = a.table12 ?? {};
  const rows: RawRow[] = [];
  for (const [key, f] of T12)
    if (t12[f] !== undefined && t12[f] !== null)
      rows.push({ key, amt: [r2(n(t12[f] as number)), 0, 0, 0, 0], info: [`table12.${f}`, 'GSTR-9C filed'] });
  const fp = String(a.fp || '');
  const fy = fp.length === 6 ? `${+fp.slice(2) - 1}-${fp.slice(4)}` : '';
  return { rows, gstin: String(a.gstin || ''), fy };
}
