// Purchase invoices from a GL dump, for clients with no purchase register.
// A voucher that debits an input-GST account (and is not a sales voucher) is one purchase invoice (or a debit note when the tax is credited):
// the supplier is the party ledger on the other side, the tax is the input-GST lines, the taxable value is the rest of the debit side.
// An optional ledger master (ledger, group, GSTIN) says which ledgers are suppliers and gives their GSTIN.
import { AccHead, AccType, BookFile, BookLine, Head } from './flow/types';
import { accountsOf, contraOf, guessAccount, headOfName, isGstName } from './flow/books';

export interface LedgerInfo {
  name: string;
  gstin: string;
  group: string;
}
export interface GlPurchases {
  rows: any[][];
  /** vouchers with input GST but no supplier (bank charges without a party, adjustments): not invoices */
  nonInvoice: { date: string; voucher: string; account: string; tax: number }[];
  /** invoices whose supplier has no GSTIN in the ledger master (matched to 2B by name) */
  noGstin: number;
  vouchers: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const norm = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** vouchers that never carry purchase ITC */
const NOT_PURCHASE = /\b(sales?|receipt|export|proforma|credit note|invoice - sales)\b/i;
/** ledger names that are not suppliers (tax, salary, TDS, refund accounts) when no ledger master says otherwise */
const NOT_SUPPLIER_NAME = /\b(salary|salaries|wages|payable|receivables?|refund|tds|tcs|provision|accrued|prepaid|suspense)\b/i;
const SUPPLIER_GROUP = /creditor|supplier|vendor|payable|sundry|accounts_payable/i;
const NOT_SUPPLIER_GROUP = /bank|cash|salary|salaries|staff|employee|loan|capital|duties|tax|tds|provision/i;

export function ledgerMasterMap(list: LedgerInfo[]) {
  const m = new Map<string, LedgerInfo>();
  for (const l of list) m.set(norm(l.name), l);
  return m;
}

/** the GST account mapping the GST ledger flow tab uses: the user's confirmed choices (saved per client), the rest guessed from the names */
export type AccMap = Record<string, { type: AccType; head: AccHead | '' }>;
export function effectiveAccMap(files: BookFile[], saved: AccMap = {}): AccMap {
  const out: AccMap = {};
  for (const a of accountsOf(files.filter(f => f.format !== 'ledger'))) {
    const s = saved[a.name];
    if (s) out[a.name] = s;
    else if (a.gst) out[a.name] = guessAccount(a.name);
  }
  return out;
}
/** the input-tax accounts of a mapping, with their tax head */
const inputHeads = (m: AccMap) =>
  new Map(
    Object.entries(m)
      .filter(([, v]) => v.type === 'input')
      .map(([k, v]) => [k, (v.head && v.head !== 'ALL' ? v.head : headOfName(k)) as Head | null] as const)
      .filter(([, h]) => !!h) as [string, Head][],
  );

export function purchasesFromGl(files: BookFile[], fy: string, master: LedgerInfo[] = [], accMap?: AccMap): GlPurchases {
  const inputs = inputHeads(accMap ?? effectiveAccMap(files));
  const isInput = (name: string): Head | null => inputs.get(name) ?? null;
  const mm = ledgerMasterMap(master);
  const out: GlPurchases = { rows: [], nonInvoice: [], noGstin: 0, vouchers: 0 };
  const byV = new Map<string, BookLine[]>();
  for (const f of files) {
    if (f.format === 'ledger') continue; // a single-ledger export has no other side
    for (const l of f.lines) {
      const k = `${f.name}|${l.vkey}`;
      (byV.get(k) || byV.set(k, []).get(k)!).push(l);
    }
  }
  const supplierRank = (acc: string, group: string): number => {
    const g = mm.get(norm(acc))?.group || group || '';
    if (g) {
      if (SUPPLIER_GROUP.test(g) && !NOT_SUPPLIER_GROUP.test(g.replace(/sundry creditors?/i, ''))) return 3;
      if (NOT_SUPPLIER_GROUP.test(g)) return 0;
    }
    if (isGstName(acc) || NOT_SUPPLIER_NAME.test(acc)) return 0;
    return contraOf(acc, group) === 'party' ? 2 : 0;
  };
  const used = new Set<string>();
  for (const ls of byV.values()) {
    const gst = ls.filter(l => isInput(l.account));
    if (!gst.length) continue;
    const l0 = gst[0];
    if (NOT_PURCHASE.test(l0.vchType)) continue;
    const tax: Record<Head, number> = { IGST: 0, CGST: 0, SGST: 0, CESS: 0 };
    for (const l of gst) tax[isInput(l.account) as Head] = r2(tax[isInput(l.account) as Head] + l.dr - l.cr);
    const net = r2(tax.IGST + tax.CGST + tax.SGST + tax.CESS);
    if (net === 0) continue;
    out.vouchers++;
    const sign = net > 0 ? 1 : -1;
    // the supplier: the party ledger credited for a purchase (debited for a debit note), the largest first
    const others = ls.filter(l => !isInput(l.account));
    const cand = others
      .filter(l => (sign > 0 ? l.cr > 0 : l.dr > 0))
      .map(l => ({ l, rank: supplierRank(l.account, l.accGroup) }))
      .filter(x => x.rank > 0)
      .sort((a, b) => b.rank - a.rank || (sign > 0 ? b.l.cr - a.l.cr : b.l.dr - a.l.dr))[0];
    // bank charges and the like: no party ledger, but the voucher names the party (the bank)
    const named = l0.party && !isInput(l0.party) && !isGstName(l0.party) && !NOT_SUPPLIER_NAME.test(l0.party) ? l0.party : '';
    const supplier = cand?.l.account || named;
    if (!supplier) {
      out.nonInvoice.push({
        date: l0.date,
        voucher: `${l0.vchType} ${l0.vchNo}`.trim(),
        account: [...new Set(gst.map(l => l.account))].join(', '),
        tax: net,
      });
      continue;
    }
    // taxable value: everything on the debit side (credit side for a debit note) other than the GST lines
    const side = others.reduce((a, l) => a + (sign > 0 ? l.dr : l.cr), 0);
    const taxable = r2(side) * sign;
    const info = mm.get(norm(supplier));
    if (!info?.gstin) out.noGstin++;
    // the invoice number: the supplier's, where the GL carries it, else the voucher no. (made unique: a Payment 10 and a Journal 10 are not one invoice)
    const nk = (x: string) =>
      x
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
        .replace(/^0+/, '');
    let ref = ls.find(l => l.ref)?.ref || l0.vchNo;
    if (used.has(nk(ref))) ref = `${l0.vchType} ${ref}`;
    for (let n = 2; used.has(nk(ref)); n++) ref = `${ref}#${n}`;
    used.add(nk(ref));
    out.rows.push([
      l0.date,
      ref,
      supplier,
      info?.gstin || '',
      'B2B',
      'Inputs',
      'Availed',
      fy,
      null,
      null,
      null,
      null,
      taxable,
      tax.CGST,
      tax.SGST,
      tax.IGST,
      tax.CESS,
    ]);
  }
  return out;
}

/** a ledger master (Tally: Ledger, Parent / Under, GSTIN/UIN; Zoho: Contact name, GSTIN): which ledgers are parties, and their GSTIN. null = not one */
export function parseLedgerMaster(rows: any[][]): LedgerInfo[] | null {
  const k = (v: any) =>
    String(v ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9/ ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const H = (rows[i] || []).map(k);
    const nm = H.findIndex(h =>
      /^(ledger( name)?|name|account( name)?|party( name)?|contact name|display name|particulars)$/.test(h),
    );
    const gp = H.findIndex(h => /^(parent|under|group|ledger group|parent group|primary group|account type)$/.test(h));
    const gs = H.findIndex(h => /^(gstin( ?\/ ?uin)?|gst ?(no|number|in)|gstin number|gst identification number gstin)$/.test(h));
    if (nm < 0 || (gp < 0 && gs < 0)) continue;
    if (H.some(h => /^(date|.* date)$|invoice|taxable|voucher|cgst|sgst|igst|bill no|debit|credit|amount/.test(h))) return null;
    const out: LedgerInfo[] = [];
    for (const r of rows.slice(i + 1)) {
      const name = String(r?.[nm] ?? '').trim();
      if (!name) continue;
      const g =
        gs >= 0
          ? String(r?.[gs] ?? '')
              .trim()
              .toUpperCase()
          : '';
      out.push({ name, gstin: GSTIN_RE.test(g) ? g : '', group: gp >= 0 ? String(r?.[gp] ?? '').trim() : '' });
    }
    return out.length && out.some(x => x.gstin || x.group) ? out : null;
  }
  return null;
}
