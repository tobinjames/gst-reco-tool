// The screens of the new shell as pure functions: case in, HTML out (every value escaped). No DOM access, so they run in Node tests.
import { isReviewed } from '../../case/commands';
import { monthsOf } from '../../engine/ledgers/types';
import { MATCH_PRESETS } from '../../engine/purchases/recon';
import { esc, MON3 } from '../../lib/util';
import { LOADER_VERSION } from '../../lib/version';
import type { Case, SectionId } from '../../case/types';
import { prefsHtml } from './prefs';
import { purchasesSection } from '../purchases/section';
import { annualSection } from '../annual/section';
import { ledgersSection } from '../ledgers/section';
import { salesSection } from '../sales/section';

export type Screen = 'overview' | 'files' | 'setup' | SectionId | 'review';
export const MENU: { id: Screen; label: string; ready: boolean }[] = [
  { id: 'overview', label: 'Overview', ready: true },
  { id: 'files', label: 'Files', ready: true },
  { id: 'setup', label: 'Set-up', ready: true },
  { id: 'purchases', label: 'Purchases', ready: true },
  { id: 'sales', label: 'Sales', ready: true },
  { id: 'ledgers', label: 'GST ledgers', ready: true },
  { id: 'annual', label: 'Annual return', ready: true },
  { id: 'review', label: 'Review & export', ready: true },
];
/** books slots: where a person puts a file from their accounts software */
export const SLOTS = [
  { id: 'purchase-register', label: 'Purchase register' },
  { id: 'sales-register', label: 'Sales register' },
  { id: 'gl-dump', label: 'Ledger / GL dump' },
  { id: 'customer-list', label: 'Customer list' },
];
export const slotLabel = (id: string) => (id === 'portal' ? 'GST portal' : (SLOTS.find(s => s.id === id)?.label ?? id));

const monthLabel = (m: string) => `${MON3[+m.slice(5) - 1]} ${m.slice(2, 4)}`;
const periodOf = (m: string) => `${m.slice(5)}${m.slice(0, 4)}`;

export type SaveState = { kind: 'saved'; at: string; how: string } | { kind: 'unsaved' } | { kind: 'new' };
export function topBarHtml(c: Case, save: SaveState, readOnly: boolean): string {
  const s =
    save.kind === 'saved'
      ? `Saved ${esc(save.at)} (${esc(save.how)})`
      : save.kind === 'unsaved'
        ? 'Unsaved changes'
        : 'Not saved yet';
  return `<div class="cs-top"><div><b>${esc(c.client.name || 'New client')}</b> <span class="muted">${esc(c.client.gstin)} · FY ${esc(c.client.fy)}</span> <span class="muted" title="The version of the tool you are running">v${esc(LOADER_VERSION)}</span></div>
  <div class="cs-save ${save.kind}"><span id="csSaveState">${readOnly ? 'Read-only: this case is open in another tab' : s}</span>
  <button id="csSave" ${readOnly ? 'disabled' : ''}>Save</button> <button id="csExport" class="ghost" ${readOnly ? 'disabled' : ''}>Export with files</button> <button id="csClose" class="ghost">Close case</button></div></div>`;
}
export const menuHtml = (current: Screen) =>
  `<nav class="cs-menu">${MENU.map(m => `<button data-go="${m.id}" class="${m.id === current ? 'on' : ''}">${esc(m.label)}${m.ready ? '' : ' <small>soon</small>'}</button>`).join('')}</nav>`;

