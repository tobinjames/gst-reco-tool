// The Purchases screen as a pure function: case and results in, HTML out (every value escaped).
import { isReviewed } from '../../case/commands';
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import { MON3, esc, inr } from '../../lib/util';
import type { ItemFilter } from '../../types/section';
import { purchasesSection } from './section';
import type { PurchasesResult } from '../../engine/purchases/section';

export interface PurchasesUi {
  month: string; // '' = the whole year
  status: string[] | null;
  gstin: string | null;
  search: string;
  /** most rows drawn at once */
  limit: number;
}
export const initialUi = (): PurchasesUi => ({ month: '', status: null, gstin: null, search: '', limit: 200 });
const monthName = (m: string) => `${MON3[+m.slice(5) - 1]} ${m.slice(2, 4)}`;
/** the actions on one item: a kind of decision and what it says */
export const ROW_ACTIONS: { kind: string; label: string }[] = [
  { kind: 'keep-apart', label: 'Keep apart (never match)' },
  { kind: 'ineligible', label: 'Mark ITC ineligible' },
  { kind: 'blocked', label: 'Mark ITC blocked u/s 17(5)' },
  { kind: 'rcm', label: 'Mark as reverse charge' },
];
const KEY_KINDS = new Set(['keep-apart', 'ineligible', 'blocked', 'rcm', 'category', 'match']);

export function applyFilter<T extends { status: string; gstin: string }>(
  rows: T[],
  f: { status: string[] | null; gstin: string | null },
): T[] {
  return rows.filter(r => (!f.status || f.status.includes(r.status)) && (!f.gstin || r.gstin === f.gstin));
}
export function purchasesHtml(
  c: Case,
  r: PurchasesResult | null,
  ui: PurchasesUi,
  problems: string[],
  warnings: string[],
): string {
  const st = purchasesSection.status(r, c, false, ui.month || undefined);
  const months = [...new Set((r?.items ?? []).map(i => i.month).filter(Boolean))].sort();
  const head = `<h2>Purchases <span class="muted">GSTR-2B against the purchase register</span></h2>
  <div class="cs-status ${st.state}"><b>${esc(st.text)}</b>
  <select id="pcMonth"><option value="">Whole year</option>${months.map(m => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select>
  <button id="pcReview" ${r ? '' : 'disabled'}>${isReviewed(c, 'purchases', ui.month || undefined) ? 'Withdraw review' : 'Mark reviewed'}</button></div>
  ${problems.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('')}${warnings.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('')}`;
  if (!r) {
    const needs = purchasesSection.needs(c);
    return (
      head +
      (needs.length
        ? `<div class="cs-drop">${needs.map(n => `<div><b>${esc(n.what)}</b>: ${esc(n.where)}</div>`).join('')}<div class="muted">Add them on the Files screen.</div></div>`
        : '<p class="muted">Reading the files…</p>')
    );
  }
  const month = ui.month || undefined;
  const fig = purchasesSection.summary(r, month);
  const tiles = fig
    .map(
      f =>
        `<button class="cs-tile" ${f.drill ? `data-drill='${esc(JSON.stringify(f.drill))}'` : 'disabled'}><span>${esc(f.label)}</span><b>${f.unit === 'rupees' ? esc(inr(f.value)) : f.value}</b></button>`,
    )
    .join('');
  const exc = purchasesSection.exceptions(r, month);
  const excHtml = exc.length
    ? `<h3>Needs a look</h3><table class="cs-list">${exc.map(e => `<tr><td><b>${esc(e.text)}</b><div class="muted">${esc(e.action)}</div></td><td>${e.count}</td><td><button class="link" data-drill='${esc(JSON.stringify(e.drill))}'>show</button></td></tr>`).join('')}</table>`
    : '<p class="ok-text">Nothing needs a look.</p>';
  const tbl = purchasesSection.items(r, month);
  const shown = applyFilter(tbl.rows, ui).filter(
    x => !ui.search || x.cells.join(' ').toLowerCase().includes(ui.search.toLowerCase()),
  );
  const dec = decisionsOf(c, 'purchases');
  const keys = new Set(r.items.map(i => i.key));
  const cell = (v: string | number, kind: string) =>
    kind === 'amount' ? `<td class="num">${esc(inr(+v))}</td>` : `<td>${esc(String(v))}</td>`;
  const rows = shown.slice(0, ui.limit).map(x => {
    const mark = dec
      .filter(d => d.key === x.key)
      .map(d => d.kind)
      .join(', ');
    const act = `<td>${mark ? `<span class="tag">${esc(mark)}</span> ` : ''}<select data-act="${esc(x.key)}"><option value="">Decide…</option>${ROW_ACTIONS.map(a => `<option value="${a.kind}">${esc(a.label)}</option>`).join('')}</select></td>`;
    return `<tr>${x.cells.map((v, i) => cell(v, tbl.columns[i].kind)).join('')}${act}</tr>`;
  });
  const decList = dec.length
    ? `<h3>Your decisions</h3><table class="cs-list">${dec.map(d => `<tr class="${KEY_KINDS.has(d.kind) && !keys.has(d.key) ? 'orphan' : ''}"><td>${esc(d.kind)}</td><td>${esc(d.key)}${KEY_KINDS.has(d.kind) && !keys.has(d.key) ? ' <span class="muted">no longer applies</span>' : ''}</td><td>${esc(d.by)}</td><td><button class="link" data-undo="${esc(d.id)}">undo</button></td></tr>`).join('')}</table>`
    : '';
  const filt = ui.status || ui.gstin ? `<span class="tag">filtered <button class="link" id="pcClear">clear</button></span>` : '';
  return `${head}<div class="cs-tiles">${tiles}</div>${excHtml}
  <h3>Items ${filt}</h3><input id="pcSearch" placeholder="Search supplier, invoice no…" value="${esc(ui.search)}">
  <table class="cs-list"><tr>${tbl.columns.map(c => `<th>${esc(c.label)}</th>`).join('')}<th>Decision</th></tr>${rows.join('') || `<tr><td colspan="${tbl.columns.length + 1}" class="muted">No items.</td></tr>`}</table>
  ${shown.length > ui.limit ? `<button id="pcMore" class="ghost">Show more (${shown.length - ui.limit} left)</button>` : ''}${decList}`;
}
export type { ItemFilter };
