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
}
export const initialUi = (): SectionUi => ({ month: '', status: null, gstin: null, search: '', limit: 200 });
const monthName = (m: string) => `${MON3[+m.slice(5) - 1]} ${m.slice(2, 4)}`;
/** what one section needs to be drawn and read by the shell */
export interface SectionDef<Inp, R extends { items: { key: string; month: string }[] }> {
  id: SectionId;
  section: Section<Inp, R>;
  subtitle: string;
  /** the actions offered on one item: a kind of decision and what it says */
  actions: { kind: string; label: string }[];
  /** decision kinds whose key is an item key (so a missing item means "no longer applies") */
  keyKinds: string[];
  /** files the person can download from the results (for example the workbook that was built) */
  downloads?: (c: Case, r: R) => Download[];
  /** files the person can drop in to get something out of them (the Annual return makes its upload JSON from the workbook saved in Excel) */
  tools?: { id: string; label: string; accept: string }[];
  /** more of the screen below the items (a section's own panels: supplier names, unregistered suppliers...) */
  panels?: (c: Case, r: R, ui: SectionUi) => string;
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
): string {
  const sec = def.section;
  const st = sec.status(r, c, false, ui.month || undefined);
  const months = [...new Set((r?.items ?? []).map(i => i.month).filter(Boolean))].sort();
  const head = `<h2>${esc(sec.title)} <span class="muted">${esc(def.subtitle)}</span></h2>
  <div class="cs-status ${st.state}"><b>${esc(st.text)}</b>
  <select id="pcMonth"><option value="">Whole year</option>${months.map(m => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select>
  <button id="pcReview" ${r ? '' : 'disabled'}>${isReviewed(c, def.id, ui.month || undefined) ? 'Withdraw review' : 'Mark reviewed'}</button></div>
  ${problems.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('')}${warnings.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('')}`;
  if (!r) {
    const needs = sec.needs(c);
    return (
      head +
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
  const shown = applyFilter(tbl.rows, ui).filter(
    x => !ui.search || x.cells.join(' ').toLowerCase().includes(ui.search.toLowerCase()),
  );
  const dec = decisionsOf(c, def.id);
  const keyKinds = new Set(def.keyKinds);
  const keys = new Set(r.items.map(i => i.key));
  const cell = (v: string | number, kind: string) =>
    kind === 'amount' ? `<td class="num">${esc(inr(+v))}</td>` : `<td>${esc(String(v))}</td>`;
  const rows = shown.slice(0, ui.limit).map(x => {
    const mark = dec
      .filter(d => d.key === x.key)
      .map(d => d.kind)
      .join(', ');
    const act = !def.actions.length
      ? ''
      : `<td>${mark ? `<span class="tag">${esc(mark)}</span> ` : ''}<select data-act="${esc(x.key)}"><option value="">Decide…</option>${def.actions.map(a => `<option value="${a.kind}">${esc(a.label)}</option>`).join('')}</select></td>`;
    const side = def.pairing
      ? def.pairing.books.includes(x.status)
        ? 'books'
        : def.pairing.other.includes(x.status)
          ? 'other'
          : ''
      : '';
    const pick = def.pairing
      ? `<td>${side ? `<input type="checkbox" data-pair="${esc(x.key)}" data-side="${side}" title="Select to match by hand">` : ''}</td>`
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
  return `${head}${dls ? `<p>${dls}</p>` : ''}${tools ? `<div class="cs-drop">${tools}<div id="csToolOut"></div></div>` : ''}<div class="cs-tiles">${tiles}</div>${excHtml}
  <h3>Items ${filt}</h3><input id="pcSearch" placeholder="Search supplier, invoice no…" value="${esc(ui.search)}">
  <table class="cs-list" id="csItems"><tr>${def.pairing ? '<th></th>' : ''}${tbl.columns.map(c => `<th>${esc(c.label)}</th>`).join('')}${def.actions.length ? '<th>Decision</th>' : ''}</tr>${rows.join('') || `<tr><td colspan="${tbl.columns.length + 2}" class="muted">No items.</td></tr>`}</table>
  ${def.pairing ? `<p><button id="pcPair" class="ghost" disabled>Match the selected rows</button> <span id="pcPairHint" class="muted">Tick at least one row on each side (in the books, and on the other side) that are the same document.</span></p>` : ''}${shown.length > ui.limit ? `<button id="pcMore" class="ghost">Show more (${shown.length - ui.limit} left)</button>` : ''}${decList}${def.panels?.(c, r, ui) ?? ''}`;
}
export type { ItemFilter };
