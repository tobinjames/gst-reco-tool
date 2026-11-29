// Section code, supply type, return period and tax split of a sales row: the tool PROPOSES, the user confirms (an override
// is just a different Section Code in the row). All rules read the dated config.
import { Row, SECTION_CODES, SectionCode, gstinOk, periodOfDate, stateOk } from '../common';
import { B2CL_LIMIT } from '../config';

export const r2 = (x: number) => Math.round(x * 100) / 100;
export const num = (v: unknown) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')) || 0);
export const TAX_COLS = ['IGST', 'CGST', 'SGST/UTGST', 'Cess'] as const;

/** the supply type words registers use (see register.ts) mapped to section codes */
const FROM_TYPE: Record<string, SectionCode> = {
  'EXP-WP': 'exp_wp',
  'EXP-WOP': 'exp_wop',
  'SEZ-WP': 'sez_wp',
  'SEZ-WOP': 'sez_wop',
  DEEMED: 'deemed',
  ADVANCE: 'at',
  'ECO-9(5)': 'ecom_9_5',
  EXEMPT: 'exempt',
  NIL: 'nil',
  'NON-GST': 'nongst',
};

export interface Derived {
  code: SectionCode;
  why: string;
}

/** a GSTIN-shaped value: the customer is treated as registered (a wrong check digit is reported by validation, not hidden here) */
export const looksRegistered = (g: unknown) =>
  /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z1-9A-J][0-9A-Z]$/.test(String(g ?? '').toUpperCase());

/** propose the section code of a row. `hint` is the register's own supply type or an explicit section code, if any */
export function deriveSection(r: Row, hint = ''): Derived {
  const h = hint.trim();
  if ((SECTION_CODES as readonly string[]).includes(h.toLowerCase()))
    return { code: h.toLowerCase() as SectionCode, why: 'given in the register' };
  const dt = String(r['Doc Type'] ?? 'Invoice');
  const registered = looksRegistered(r['Party GSTIN']);
  if (dt === 'Credit note' || dt === 'Debit note')
    return registered
      ? { code: 'cdnr', why: `${dt.toLowerCase()} to a registered person` }
      : { code: 'cdnur', why: `${dt.toLowerCase()} to an unregistered person` };
  if (dt === 'Advance') return { code: 'at', why: 'advance received' };
  if (dt === 'Advance adjustment') return { code: 'txpd', why: 'advance adjusted against an invoice' };
  const up = h.toUpperCase();
  if (up in FROM_TYPE) return { code: FROM_TYPE[up], why: `register supply type "${h}"` };
  if (registered) return { code: 'b2b', why: 'customer has a GSTIN' };
  const inter = String(r['Supply Type']) === 'Inter';
  if (inter && num(r['Invoice Value']) > B2CL_LIMIT)
    return { code: 'b2cl', why: `inter-state to an unregistered person above ${B2CL_LIMIT}` };
  const tax = TAX_COLS.reduce((a, c) => a + num(r[c]), 0);
  if (!tax && num(r['Rate %']) === 0)
    return { code: 'nil', why: 'no tax and rate 0: nil rated (change to exempt or non-GST if that is what it is)' };
  return { code: 'b2cs', why: 'unregistered customer, small or intra-state' };
}

/** 'Intra' when the place of supply is the supplier's state; exports and SEZ are 'Inter' */
export function supplyType(supplierGstin: string, pos: string, code?: SectionCode | ''): 'Intra' | 'Inter' {
  if (code && ['exp_wp', 'exp_wop', 'sez_wp', 'sez_wop'].includes(code)) return 'Inter';
  const p = String(pos).slice(0, 2);
  return stateOk(p) && p !== supplierGstin.slice(0, 2) ? 'Inter' : 'Intra';
}

/** tax heads from taxable value and rate: IGST for inter-state, half CGST and half SGST otherwise */
export function splitTax(taxable: number, rate: number, supply: 'Intra' | 'Inter', cess = 0) {
  const tax = r2((taxable * rate) / 100);
  if (supply === 'Inter') return { IGST: tax, CGST: 0, 'SGST/UTGST': 0, Cess: cess };
  const half = r2(tax / 2);
  return { IGST: 0, CGST: half, 'SGST/UTGST': r2(tax - half), Cess: cess };
}

export const invoiceValue = (r: Row) => r2(num(r['Taxable Value']) + TAX_COLS.reduce((a, c) => a + num(r[c]), 0));

/** the return period proposed from the document date (the user can move the row to another period) */
export const proposePeriod = (iso: string, frequency: 'Monthly' | 'QRMP') => periodOfDate(iso, frequency);

/** dd-mm-yyyy (register.ts), yyyy-mm-dd or an Excel serial number to yyyy-mm-dd; '' when it is none of these */
export function isoDate(v: unknown): string {
  if (typeof v === 'number' && v > 20000 && v < 80000)
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  let m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}
