// The Suppliers tab: every supplier of the purchase books and of GSTR-2B in one table, how the two sides were put together, how many of
// their documents matched, and where they differ. Rows can be ticked for one action on all their invoices (a GSTR-9 category, or
// marking the supplier unregistered), and "Open invoices" shows the supplier's documents on the Invoices tab.
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import { urdKeys } from '../../engine/purchases/recon';
import type { PurchaseItem, PurchasesResult } from '../../engine/purchases/section';
import type { Amounts, SupplierLine } from '../../engine/purchases/summary';
import { formatAmount } from '../../lib/amount';
import { esc } from '../../lib/util';
import type { SectionUi } from '../section-view';
import { bulkCategoryHtml, supplierKeyOf } from './filters';
export { supplierKeyOf };

export type SupStatus = 'Agrees' | 'Differs' | 'Only in books' | 'Only in 2B' | 'Unregistered';
export interface SupRow {
  key: string;
  gstin: string;
  name: string;
  join: SupplierLine['join'];
  booksDocs: number;
  twoBDocs: number;
  matched: number;
  booksOnly: number;
  twoBOnly: number;
  taxBooks: number;
  tax2B: number;
  diff: number;
  status: SupStatus;
  /** the keys of this supplier's documents on the Invoices tab */
  items: string[];
  /** the registration decision in force: '', 'URD' or 'URDN' */
  urd: string;
}
const tax = (a: Amounts) => a.cgst + a.sgst + a.igst + a.cess;

