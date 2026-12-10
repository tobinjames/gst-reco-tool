// Reviewer summary, step 2: the list a reviewer works through (inside the GSTR-9 summary, tab "Reviewer summary").
// Answers (Open / Explained / Accepted + a remark) are kept in the browser per GSTIN and year; nothing is stored in the workbook yet.
import { esc, inr } from '../../lib/util';
import {
  SEVERITY_LABEL,
  SOURCE_LABEL,
  sortFindings,
  tally,
  type Dispositions,
  type Finding,
  type Form,
  type Severity,
} from './findings';

const verdict = (fs: Finding[], d: Dispositions, form: Form) => {
  const t = tally(fs, d, form);
  const cls = t.must ? 'bad' : t.explain ? 'warn' : 'ok';
  const word = t.must ? `${t.must} must fix` : t.explain ? `${t.explain} to explain` : 'nothing open';
  return `<div class="rv-card" data-rvform="${form}"><h4>${form === '9' ? 'GSTR-9' : 'GSTR-9C'} <span class="rv-pill ${cls}">${word}</span></h4>
    <div class="rv-nums"><div><b>${t.must}</b><small>Must fix</small></div><div><b>${t.explain}</b><small>To explain</small></div><div><b>${t.info}</b><small>For information</small></div><div><b>${t.signed}</b><small>Signed off</small></div></div></div>`;
};

const findingHtml = (f: Finding, d: Dispositions) => {
  const a = d[f.id];
  const where = `Annual workbook › ${f.target.sheet}${f.target.row ? ` row ${f.target.row}` : ''}`;
  return `<div class="rv-f" data-fid="${esc(f.id)}" data-form="${f.form}" data-sev="${f.severity}" data-src="${f.source}">
    <i class="rv-dot ${f.severity}"></i>
    <div class="rv-t"><b><span class="rv-code">${esc(f.code)}</span>${esc(f.title)}</b>
      <span class="muted">${esc(f.action)}</span>${f.detail ? `<span class="muted">${esc(f.detail)}</span>` : ''}
      <div class="rv-tags">${f.tables.map(t => `<span class="rv-tag">${esc(t)}</span>`).join('')}<span class="rv-tag">${f.form === '9' ? 'GSTR-9' : 'GSTR-9C'}</span><span class="rv-tag">${esc(SOURCE_LABEL[f.source])}</span></div>
      <div class="muted rv-where">${esc(where)}</div>
      <input class="rv-remark" type="text" placeholder="Reviewer remark" value="${esc(a?.r ?? '')}" /></div>
    <div class="rv-amt">${Math.abs(f.amount) >= 0.005 ? (f.unit === 'count' ? String(f.amount) : inr(f.amount)) : ''}</div>
    <select class="rv-ans"><option${!a || a.s === 'Open' ? ' selected' : ''}>Open</option><option${a?.s === 'Explained' ? ' selected' : ''}>Explained</option><option${a?.s === 'Accepted' ? ' selected' : ''}>Accepted</option></select></div>`;
};

export function reviewerHtml(findings: Finding[], d: Dispositions, passed: number): string {
  const fs = sortFindings(findings);
  const groups = (['must', 'explain', 'info'] as Severity[])
    .map(s => ({ s, xs: fs.filter(f => f.severity === s) }))
    .filter(g => g.xs.length)
    .map(g => `<div class="rv-grp">${SEVERITY_LABEL[g.s]} (${g.xs.length})</div>${g.xs.map(f => findingHtml(f, d)).join('')}`)
    .join('');
  return `<div class="rv" data-rv>
    <div class="rv-cards">${verdict(fs, d, '9')}${verdict(fs, d, '9C')}</div>
    <p class="muted">Nothing here stops the JSON. Signed off = answered Explained or Accepted. ${passed} checks passed. Answers are kept in this browser for this client and year.</p>
    <div class="rv-filters"><span class="muted">Form</span><button type="button" class="rv-chip on" data-rvf="form" data-v="">All</button><button type="button" class="rv-chip" data-rvf="form" data-v="9">GSTR-9</button><button type="button" class="rv-chip" data-rvf="form" data-v="9C">GSTR-9C</button>
      <span class="muted" style="margin-left:12px">Show</span><button type="button" class="rv-chip on" data-rvf="st" data-v="open">Open</button><button type="button" class="rv-chip" data-rvf="st" data-v="">All</button></div>
    ${groups || '<p class="muted">Nothing to look at here.</p>'}</div>`;
}

/** filters, answers and remarks of a rendered list; `save` receives every change */
export function wireReviewer(root: HTMLElement, d: Dispositions, save: (d: Dispositions) => void) {
  const rv = root.querySelector<HTMLElement>('[data-rv]');
  if (!rv) return;
  const fil = { form: '', st: 'open' };
  const rows = () => [...rv.querySelectorAll<HTMLElement>('.rv-f')];
  const answered = (el: HTMLElement) => {
    const s = el.querySelector<HTMLSelectElement>('.rv-ans')!.value;
    return s === 'Explained' || s === 'Accepted';
  };
  const apply = () => {
    for (const el of rows()) el.hidden = !!(fil.form && el.dataset.form !== fil.form) || (fil.st === 'open' && answered(el));
    for (const form of ['9', '9C'] as Form[]) {
      const mine = rows().filter(e => e.dataset.form === form);
      const open = (s: string) => mine.filter(e => e.dataset.sev === s && !answered(e)).length;
      const nums = rv.querySelectorAll<HTMLElement>(`[data-rvform="${form}"] .rv-nums b`);
      if (nums.length === 4) {
        nums[0].textContent = String(open('must'));
        nums[1].textContent = String(open('explain'));
        nums[2].textContent = String(open('info'));
        nums[3].textContent = String(mine.filter(answered).length);
      }
    }
  };
  rv.querySelectorAll<HTMLElement>('.rv-chip').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.rvf as 'form' | 'st';
      fil[k] = b.dataset.v ?? '';
      rv.querySelectorAll<HTMLElement>(`.rv-chip[data-rvf="${k}"]`).forEach(x => x.classList.toggle('on', x === b));
      apply();
    };
  });
  const record = (el: HTMLElement) => {
    const id = el.dataset.fid!;
    const s = el.querySelector<HTMLSelectElement>('.rv-ans')!.value as 'Open' | 'Explained' | 'Accepted';
    const r = el.querySelector<HTMLInputElement>('.rv-remark')!.value.trim();
    if (s === 'Open' && !r) delete d[id];
    else d[id] = { s, r };
    save(d);
  };
  for (const el of rows()) {
    el.querySelector<HTMLSelectElement>('.rv-ans')!.onchange = () => {
      record(el);
      apply();
    };
    el.querySelector<HTMLInputElement>('.rv-remark')!.onchange = () => record(el);
  }
  apply();
}