/** which months of the year a kind of portal file has been added for */
export function coverage(c: Case, kind: string): Set<string> {
  const have = new Set<string>();
  for (const f of c.files)
    if (f.status === 'confirmed' && f.source === 'portal' && f.kind === kind) for (const p of f.periods) have.add(p);
  return have;
}
export function overviewHtml(c: Case): string {
  const months = monthsOf(c.client.fy);
  const rows = ['GSTR-2B', 'GSTR-1', 'GSTR-3B'].map(k => {
    const have = coverage(c, k);
    return `<tr><th>${k}</th>${months.map(m => `<td class="${have.has(periodOf(m)) ? 'ok' : 'miss'}" title="${k} ${monthLabel(m)}">${have.has(periodOf(m)) ? '✓' : '–'}</td>`).join('')}</tr>`;
  });
  const sec = ([purchasesSection, salesSection, ledgersSection, annualSection] as const).map(sc => {
    const m = { id: sc.id, label: sc.title };
    const st = sc.status(null, c, false);
    const needs = sc.needs(c);
    return `<tr><td>${esc(m.label)}</td><td>${esc(st.text)}</td><td>${needs.map(n => `<div class="muted"><b>${esc(n.what)}</b>: ${esc(n.where)}${n.months ? ` (missing ${n.months.map(monthLabel).join(', ')})` : ''}</div>`).join('')}</td></tr>`;
  });
  const reviewed = isReviewed(c, 'purchases') ? ' · Purchases reviewed' : '';
  return `<h2>Overview</h2><p class="muted">Files from the GST portal, by month${reviewed}.</p>
  <table class="cs-grid"><tr><th></th>${months.map(m => `<th>${monthLabel(m)}</th>`).join('')}</tr>${rows.join('')}</table>
  <h3>Sections</h3><table class="cs-list"><tr><th>Section</th><th>Status</th><th>What is missing</th></tr>${sec.join('')}</table>`;
}
export function filesHtml(c: Case, messages: string[] = []): string {
  const rows = c.files.map(f => {
    const books = f.source !== 'portal';
    const where =
      f.status === 'needs-confirmation' || (books && !f.source)
        ? `<select data-slot="${esc(f.id)}"><option value="">Choose where it belongs…</option>${SLOTS.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('')}</select>`
        : esc(slotLabel(f.source));
    const act =
      f.status === 'excluded'
        ? `<button class="link" data-file="${esc(f.id)}" data-st="confirmed">use again</button>`
        : f.status === 'replaced'
          ? ''
          : `<button class="link" data-file="${esc(f.id)}" data-st="excluded">leave out</button>`;
    return `<tr class="${f.status}"><td>${esc(f.name)}</td><td>${esc(f.kind)}</td><td>${f.periods.map(p => esc(`${p.slice(0, 2)}/${p.slice(2)}`)).join(', ')}</td><td>${where}</td><td>${esc(f.status.replace('-', ' '))}</td><td>${act}</td></tr>`;
  });
  return `<h2>Files</h2>
  <div class="cs-drop"><b>Add files</b><div class="muted">GST portal files (GSTR-2B, GSTR-1, GSTR-3B, ledgers) are recognised by what is inside them. Files from your accounts software need you to say which slot they belong to.</div>
  <input type="file" id="csAdd" multiple></div>
  ${messages.map(m => `<div class="cs-msg">${esc(m)}</div>`).join('')}
  <table class="cs-list"><tr><th>File</th><th>Read as</th><th>Months</th><th>Belongs to</th><th>Status</th><th></th></tr>${rows.join('') || '<tr><td colspan="6" class="muted">No files yet.</td></tr>'}</table>`;
}
export function setupHtml(c: Case): string {
  const cur = (c.setup.matching.itc as { preset?: string } | undefined)?.preset ?? '';
  return `<h2>Set-up</h2>
  <label>Client name <input id="suName" value="${esc(c.client.name)}"></label>
  <label>Returns filed <select id="suFreq"><option value="monthly" ${c.client.frequency === 'monthly' ? 'selected' : ''}>Monthly</option><option value="quarterly" ${c.client.frequency === 'quarterly' ? 'selected' : ''}>Quarterly (QRMP)</option></select></label>
  <label>GSTIN <input value="${esc(c.client.gstin)}" disabled></label> <label>Financial year <input value="${esc(c.client.fy)}" disabled></label>
  <h3>Matching rules for purchases</h3>
  <label>Preset <select id="suPreset"><option value="">Standard</option>${Object.keys(MATCH_PRESETS)
    .map(k => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(k)}</option>`)
    .join('')}</select></label>
  ${prefsHtml()}`;
}
export function startHtml(drafts: { id: string; label: string; at: string }[], thisYear: string): string {
  return `<div class="cs-start"><h1>GST Reco Loader</h1><p class="muted">One case per client and year. Everything about it is saved in one file.</p>
  <div class="cs-cards">
   <div class="cs-card"><h3>New case</h3>
    <label>Client name <input id="ncName"></label><label>GSTIN <input id="ncGstin" maxlength="15"></label>
    <label>Financial year <input id="ncFy" value="${esc(thisYear)}"></label>
    <button id="ncGo">Create case</button><div id="ncErr" class="cs-msg" hidden></div></div>
   <div class="cs-card"><h3>Open a case file</h3><p class="muted">A <code>…_Case.xlsx</code> saved by this tool, or an old Input Reco, Revenue reco or GST flow workpaper (it is converted).</p><input type="file" id="openFile" accept=".xlsx"><div id="openErr" class="cs-msg" hidden></div></div>
  </div>
  ${drafts.length ? `<h3>Unsaved work found in this browser</h3>${drafts.map(d => `<div><button class="link" data-draft="${esc(d.id)}">${esc(d.label)}</button> <span class="muted">${esc(d.at)}</span></div>`).join('')}` : ''}</div>`;
}
export { WP_CSS as CSS } from './wp';
