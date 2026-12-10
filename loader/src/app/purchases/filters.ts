// The filters of the Invoices tab beyond status and search: date range, tax difference, differences only, needs a look, match rule,
// and the GSTR-9 nature and treatment. A control carries `data-xf`; the value is kept in the screen's state and the rows are
// kept or dropped by the item they stand for.
import { alnumKey, esc } from '../../lib/util';
import type { Case } from '../../case/types';
import type { PurchaseItem, PurchasesResult } from '../../engine/purchases/section';
import { NATURES, POSITIONS, TREATMENTS } from '../../engine/purchases/gstr9cat';
import type { SectionUi } from '../section-view';

const nameKey = (n: string) => `name:${alnumKey(n)}`;
/** the supplier a document belongs to: its GSTIN, else the GSTIN of the supplier of that name on the other side, else its name */
export function supplierKeyOf(r: PurchasesResult) {
  const byName = new Map<string, string>();
  for (const s of r.summaries[''].suppliers) if (s.gstin && s.name) byName.set(alnumKey(s.name), s.gstin);
  return (i: Pick<PurchaseItem, 'gstin' | 'supplier'>) => i.gstin || byName.get(alnumKey(i.supplier)) || nameKey(i.supplier);
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
export const taxDiff = (i: PurchaseItem) => Math.abs(sum(i.books) - sum(i.twoB));
/** dd-mm-yyyy -> yyyy-mm-dd, '' when it is not a date */
const iso = (d: string) => (/^\d{2}-\d{2}-\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : '');
const distinct = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();

export function invoiceFiltersHtml(_c: Case, r: PurchasesResult, ui: SectionUi): string {
  const v = (k: string) => ui.xf[k] ?? '';
  const sel = (k: string, label: string, opts: string[]) =>
    `<label class="wp-field"><span class="wp-field__label">${label}</span><select class="wp-select" data-xf="${k}"><option value="">Any</option>${opts.map(o => `<option value="${esc(o)}" ${v(k) === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  const on = Object.entries(ui.xf).some(([k, x]) => x && !k.startsWith('sup_'));
  const sup = ui.xf.supplier ? `<span class="tag">Supplier: ${esc(ui.xf.supplier.replace(/^name:/, ''))}</span>` : '';
  return `<div class="wp-card" id="xfBar"><div class="wp-card__head"><b>Filters</b> ${sup}${on ? '<button class="link" id="xfClear">clear these filters</button>' : ''}</div>
  <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:end">
  <label class="wp-field"><span class="wp-field__label">Date from</span><input class="wp-input" type="date" data-xf="from" value="${esc(v('from'))}"></label>
  <label class="wp-field"><span class="wp-field__label">Date to</span><input class="wp-input" type="date" data-xf="to" value="${esc(v('to'))}"></label>
  <label class="wp-field"><span class="wp-field__label">Tax difference at least (₹)</span><input class="wp-input" type="number" min="0" step="1" data-xf="minDiff" value="${esc(v('minDiff'))}" style="width:140px"></label>
  ${sel('basis', 'Matched by', distinct(r.items.map(i => i.basis)))}
  ${sel('nature', 'GSTR-9 nature', distinct(r.items.map(i => i.category?.nature)))}
  ${sel('treatment', 'GSTR-9 treatment', distinct(r.items.map(i => i.category?.treatment)))}
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-xf="diffOnly" ${v('diffOnly') ? 'checked' : ''}> Differences only</label>
  <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-xf="look" ${v('look') ? 'checked' : ''}> Needs a look (not matched)</label>
  </div></div>`;
}
/** which rows stay for the filters in force */
export function invoiceKeep(r: PurchasesResult, ui: SectionUi): (key: string) => boolean {
  const x = ui.xf;
  if (!Object.entries(x).some(([k, v]) => v && !k.startsWith('sup_'))) return () => true;
  const by = new Map(r.items.map(i => [i.key, i]));
  const keyOf = supplierKeyOf(r);
  const min = +(x.minDiff || 0);
  return key => {
    const i = by.get(key);
    if (!i) return true;
    const d = iso(i.date);
    if (x.from && (!d || d < x.from)) return false;
    if (x.to && (!d || d > x.to)) return false;
    if (min && taxDiff(i) < min) return false;
    if (x.diffOnly && taxDiff(i) < 1) return false;
    if (x.look && i.status.startsWith('Matched')) return false;
    if (x.basis && i.basis !== x.basis) return false;
    if (x.nature && i.category?.nature !== x.nature) return false;
    if (x.treatment && i.category?.treatment !== x.treatment) return false;
    if (x.supplier && keyOf(i) !== x.supplier) return false;
    return true;
  };
}
/** the extra controls of the bulk bar for "Set GSTR-9 category" */
export function bulkCategoryHtml(): string {
  const o = (xs: string[]) => xs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  return `<span id="bulkCat" hidden style="display:flex;gap:8px;flex-wrap:wrap">
  <select class="wp-select" id="bulkNature" aria-label="Nature"><option value="">Nature: keep</option>${o(NATURES.map(n => n.label))}</select>
  <select class="wp-select" id="bulkTreat" aria-label="Treatment"><option value="">Treatment: keep</option>${o(TREATMENTS.map(t => t.label))}</select>
  <select class="wp-select" id="bulkPos" aria-label="Position"><option value="">Position: keep</option>${o(POSITIONS.map(p => p.label))}</select></span>`;
}
