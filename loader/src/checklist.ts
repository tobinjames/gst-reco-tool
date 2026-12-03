// Client checklist: one page for the whole client, across the tabs. Which files are loaded, which months of GSTR-1 / 2B / 3B are
// missing, and how much of each tab is still open. Pure HTML from plain data (checklistHtml), so it can be tested without a page.
import { NEEDS } from './wizard';
import { TABS, TabId } from './tabs';
import { esc } from './util';

export const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
export type Level = 'ok' | 'warn' | 'bad';
export interface CheckFile {
  kind: string;
  name: string;
  /** return periods (MMYYYY) the file covers */
  periods: string[];
  fromWp?: boolean;
}
export interface CheckIn {
  gstin: string;
  legal: string;
  fy: string;
  files: CheckFile[];
  /** files of another GSTIN, ignored everywhere */
  otherGstin: number;
<<<<<<< HEAD
  /** the workpapers a client pack would hold */
  pack?: { tab: TabId; name: string; from: 'built' | 'loaded' }[];
=======
>>>>>>> origin/main
  /** what each tab's Results step says (null = not run yet) */
  status: Record<TabId, { level: Level; text: string } | null>;
}
/** the 12 return periods of a financial year */
export const periodsOfFy = (fy: string) =>
  [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => String(m).padStart(2, '0') + (m >= 4 ? fy.slice(0, 4) : String(+fy.slice(0, 4) + 1)),
  );

const RETURNS = ['GSTR-1', 'GSTR-2B', 'GSTR-3B'] as const;

export interface Todo {
  tab: TabId | '';
  text: string;
}
/** what is still to do for this client, in order */
export function todoOf(c: CheckIn): Todo[] {
  const out: Todo[] = [];
  const ps = periodsOfFy(c.fy);
  for (const t of Object.keys(TABS) as TabId[]) {
    for (const n of NEEDS[t]) {
      if (n.optional) continue;
      if (!n.kinds.some(k => c.files.some(f => f.kind === k))) out.push({ tab: t, text: `${TABS[t].name}: add ${n.label}` });
    }
  }
  for (const r of RETURNS) {
    const have = new Set(c.files.filter(f => f.kind === r).flatMap(f => f.periods));
    if (!have.size) continue;
    const idx = ps.map((p, i) => (have.has(p) ? i : -1)).filter(i => i >= 0);
    const miss = ps.slice(Math.min(...idx), Math.max(...idx) + 1).filter(p => !have.has(p));
    if (miss.length) out.push({ tab: '', text: `${r}: missing ${miss.map(p => MONTHS[ps.indexOf(p)]).join(', ')}` });
  }
  for (const t of Object.keys(TABS) as TabId[]) {
    const s = c.status[t];
    if (s && s.level !== 'ok') out.push({ tab: t, text: `${TABS[t].name}: ${s.text}` });
  }
  return out;
}

export function checklistHtml(c: CheckIn): string {
  const ps = periodsOfFy(c.fy);
  const grid = RETURNS.map(r => {
    const have = new Set(c.files.filter(f => f.kind === r).flatMap(f => f.periods));
    const idx = ps.map((p, i) => (have.has(p) ? i : -1)).filter(i => i >= 0);
    const [a, b] = idx.length ? [Math.min(...idx), Math.max(...idx)] : [-1, -1];
    const cells = ps
      .map((p, i) =>
        have.has(p) ? '<td class="cv ok">✓</td>' : i > a && i < b ? '<td class="cv miss">✕</td>' : '<td class="cv na">·</td>',
      )
      .join('');
    return `<tr><th class="cvl">${r}<span>${have.size} of 12</span></th>${cells}</tr>`;
  }).join('');
  const tabs = (Object.keys(TABS) as TabId[])
    .map(t => {
      const needs = NEEDS[t]
        .map(n => {
          const have = c.files.filter(f => n.kinds.includes(f.kind)).length;
          const mark = have ? '✓' : n.optional ? '○' : '✕';
          return `<li class="${have ? 'ok' : n.optional ? 'opt' : 'miss'}"><span class="ck">${mark}</span> ${esc(n.label)}${n.optional ? ' <span class="muted">(optional)</span>' : ''}${have ? ` <span class="muted">${have} file${have > 1 ? 's' : ''}</span>` : ''}</li>`;
        })
        .join('');
      const s = c.status[t];
      const st = s
        ? `<p class="ck-st ${s.level}"><b>${s.level === 'ok' ? 'All clear' : s.level === 'warn' ? 'Check these' : 'Needs attention'}:</b> ${esc(s.text)}</p>`
        : '<p class="ck-st none">Not run yet for this client.</p>';
      return `<div class="ck-tab"><h3>${esc(TABS[t].name)}</h3><ul class="ck-needs">${needs}</ul>${st}<button type="button" class="small ghost" data-ck-tab="${t}">Open ${esc(TABS[t].name)}</button></div>`;
    })
    .join('');
  const todo = todoOf(c);
  return `<div class="ck-wrap">
    <div class="ck-head"><div><h2>Client checklist</h2><p class="muted">${esc(c.legal) || 'Client'} · ${esc(c.gstin) || 'GSTIN not set yet'} · FY ${esc(c.fy)} · ${c.files.length} file${c.files.length === 1 ? '' : 's'} loaded</p></div><button type="button" class="small" id="ckClose">Back to the tool</button></div>
    ${c.otherGstin ? `<p class="warn-error">${c.otherGstin} file(s) of another GSTIN are ignored in every tab.</p>` : ''}
    <h3>Still to do</h3>
    ${todo.length ? `<ul class="ck-todo">${todo.map(t => `<li>${t.tab ? `<button type="button" class="link" data-ck-tab="${t.tab}">${esc(t.text)}</button>` : esc(t.text)}</li>`).join('')}</ul>` : '<p class="ok-text">Nothing outstanding: every file is loaded, no month is missing and every tab is clear.</p>'}
    <h3>Return months loaded</h3>
    <table class="cov"><tr><th class="cvl">Return</th>${MONTHS.map(m => `<th class="cvh">${m}</th>`).join('')}</tr>${grid}</table>
    <p class="muted">✕ is a month missing between the first and last month loaded. Quarterly GSTR-1 counts for its three months.</p>
<<<<<<< HEAD
    ${packHtml(c)}
    <h3>By tab</h3><div class="ck-tabs">${tabs}</div></div>`;
}

/** the client pack: one zip of every tab's workpaper, restoring all of them at once when dropped */
function packHtml(c: CheckIn): string {
  const have = new Map((c.pack ?? []).map(p => [p.tab, p]));
  const rows = (Object.keys(TABS) as TabId[])
    .map(t => {
      const p = have.get(t);
      return `<li class="${p ? 'ok' : 'miss'}"><span class="ck">${p ? '✓' : '○'}</span> ${esc(TABS[t].name)}: ${p ? `${esc(p.name)} <span class="muted">(${p.from === 'built' ? 'built in this session' : 'dropped in'})</span>` : '<span class="muted">no workpaper yet: build it on the tab first</span>'}</li>`;
    })
    .join('');
  return `<h3>Client pack</h3><p class="muted">One file for this client and year. Drop it into the Loader later and every tab comes back with its settings, your decisions and its source files.</p>
    <ul class="ck-needs">${rows}</ul>
    <button type="button" class="small" id="ckPack" ${have.size ? '' : 'disabled'}>Download client pack${have.size ? ` (${have.size} workpaper${have.size > 1 ? 's' : ''})` : ''}</button>`;
}
=======
    <h3>By tab</h3><div class="ck-tabs">${tabs}</div></div>`;
}
>>>>>>> origin/main
