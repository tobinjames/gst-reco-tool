// A first look at the two sides before any matching: what the purchase books and GSTR-2B each hold in taxable value and tax, the
// difference, and the same split by supplier and (when the books were built from a ledger dump) by ledger account.
// Pure: rows in (the Books_Purchase and RAW_2B layouts the matching reads), numbers out.
import type { GlPurchases } from '../books/glpurchases';
import { alnumKey, r2 } from '../../lib/util';
import type { ReconRow } from './recon';

export interface Amounts {
  docs: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
}
export const zero = (): Amounts => ({ docs: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 });
const add = (a: Amounts, x: Partial<Amounts>) => {
  a.docs += x.docs ?? 1;
  a.taxable = r2(a.taxable + (x.taxable ?? 0));
  a.cgst = r2(a.cgst + (x.cgst ?? 0));
  a.sgst = r2(a.sgst + (x.sgst ?? 0));
  a.igst = r2(a.igst + (x.igst ?? 0));
  a.cess = r2(a.cess + (x.cess ?? 0));
};
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** the figures of a books row (Books_Purchase layout: taxable 12, CGST 13, SGST 14, IGST 15, cess 16) */
const books = (r: ReconRow): Partial<Amounts> => ({
  taxable: n(r[12]),
  cgst: n(r[13]),
  sgst: n(r[14]),
  igst: n(r[15]),
  cess: n(r[16]),
});
/** the figures of a 2B row (RAW_2B layout: taxable 1, CGST 2, SGST 3, IGST 4, cess 5) */
const twoB = (r: ReconRow): Partial<Amounts> => ({
  taxable: n(r[1]),
  cgst: n(r[2]),
  sgst: n(r[3]),
  igst: n(r[4]),
  cess: n(r[5]),
});
/** YYYY-MM of a books date (dd-mm-yyyy) or a 2B period (mmyyyy) */
const monthOfBooks = (d: unknown) =>
  /^\d{2}-\d{2}-\d{4}$/.test(String(d)) ? `${String(d).slice(6)}-${String(d).slice(3, 5)}` : '';
const monthOf2b = (p: unknown) => (/^\d{6}$/.test(String(p)) ? `${String(p).slice(2)}-${String(p).slice(0, 2)}` : '');

export type Join = 'GSTIN' | 'Name' | 'Books only' | '2B only';
export interface SupplierLine {
  key: string;
  gstin: string;
  name: string;
  books: Amounts;
  twoB: Amounts;
  /** how the two sides were put together: by GSTIN, by name (no GSTIN on one side), or only one side has the supplier */
  join: Join;
  /** books minus 2B */
  diff: Amounts;
}
export interface LedgerLine {
  account: string;
  vouchers: number;
  taxable: number;
  /** the voucher's tax shared by this account's part of the voucher's cost */
  tax: number;
}
export interface Summary {
  books: Amounts;
  twoB: Amounts;
  diff: Amounts;
  suppliers: SupplierLine[];
  /** only when the books were built from a ledger dump */
  ledgers?: LedgerLine[];
  months: string[];
}
const minus = (a: Amounts, b: Amounts): Amounts => ({
  docs: a.docs - b.docs,
  taxable: r2(a.taxable - b.taxable),
  cgst: r2(a.cgst - b.cgst),
  sgst: r2(a.sgst - b.sgst),
  igst: r2(a.igst - b.igst),
  cess: r2(a.cess - b.cess),
});
export function summarise(bookRows: ReconRow[], rows2b: ReconRow[], opts: { month?: string; gl?: GlPurchases } = {}): Summary {
  const inMonth = (m: string) => !opts.month || m === opts.month;
  const months = new Set<string>();
  const sup = new Map<string, SupplierLine>();
  const get = (gstin: string, name: string) => {
    const key = gstin || `name:${alnumKey(name)}`;
    let s = sup.get(key);
    if (!s) sup.set(key, (s = { key, gstin, name, books: zero(), twoB: zero(), join: 'Books only', diff: zero() }));
    if (!s.name && name) s.name = name;
    return s;
  };
  const totals = { books: zero(), twoB: zero() };
  for (const r of bookRows) {
    const m = monthOfBooks(r[0]);
    if (m) months.add(m);
    if (!inMonth(m)) continue;
    add(totals.books, books(r));
    add(get(String(r[3] ?? ''), String(r[2] ?? '')).books, books(r));
  }
  for (const r of rows2b) {
    const m = monthOf2b(r[8]);
    if (m) months.add(m);
    if (!inMonth(m)) continue;
    add(totals.twoB, twoB(r));
    add(get(String(r[10] ?? ''), String(r[11] ?? '')).twoB, twoB(r));
  }
  // a books supplier without GSTIN and a 2B supplier of the same name are the same supplier
  const byName = new Map<string, SupplierLine>();
  for (const s of sup.values()) if (s.gstin && s.name) byName.set(alnumKey(s.name), s);
  for (const s of [...sup.values()]) {
    if (s.gstin || !s.name) continue;
    const t = byName.get(alnumKey(s.name));
    if (!t) continue;
    for (const k of ['books', 'twoB'] as const)
      for (const f of ['docs', 'taxable', 'cgst', 'sgst', 'igst', 'cess'] as const) t[k][f] = r2(t[k][f] + s[k][f]);
    sup.delete(s.key);
  }
  const suppliers = [...sup.values()].map(s => {
    const both = s.books.docs > 0 && s.twoB.docs > 0;
    return {
      ...s,
      join: (both ? (s.gstin ? 'GSTIN' : 'Name') : s.books.docs ? 'Books only' : '2B only') as Join,
      diff: minus(s.books, s.twoB),
    };
  });
  suppliers.sort(
    (a, b) =>
      Math.abs(b.diff.taxable) +
        Math.abs(b.diff.igst + b.diff.cgst + b.diff.sgst) -
        (Math.abs(a.diff.taxable) + Math.abs(a.diff.igst + a.diff.cgst + a.diff.sgst)) || a.name.localeCompare(b.name),
  );
  let ledgers: LedgerLine[] | undefined;
  if (opts.gl) {
    const by = new Map<string, LedgerLine>();
    for (const v of opts.gl.list) {
      if (v.outcome !== 'invoice' && v.outcome !== 'debit') continue;
      if (!inMonth(monthOfBooks(v.date))) continue;
      const cost = v.costs.reduce((a, c) => a + c.amount, 0);
      for (const c of v.costs) {
        const l = by.get(c.account) ?? by.set(c.account, { account: c.account, vouchers: 0, taxable: 0, tax: 0 }).get(c.account)!;
        l.vouchers++;
        l.taxable = r2(l.taxable + c.amount);
        l.tax = r2(l.tax + (cost ? (v.tax * c.amount) / cost : 0));
      }
    }
    ledgers = [...by.values()].sort((a, b) => Math.abs(b.taxable) - Math.abs(a.taxable));
  }
  return {
    books: totals.books,
    twoB: totals.twoB,
    diff: minus(totals.books, totals.twoB),
    suppliers,
    ledgers,
    months: [...months].sort(),
  };
}
