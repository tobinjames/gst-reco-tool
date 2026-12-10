// A section's screen as a pure function (case and results in, HTML out, every value escaped): status line, summary tiles, exceptions
// queue, items table with decisions, and the list of decisions. The same for every section; a section only supplies its definition.
import { isReviewed } from '../case/commands';
import { decisionsOf } from '../case/decisions';
import type { Case } from '../case/types';
import { MON3, esc, inr } from '../lib/util';
import type { Section } from '../case/section';
import type { SectionId } from '../case/types';
import type { ItemFilter } from '../types/section';

export interface SectionUi {
  month: string; // '' = the whole year
  status: string[] | null;
  gstin: string | null;
  search: string;
  /** most rows drawn at once */
  limit: number;
  /** the sub-tab shown ('' = the first) */
  tab: string;
  /** the keys of the rows ticked for a bulk action */
  sel: Set<string>;
  /** the suppliers ticked on the Suppliers tab */
  supSel: Set<string>;
  /** sort by this column of the items table */
  sort: { col: number; dir: 1 | -1 } | null;
  /** the section's own filters of the items (a control's id and its value) */
  xf: Record<string, string>;
}
export const initialUi = (): SectionUi => ({
  month: '',
  status: null,
  gstin: null,
  search: '',
  limit: 200,
  tab: '',
  sel: new Set(),
  supSel: new Set(),
  sort: null,
  xf: {},
});
const monthName = (m: string) => `${MON3[+m.slice(5) - 1]} ${m.slice(2, 4)}`;
/** what one section needs to be drawn and read by the shell */
export interface SectionDef<Inp, R extends { items: { key: string; month: string }[] }> {
  id: SectionId;
  section: Section<Inp, R>;
  subtitle: string;
  /** the actions offered on one item: a kind of decision and what it says */
  actions: {
    kind: string;
    label: string;
    /** only in the bulk bar, not on a row */ bulkOnly?: boolean;
    /** what the decision says: default true; null takes the kind back */ value?: unknown;
  }[];
  /** the section's own filters of the items, and the extra controls of the bulk bar */
  filters?: {
    html: (c: Case, r: R, ui: SectionUi) => string;
    keep: (r: R, ui: SectionUi) => (key: string) => boolean;
    bulk?: () => string;
  };
  /** decision kinds whose key is an item key (so a missing item means "no longer applies") */
  keyKinds: string[];
  /** files the person can download from the results (for example the workbook that was built) */
  downloads?: (c: Case, r: R) => Download[];
  /** files the person can drop in to get something out of them (the Annual return makes its upload JSON from the workbook saved in Excel) */
  tools?: { id: string; label: string; accept: string }[];
  /** more of the screen below the items (a section's own panels: supplier names, unregistered suppliers...) */
  panels?: (c: Case, r: R, ui: SectionUi) => string;
  /** sub-tabs of the screen: when set, each tab shows one part (overview, items, and the section's own panels through tabPanel) */
  tabs?: { id: string; label: string }[];
  /** the section's own tabs: what a tab other than overview and items shows */
  tabPanel?: (tab: string, c: Case, r: R, ui: SectionUi) => string;
  /** documents the person can pair by hand: the statuses of the books side and of the other side (2B or GSTR-1) */
  pairing?: { books: string[]; other: string[] };
}
export interface Download {
  label: string;
  name: string;
  bytes: Uint8Array;
}
export type AnyDef = SectionDef<never, { items: { key: string; month: string }[] }>;
export function applyFilter<T extends { status: string; gstin: string }>(
  rows: T[],
  f: { status: string[] | null; gstin: string | null },
): T[] {
  return rows.filter(r => (!f.status || f.status.includes(r.status)) && (!f.gstin || r.gstin === f.gstin));
}
export function sectionHtml<Inp, R extends { items: { key: string; month: string }[] }>(
  def: SectionDef<Inp, R>,
  c: Case,
  r: R | null,
  ui: SectionUi,
  problems: string[],
  warnings: string[],
  /** what the shell adds for a tab that needs more than the results (file mapping, settings) */
  extra = '',
): string {
  const sec = def.section;
  const tab = def.tabs ? (def.tabs.some(t => t.id === ui.tab) ? ui.tab : def.tabs[0].id) : '';
  const strip = def.tabs
    ? `<div class="wp-seg" role="tablist" id="csTabs">${def.tabs.map(t => `<button type="button" role="tab" class="${t.id === tab ? 'is-on' : ''}" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>`
    : '';
  const st = sec.status(r, c, false, ui.month || undefined);
  const months = [...new Set((r?.items ?? []).map(i => i.month).filter(Boolean))].sort();
  const head = `<h2>${esc(sec.title)} <span class="muted">${esc(def.subtitle)}</span></h2>
  <div class="cs-status ${st.state}"><b>${esc(st.text)}</b>
  <select id="pcMonth"><option value="">Whole year</option>${months.map(m => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select>
  <button id="pcReview" ${r ? '' : 'disabled'}>${isReviewed(c, def.id, ui.month || undefined) ? 'Withdraw review' : 'Mark reviewed'}</button></div>
  ${problems.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('')}${warnings.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('')}`;
  if (!r) {
    const needs = sec.needs(c);
    if (def.tabs && extra) return head + strip + extra;
    return (
      head +
      strip +
      (needs.length
        ? `<div class="cs-drop">${needs.map(n => `<div><b>${esc(n.what)}</b>: ${esc(n.where)}</div>`).join('')}<div class="muted">Add them on the Files screen.</div></div>`
        : '<p class="muted">Reading the files…</p>')
    );
  }
  const month = ui.month || undefined;
  const fig = sec.summary(r, month);
  const tiles = fig
    .map(
      f =>
        `<button class="cs-tile" ${f.drill ? `data-drill='${esc(JSON.stringify(f.drill))}'` : 'disabled'}><span>${esc(f.label)}</span><b>${f.unit === 'rupees' ? esc(inr(f.value)) : f.value}</b></button>`,
    )
    .join('');
  const exc = sec.exceptions(r, month);
  const excHtml = exc.length
    ? `<h3>Needs a look</h3><table class="cs-list">${exc.map(e => `<tr><td><b>${esc(e.text)}</b><div class="muted">${esc(e.action)}</div></td><td>${e.count}</td><td><button class="link" data-drill='${esc(JSON.stringify(e.drill))}'>show</button></td></tr>`).join('')}</table>`
    : '<p class="ok-text">Nothing needs a look.</p>';
  const tbl = sec.items(r, month);
  const q = ui.search.toLowerCase();
  const keep = def.filters?.keep(r, ui) ?? (() => true);
  let shown = applyFilter(tbl.rows, ui).filter(x => keep(x.key) && (!q || x.cells.join(' ').toLowerCase().includes(q)));
  if (ui.sort) {
    const { col, dir } = ui.sort;
    const numeric = tbl.columns[col]?.kind === 'amount';
    shown = [...shown].sort((a, b) =>
      numeric ? (+a.cells[col] - +b.cells[col]) * dir : String(a.cells[col]).localeCompare(String(b.cells[col])) * dir,
    );
  }
  const dec = decisionsOf(c, def.id);
  const keyKinds = new Set(def.keyKinds);
  const keys = new Set(r.items.map(i => i.key));
  const cell = (v: string | number, kind: string) =>
    kind === 'amount' ? `<td class="num">${esc(inr(+v))}</td>` : `<td>${esc(String(v))}</td>`;
  const ticks = !!def.tabs && def.actions.length > 0;
  const rows = shown.slice(0, ui.limit).map(x => {
    const mark = dec
      .filter(d => d.key === x.key)
      .map(d => d.kind)
      .join(', ');
    const act = !def.actions.length
      ? ''
      : `<td>${mark ? `<span class="tag">${esc(mark)}</span> ` : ''}<select data-act="${esc(x.key)}"><option value="">Decide…</option>${def.actions
          .filter(a => !a.bulkOnly)
          .map(a => `<option value="${a.kind}">${esc(a.label)}</option>`)
          .join('')}</select></td>`;
    const side = def.pairing
      ? def.pairing.books.includes(x.status)
        ? 'books'
        : def.pairing.other.includes(x.status)
          ? 'other'
          : ''
      : '';
    const pairAttr = side ? ` data-pair="${esc(x.key)}" data-side="${side}" title="Select to match by hand"` : '';
    const pick =
      def.pairing || ticks
        ? `<td><input type="checkbox" data-sel="${esc(x.key)}"${pairAttr} ${ui.sel.has(x.key) ? 'checked' : ''} aria-label="Select this row"></td>`
        : '';
    return `<tr>${pick}${x.cells.map((v, i) => cell(v, tbl.columns[i].kind)).join('')}${act}</tr>`;
  });
  const decList = dec.length
    ? `<h3>Your decisions</h3><table class="cs-list">${dec.map(d => `<tr class="${keyKinds.has(d.kind) && !keys.has(d.key) ? 'orphan' : ''}"><td>${esc(d.kind)}</td><td>${esc(d.key)}${keyKinds.has(d.kind) && !keys.has(d.key) ? ' <span class="muted">no longer applies</span>' : ''}</td><td>${esc(d.by)}</td><td><button class="link" data-undo="${esc(d.id)}">undo</button></td></tr>`).join('')}</table>`
    : '';
  const filt = ui.status || ui.gstin ? `<span class="tag">filtered <button class="link" id="pcClear">clear</button></span>` : '';
  const dls = (def.downloads?.(c, r) ?? [])
    .map((d, i) => `<button class="ghost cs-dl" data-dl="${i}">${esc(d.label)}</button>`)
    .join(' ');
  const tools = (def.tools ?? [])
    .map(t => `<label>${esc(t.label)} <input type="file" data-tool="${esc(t.id)}" accept="${esc(t.accept)}"></label>`)
    .join('');
  const statuses = [...new Set(tbl.rows.map(x => x.status))].sort();
  const statusSel = def.tabs
    ? `<select id="pcStatus" aria-label="Status"><option value="">All statuses</option>${statuses.map(x => `<option value="${esc(x)}" ${ui.status?.length === 1 && ui.status[0] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`
    : '';
  const nSel = [...ui.sel].filter(k => shown.some(x => x.key === k)).length;
  const bulk = ticks
    ? `<div class="wp-card" id="bulkBar" ${nSel ? '' : 'hidden'} data-all='${esc(JSON.stringify(shown.length <= 5000 ? shown.map(x => x.key) : []))}'>
    <b>${nSel} selected</b> <span class="muted">of ${shown.length} shown by the filters</span>
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><select id="bulkAct" class="wp-select"><option value="">Do this to the selected rows…</option>${def.actions.map((a, i) => `<option value="${i}">${esc(a.label)}</option>`).join('')}<option value="__take-back">Take back their decisions</option></select>${def.filters?.bulk?.() ?? ''}
    <button id="bulkGo" class="wp-btn wp-btn--primary" disabled>Apply</button> <button class="link" id="selAllFiltered">Select all ${shown.length} that match the filters</button> <button class="link" id="selNone">Clear selection</button></div></div>`
    : '';
  const th = (cl: { label: string }, i: number) =>
    def.tabs
      ? `<th><button class="link" data-sort="${i}" style="text-decoration:none;color:inherit;min-height:0">${esc(cl.label)}${ui.sort?.col === i ? (ui.sort.dir === 1 ? ' ▲' : ' ▼') : ''}</button></th>`
      : `<th>${esc(cl.label)}</th>`;
  const items = `${def.filters?.html(c, r, ui) ?? ''}<h3>Items ${filt}</h3><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><input id="pcSearch" placeholder="Search supplier, invoice no…" value="${esc(ui.search)}">${statusSel}</div>${bulk}
  <table class="cs-list" id="csItems"><tr>${def.pairing || ticks ? '<th><input type="checkbox" id="selAll" aria-label="Select all rows shown"></th>' : ''}${tbl.columns.map(th).join('')}${def.actions.length ? '<th>Decision</th>' : ''}</tr>${rows.join('') || `<tr><td colspan="${tbl.columns.length + 2}" class="muted">No items.</td></tr>`}</table>
  ${def.pairing ? `<p><button id="pcPair" class="ghost" disabled>Match the selected rows</button> <span id="pcPairHint" class="muted">Tick at least one row on each side (in the books, and on the other side) that are the same document.</span></p>` : ''}${shown.length > ui.limit ? `<button id="pcMore" class="ghost">Show more (${shown.length - ui.limit} left)</button>` : ''}`;
  const overview = `<div class="cs-tiles">${tiles}</div>${excHtml}`;
  const top = `${head}${dls ? `<p>${dls}</p>` : ''}${tools ? `<div class="cs-drop">${tools}<div id="csToolOut"></div></div>` : ''}`;
  if (!def.tabs) return `${top}<div class="cs-tiles">${tiles}</div>${excHtml}${items}${decList}${def.panels?.(c, r, ui) ?? ''}`;
  const body = tab === 'overview' ? overview : tab === 'invoices' ? items : (extra || '') + (def.tabPanel?.(tab, c, r, ui) ?? '');
  return `${top}${strip}${body}${decList}${(tab === 'summary' || tab === 'data') && def.panels ? (def.panels(c, r, ui) ?? '') : ''}`;
}
export type { ItemFilter };
