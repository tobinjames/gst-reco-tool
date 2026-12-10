// The screens of the new shell as pure functions: case in, HTML out (every value escaped). No DOM access, so they run in Node tests.
import { isReviewed } from '../../case/commands';
import { monthsOf } from '../../engine/ledgers/types';
import { MATCH_PRESETS } from '../../engine/purchases/recon';
import { esc, MON3 } from '../../lib/util';
import { LOADER_VERSION } from '../../lib/version';
import type { Case, SectionId } from '../../case/types';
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
    .join('')}</select></label>`;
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
export const CSS = `
body.case-ui{margin:0;font:14px/1.45 system-ui,sans-serif;color:#1a2433;background:#f6f8fb}
.cs-app{display:grid;grid-template-columns:200px 1fr;grid-template-rows:auto 1fr;min-height:100vh}
.cs-top{grid-column:1/3;display:flex;justify-content:space-between;align-items:center;padding:10px 18px;background:#0b2a55;color:#fff}
.cs-top .muted{color:#b9c7dc}.cs-save{display:flex;gap:8px;align-items:center}.cs-save.unsaved #csSaveState{color:#ffd27a}
.cs-menu{background:#fff;border-right:1px solid #dde4ee;padding:10px;display:flex;flex-direction:column;gap:4px}
.cs-menu button{text-align:left;border:0;background:none;color:#1a2433;padding:8px 10px;border-radius:6px;cursor:pointer;font:inherit}
.cs-menu button.on{background:#e6eefb;font-weight:600}.cs-menu small{color:#8a97aa}
.cs-main{padding:18px 24px;max-width:1100px}
button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #1d5fd1;background:#1d5fd1;color:#fff;cursor:pointer}
button.ghost{background:none;color:inherit;border-color:#7d8da6}button.link{background:none;border:0;color:#1d5fd1;padding:0;text-decoration:underline}
button:disabled{opacity:.5;cursor:default}
.cs-grid{border-collapse:collapse}.cs-grid th,.cs-grid td{border:1px solid #dde4ee;padding:4px 7px;text-align:center;font-size:12px}
.cs-grid td.ok{background:#e3f5e8;color:#17703a}.cs-grid td.miss{color:#98a3b5}
.cs-list{border-collapse:collapse;width:100%;background:#fff}.cs-list th,.cs-list td{border-bottom:1px solid #e6ebf2;padding:6px 8px;text-align:left;vertical-align:top}
.cs-list tr.excluded td{color:#8a97aa;text-decoration:line-through}
.cs-drop,.cs-card{background:#fff;border:1px dashed #9fb3d1;border-radius:8px;padding:12px;margin:10px 0}.cs-card{border-style:solid;border-color:#dde4ee;flex:1}
.cs-cards{display:flex;gap:16px;margin:18px 0}.cs-start{max-width:900px;margin:40px auto;padding:0 20px}
.cs-msg{background:#fff4d6;border:1px solid #e8cf86;padding:6px 10px;border-radius:6px;margin:6px 0}
label{display:block;margin:8px 0}label input,label select{display:block;margin-top:3px;padding:5px;min-width:260px}
.muted{color:#6c7a90}
.cs-tiles{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
.cs-tile{display:flex;flex-direction:column;align-items:flex-start;min-width:150px;background:#fff;color:#1a2433;border:1px solid #dde4ee;padding:8px 12px;text-align:left}
.cs-tile span{font-size:12px;color:#6c7a90}.cs-tile b{font-size:18px}.cs-tile:disabled{opacity:1;cursor:default}
.cs-status{display:flex;gap:12px;align-items:center;padding:8px 12px;border-radius:8px;background:#fff;border:1px solid #dde4ee;margin:8px 0}
.cs-status.has-exceptions{border-color:#e8cf86;background:#fff9e6}.cs-status.reviewed{border-color:#9bd3ac;background:#eefaf1}.cs-status.missing-files{border-color:#e6b0b0;background:#fff1f1}
.tag{display:inline-block;background:#e6eefb;border-radius:10px;padding:1px 8px;font-size:12px}
tr.orphan td{color:#a15c00}.ok-text{color:#17703a}td.num{text-align:right;font-variant-numeric:tabular-nums}
#pcSearch{padding:5px;min-width:300px;margin:6px 0}
`;
