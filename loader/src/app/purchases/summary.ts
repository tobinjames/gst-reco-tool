// "Books and GSTR-2B at a glance": totals of each side before matching, the difference, and the breakup by supplier and by ledger
// account. Figures follow the amount rules of the design system (full amounts in tables, ₹ in the heading, brackets for negatives).
import { formatAmount } from '../../lib/amount';
import { esc } from '../../lib/util';
import type { PurchasesResult } from '../../engine/purchases/section';
import type { Amounts } from '../../engine/purchases/summary';

const num = (v: number) => `<td class="is-num">${esc(formatAmount(v))}</td>`;
const tax = (a: Amounts) => a.cgst + a.sgst + a.igst + a.cess;

export function summaryPanel(r: PurchasesResult, month: string): string {
  const s = r.summaries?.[month] ?? r.summaries?.[''];
  if (!s) return '';
  const rows: [string, keyof Amounts][] = [
    ['Taxable value', 'taxable'],
    ['CGST', 'cgst'],
    ['SGST', 'sgst'],
    ['IGST', 'igst'],
  ];
  if (s.books.cess || s.twoB.cess) rows.push(['Cess', 'cess']);
  const head = `<table class="wp-table" id="sumTotals"><tr><th>Amount (₹)</th><th class="is-num">Purchase books</th><th class="is-num">GSTR-2B</th><th class="is-num">Difference</th></tr>
  <tr><td>Documents</td><td class="is-num">${s.books.docs}</td><td class="is-num">${s.twoB.docs}</td><td class="is-num">${s.diff.docs}</td></tr>
  ${rows.map(([l, k]) => `<tr><td>${l}</td>${num(s.books[k])}${num(s.twoB[k])}${num(s.diff[k])}</tr>`).join('')}
  <tfoot><tr><td>Total tax</td>${num(tax(s.books))}${num(tax(s.twoB))}${num(tax(s.diff))}</tr></tfoot></table>`;
  const sup = s.suppliers.slice(0, 200);
  const supTable = `<table class="wp-table" id="sumSuppliers"><tr><th>Supplier</th><th>GSTIN</th><th>Put together by</th><th class="is-num">Docs (books)</th><th class="is-num">Docs (2B)</th><th class="is-num">Taxable, books (₹)</th><th class="is-num">Taxable, 2B (₹)</th><th class="is-num">Tax, books (₹)</th><th class="is-num">Tax, 2B (₹)</th><th class="is-num">Tax difference (₹)</th></tr>
  ${sup
    .map(
      x =>
        `<tr><td>${esc(x.name)}</td><td>${esc(x.gstin)}</td><td><span class="wp-badge ${x.join === 'GSTIN' ? 'wp-badge--success' : x.join === 'Name' ? 'wp-badge--warning' : 'wp-badge--neutral'}">${esc(x.join)}</span></td><td class="is-num">${x.books.docs}</td><td class="is-num">${x.twoB.docs}</td>${num(x.books.taxable)}${num(x.twoB.taxable)}${num(tax(x.books))}${num(tax(x.twoB))}${num(tax(x.diff))}</tr>`,
    )
    .join(
      '',
    )}</table>${s.suppliers.length > sup.length ? `<p class="muted">${s.suppliers.length - sup.length} more supplier(s) not shown.</p>` : ''}`;
  const led = s.ledgers?.length
    ? `<h4>By ledger account (from the ledger dump)</h4><div class="wp-table-wrap"><table class="wp-table" id="sumLedgers"><tr><th>Ledger account</th><th class="is-num">Vouchers</th><th class="is-num">Taxable value (₹)</th><th class="is-num">Input tax (₹)</th></tr>
    ${s.ledgers.map(l => `<tr><td>${esc(l.account)}</td><td class="is-num">${l.vouchers}</td>${num(l.taxable)}${num(l.tax)}</tr>`).join('')}</table></div>
    <p class="muted">Where a voucher has several cost accounts, its tax is shared in proportion to their amounts.</p>`
    : '';
  return `<div class="wp-card" id="sumCard"><div class="wp-card__head"><h3 class="wp-card__title">Books and GSTR-2B at a glance ${month ? `<span class="muted">· ${esc(month)}</span>` : ''}</h3></div>
  <p class="muted">Before any matching: what each side holds. A supplier with a difference is where to look first.</p>
  <div class="wp-table-wrap">${head}</div><h4>By supplier</h4><div class="wp-table-wrap">${supTable}</div>${led}</div>`;
}
