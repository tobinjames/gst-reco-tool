// Zoho Books exports (Bills, Expenses) → purchase register mapping.
// Zoho writes one row per item line, with the tax already split into CGST / SGST / IGST columns, but a few things the reco needs are
// not in a column of their own: expenses keep the amount tax-inclusive, reverse-charge tax has no CGST / SGST / IGST amount, and the
// invoice no. of an expense is "Reference#" (or Zoho's own Entry Number). Those are worked out here into extra columns added at the
// right of the sheet (headed "[JJ] …"), and the field mapping is pre-filled from the real Zoho column names.
import { Mapping } from './register';

const clean = (s: any) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\s_.]+/g, ' ')
    .replace(/[()₹]/g, '')
    .trim();
const AUTO = '[JJ] ';
/** the header text of the columns this module adds (they are left out of the saved-mapping signature, so old mappings still match) */
export const isAutoHeader = (h: any) => String(h ?? '').startsWith(AUTO);
export const stripAuto = (hdr: any[]) => hdr.filter(h => !isAutoHeader(h));

export type ZohoKind = 'bill' | 'expense';
/** Is this header row a Zoho Books Bills or Expenses export? */
export function zohoKind(hdr: any[]): ZohoKind | null {
  const H = new Set(hdr.map(clean));
  if (!H.has('gst treatment') || !H.has('itc eligibility') || !H.has('source of supply')) return null;
  if (H.has('bill number') && H.has('bill date') && H.has('item total')) return 'bill';
  if (H.has('expense date') && H.has('expense amount') && H.has('paid through')) return 'expense';
  return null;
}

const n = (v: any) => {
  const x = parseFloat(String(v ?? '').replace(/,/g, ''));
  return isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface ZohoPrep {
  kind: ZohoKind;
  /** rows with the extra columns on the right (the header row first, as in the sheet) */
  rows: any[][];
  /** what to pre-fill in the column mapping */
  map: Mapping;
}

/** Add the worked-out columns to a Zoho Bills / Expenses sheet and say how to map it. Returns null for any other sheet. */
export function zohoPrepare(rows: any[][], header: number): ZohoPrep | null {
  const hdr = rows[header] || [];
  if (hdr.some(isAutoHeader)) return null;
  const kind = zohoKind(hdr);
  if (!kind) return null;
  const idx = (...names: string[]) => {
    const H = hdr.map(clean);
    for (const nm of names) {
      const i = H.indexOf(nm);
      if (i >= 0) return i;
    }
    return -1;
  };
  const c = {
    treat: idx('gst treatment'),
    supply: idx('supply type'),
    itype: idx(kind === 'bill' ? 'item type' : 'expense type'),
    rcName: idx('reverse charge tax name'),
    rcRate: idx('reverse charge tax rate'),
    src: idx('source of supply'),
    dst: idx('destination of supply'),
    gstin: idx('gst identification number gstin', 'gst identification number'),
    taxAmt: idx('tax amount'),
    incl: idx('is inclusive tax'),
    exp: idx('expense amount'),
    item: idx('item total'),
    ref: idx('reference#'),
    entry: idx('entry number'),
    cgst: idx('cgst'),
    sgst: idx('sgst'),
    igst: idx('igst'),
  };
  const g = (r: any[], i: number) => (i >= 0 ? r[i] : '');
  const added = [
    'Supply type',
    'Taxable value',
    'Invoice no.',
    'CGST on reverse charge',
    'SGST on reverse charge',
    'IGST on reverse charge',
  ];
  const out = rows.map((r, ri) => {
    if (ri < header) return r;
    if (ri === header) return [...r, ...added.map(a => AUTO + a)];
    if (!r || !r.some(v => v !== '' && v != null)) return r;
    const treat = String(g(r, c.treat)).toLowerCase();
    const isService = /service/.test(String(g(r, c.itype)).toLowerCase());
    const rc = !!String(g(r, c.rcName)).trim() || n(g(r, c.rcRate)) > 0;
    const regular = n(g(r, c.cgst)) + n(g(r, c.sgst)) + n(g(r, c.igst));
    // supply type: the words the loader's purchase type reader understands
    let stype = '';
    if (rc && !regular) stype = 'reverse charge';
    else if (/overseas/.test(treat)) stype = isService ? 'import of services' : 'import of goods';
    else if (/sez|special economic/.test(treat)) stype = 'sez';
    // taxable value: bills carry it as Item Total; an expense's Expense Amount is the total invoice value, so tax is taken out of it
    let taxable = c.item >= 0 ? n(g(r, c.item)) : n(g(r, c.exp));
    if (kind === 'expense') taxable = r2(taxable - n(g(r, c.taxAmt)));
    // invoice no.: the supplier's number; for an expense Zoho's own entry number when it has none; non-GST expenses are left out
    let no = '';
    if (kind === 'bill') no = String(g(r, idx('bill number')) ?? '').trim();
    else if (!(treat === 'out_of_scope' && !regular && !rc)) no = String(g(r, c.ref) || g(r, c.entry) || '').trim();
    // reverse-charge tax has no amount column in Zoho: rate × value, CGST + SGST within the state, else IGST
    let rcC = '',
      rcS = '',
      rcI = '';
    if (rc && !regular) {
      const tax = r2((taxable * n(g(r, c.rcRate))) / 100);
      const same = String(g(r, c.src)).trim().toUpperCase() === String(g(r, c.dst)).trim().toUpperCase();
      if (same) {
        rcC = String(r2(tax / 2));
        rcS = String(r2(tax - r2(tax / 2)));
      } else rcI = String(tax);
    }
    return [...r, stype, taxable, no, rcC, rcS, rcI];
  });
  const w = hdr.length;
  const map: Mapping = {};
  const set = (id: string, ...i: number[]) => {
    const ok = i.filter(x => x >= 0);
    if (ok.length) map[id] = ok.length === 1 ? ok[0] : ok;
  };
  set('date', idx('bill date', 'expense date'));
  set('no', w + 2);
  set('party', idx('vendor name', 'vendor'));
  set('gstin', c.gstin);
  set('stype', w);
  set('itctype', c.itype);
  set('status', idx('itc eligibility'));
  set('hsn', idx('hsn/sac'));
  set('uqc', idx('usage unit'));
  set('qty', idx('quantity'));
  set('rate', idx('tax percentage'));
  set('taxable', w + 1);
  set('cgst', c.cgst, w + 3);
  set('sgst', c.sgst, w + 4);
  set('igst', c.igst, w + 5);
  set('cess', idx('cess'));
  // the invoice value (check only): an expense's Expense Amount is the total, not the taxable value
  if (kind === 'expense') set('gross', c.exp);
  return { kind, rows: out, map };
}