export function supplierRows(c: Case, r: PurchasesResult): SupRow[] {
  const keyOf = supplierKeyOf(r);
  const items = new Map<string, PurchaseItem[]>();
  for (const i of r.items) (items.get(keyOf(i)) ?? items.set(keyOf(i), []).get(keyOf(i))!).push(i);
  const marks = new Map(decisionsOf(c, 'purchases', 'urd').map(d => [d.key, String(d.value ?? 'URD')]));
  return r.summaries[''].suppliers.map(s => {
    const its = items.get(s.key) ?? [];
    const matched = its.filter(i => i.status.startsWith('Matched')).length;
    const booksOnly = its.filter(i => i.status === 'In books, not in 2B').length;
    const twoBOnly = its.filter(i => i.status === 'In 2B, not in books').length;
    const urd =
      urdKeys(s.gstin, s.name)
        .map(k => marks.get(k))
        .find(Boolean) ?? '';
    const diff = tax(s.diff);
    const status: SupStatus = urd
      ? 'Unregistered'
      : !s.twoB.docs
        ? 'Only in books'
        : !s.books.docs
          ? 'Only in 2B'
          : booksOnly || twoBOnly || Math.abs(diff) >= 1
            ? 'Differs'
            : 'Agrees';
    return {
      key: s.key,
      gstin: s.gstin,
      name: s.name,
      join: s.join,
      booksDocs: s.books.docs,
      twoBDocs: s.twoB.docs,
      matched,
      booksOnly,
      twoBOnly,
      taxBooks: tax(s.books),
      tax2B: tax(s.twoB),
      diff,
      status,
      items: its.map(i => i.key),
      urd,
    };
  });
}
const STATUSES: SupStatus[] = ['Agrees', 'Differs', 'Only in books', 'Only in 2B', 'Unregistered'];
const tone: Record<SupStatus, string> = {
  Agrees: 'success',
  Differs: 'warning',
  'Only in books': 'danger',
  'Only in 2B': 'danger',
  Unregistered: 'neutral',
};
/** the rows the filters leave (search, status, tax difference at least, has unmatched documents) */
export function filterSuppliers(rows: SupRow[], xf: Record<string, string>): SupRow[] {
  const q = (xf.sup_q ?? '').toLowerCase();
  const min = +(xf.sup_min || 0);
  return rows.filter(
    s =>
      (!q || `${s.name} ${s.gstin}`.toLowerCase().includes(q)) &&
      (!xf.sup_status || s.status === xf.sup_status) &&
      (!min || Math.abs(s.diff) >= min) &&
      (!xf.sup_unmatched || s.booksOnly + s.twoBOnly > 0),
  );
}
export function suppliersTabHtml(c: Case, r: PurchasesResult, ui: SectionUi): string {
  const all = supplierRows(c, r);
  const rows = filterSuppliers(all, ui.xf);
  const n = ui.supSel.size;
  const xf = (k: string) => ui.xf[k] ?? '';
  const body = rows
    .slice(0, 300)
    .map(
      s =>
        `<tr><td><input type="checkbox" data-supsel="${esc(s.key)}" ${ui.supSel.has(s.key) ? 'checked' : ''} aria-label="Select ${esc(s.name)}"></td>
    <td><b>${esc(s.name || '(no name)')}</b></td><td>${esc(s.gstin)}</td>
    <td><span class="wp-badge wp-badge--${s.join === 'GSTIN' ? 'success' : s.join === 'Name' ? 'warning' : 'neutral'}">${esc(s.join)}</span></td>
    <td class="is-num">${s.matched}</td><td class="is-num">${s.booksOnly}</td><td class="is-num">${s.twoBOnly}</td>
    <td class="is-num">${esc(formatAmount(s.taxBooks))}</td><td class="is-num">${esc(formatAmount(s.tax2B))}</td><td class="is-num">${esc(formatAmount(s.diff))}</td>
    <td><span class="wp-badge wp-badge--${tone[s.status]}">${esc(s.status)}</span></td>
    <td><button class="link" data-opensup="${esc(s.key)}">Open invoices</button></td></tr>`,
    )
    .join('');
  return `<div class="wp-card" id="supCard"><div class="wp-card__head"><h3 class="wp-card__title">Suppliers <span class="muted">· ${rows.length} of ${all.length}</span></h3>
  ${Object.keys(ui.xf).some(k => k.startsWith('sup_') && ui.xf[k]) ? '<button class="link" id="supClear">clear these filters</button>' : ''}</div>
  <p class="muted">Every supplier in the purchase books or GSTR-2B. "Put together by" shows how the two sides were joined: by GSTIN, by the same name when one side has no GSTIN, or only one side has the supplier. Confirm names without a GSTIN further down.</p>
  <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:end">
  <label class="wp-field"><span class="wp-field__label">Search</span><input class="wp-input" data-xf="sup_q" value="${esc(xf('sup_q'))}" placeholder="Name or GSTIN"></label>
  <label class="wp-field"><span class="wp-field__label">Status</span><select class="wp-select" data-xf="sup_status"><option value="">Any</option>${STATUSES.map(x => `<option ${xf('sup_status') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
  <label class="wp-field"><span class="wp-field__label">Tax difference at least (₹)</span><input class="wp-input" type="number" min="0" data-xf="sup_min" value="${esc(xf('sup_min'))}" style="width:140px"></label>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-xf="sup_unmatched" ${xf('sup_unmatched') ? 'checked' : ''}> Has unmatched documents</label></div>
  <div class="wp-card" id="supBar" ${n ? '' : 'hidden'} data-all='${esc(JSON.stringify(rows.map(s => s.key)))}'><b>${n} selected</b>
  <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><select id="supAct" class="wp-select"><option value="">Do this for all invoices of the selected suppliers…</option>
   <option value="cat">Set GSTR-9 category…</option><option value="catclear">Clear GSTR-9 category</option>
   <option value="URD">Mark unregistered (reverse charge applies)</option><option value="URDN">Mark unregistered (no reverse charge, no ITC)</option><option value="reg">Mark registered</option></select>
  ${bulkCategoryHtml()}<button id="supGo" class="wp-btn wp-btn--primary" disabled>Apply</button> <button class="link" id="supAllF">Select all ${rows.length} shown by the filters</button> <button class="link" id="supNone">Clear selection</button></div></div>
  <div class="wp-table-wrap"><table class="wp-table" id="supTable"><tr><th><input type="checkbox" id="supAll" aria-label="Select all suppliers shown"></th><th>Supplier</th><th>GSTIN</th><th>Put together by</th><th class="is-num">Matched</th><th class="is-num">Only in books</th><th class="is-num">Only in 2B</th><th class="is-num">Tax, books (₹)</th><th class="is-num">Tax, 2B (₹)</th><th class="is-num">Difference (₹)</th><th>Status</th><th></th></tr>
  ${body || '<tr><td colspan="12" class="muted">No supplier fits these filters.</td></tr>'}</table></div>
  ${rows.length > 300 ? `<p class="muted">${rows.length - 300} more not shown: narrow the filters.</p>` : ''}</div>`;
}
