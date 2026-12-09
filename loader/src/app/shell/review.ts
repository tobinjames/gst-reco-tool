// Review & export: who decided what and when (the decision log, with undo), reviewer notes, what is reviewed, and the reports
// that are built from the case. A pure function: case in, HTML out (every value escaped).
import { isReviewed } from '../../case/commands';
import { effective } from '../../case/decisions';
import type { Case, Decision, SectionId } from '../../case/types';
import { esc } from '../../lib/util';

export const REVIEW_SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'purchases', label: 'Purchases' },
  { id: 'sales', label: 'Sales' },
  { id: 'ledgers', label: 'GST ledgers' },
  { id: 'annual', label: 'Annual return' },
];
const KIND_TEXT: Record<string, string> = {
  match: 'matched by hand',
  'keep-apart': 'kept apart',
  rcm: 'marked reverse charge',
  ineligible: 'marked ineligible',
  blocked: 'marked blocked u/s 17(5)',
  urd: 'unregistered supplier',
  'supplier-alias': 'supplier name matched to a GSTIN',
  category: 'GSTR-9 category',
  reversal: 'ITC reversal',
};
const kindText = (k: string) => KIND_TEXT[k] ?? k;
const valueText = (v: unknown) =>
  v === null || v === undefined || v === '' ? '' : typeof v === 'string' ? v : JSON.stringify(v);

/** every decision with what became of it: in force, undone, replaced by a later one, or an undo itself */
export function decisionLog(c: Case): { d: Decision; state: 'in force' | 'undone' | 'replaced' | 'undo'; undoable: boolean }[] {
  const live = new Set(effective(c.decisions).map(d => d.id));
  const undone = new Set<string>();
  for (let i = c.decisions.length - 1; i >= 0; i--) {
    const d = c.decisions[i];
    if (undone.has(d.id)) continue;
    if (d.undoes) undone.add(d.undoes);
  }
  return c.decisions.map(d => {
    if (d.undoes) return { d, state: 'undo' as const, undoable: !undone.has(d.id) };
    if (undone.has(d.id)) return { d, state: 'undone' as const, undoable: false };
    if (live.has(d.id)) return { d, state: 'in force' as const, undoable: true };
    return { d, state: 'replaced' as const, undoable: false };
  });
}

export function reviewHtml(c: Case, busy = ''): string {
  const sections = REVIEW_SECTIONS.map(s => {
    const on = isReviewed(c, s.id);
    const last = [...c.reviews].reverse().find(r => r.section === s.id && r.month === undefined);
    return `<tr><td>${esc(s.label)}</td><td class="${on ? 'ok-text' : 'muted'}">${on ? 'Reviewed' : 'Not reviewed'}${last ? ` <span class="muted">by ${esc(last.by)}, ${esc(last.at)}</span>` : ''}</td>
    <td><button class="${on ? 'ghost' : ''}" data-review="${s.id}">${on ? 'Withdraw review' : 'Mark reviewed'}</button></td></tr>`;
  });
  const notes = [...c.notes]
    .reverse()
    .map(
      n =>
        `<tr><td>${esc(scopeLabel(n.scope))}</td><td>${esc(n.text)}</td><td class="muted">${esc(n.by)}<br>${esc(n.at)}</td></tr>`,
    );
  const log = decisionLog(c)
    .reverse()
    .map(
      ({ d, state, undoable }) =>
        `<tr class="${state === 'in force' ? '' : 'excluded'}"><td>${esc(d.id)}</td><td>${esc(d.section)}</td><td>${esc(
          d.undoes ? `reversed ${d.undoes}` : kindText(d.kind),
        )}</td><td>${esc(d.key)}</td><td>${esc(valueText(d.value))}${d.remark ? ` <span class="muted">${esc(d.remark)}</span>` : ''}</td><td class="muted">${esc(d.by)}<br>${esc(d.at)}</td><td>${esc(state)}</td><td>${undoable ? `<button class="link" data-undo="${esc(d.id)}">undo</button>` : ''}</td></tr>`,
    );
  const hist = [...c.history]
    .reverse()
    .slice(0, 50)
    .map(
      h =>
        `<tr><td class="muted">${esc(h.at)}</td><td>${esc(h.by)}</td><td>${esc(h.what)}</td><td>${esc(h.detail ?? '')}</td></tr>`,
    );
  return `<h2>Review &amp; export</h2>
  <h3>Reviewed</h3><table class="cs-list"><tr><th>Section</th><th>State</th><th></th></tr>${sections.join('')}</table>
  <h3>Reports built from this case</h3>
  <p><button id="rvItc">Download the ITC reconciliation workbook</button> <button id="rvFlow">Download the GST ledger flow workbook</button> <button id="rvRev">Download the Revenue reconciliation workbook</button> <span class="muted">ITC: from the GSTR-2B files, the purchase register and your decisions. Flow: from the portal and books ledgers, your account types and line changes (with the 2B when it is loaded). Revenue: from the sales register, GSTR-1 and GSTR-3B, with your reasons and B2CS months. The GSTR-9 workbook is on the Annual return screen.</span></p>
  <div id="rvOut">${busy ? `<span class="muted">${esc(busy)}</span>` : ''}</div>
  <h3>Notes</h3>
  <div class="cs-drop"><label>About <select id="rvScope"><option value="case">The whole case</option>${REVIEW_SECTIONS.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('')}</select></label>
  <label>Note <textarea id="rvText" rows="3" style="display:block;width:100%;max-width:560px"></textarea></label><button id="rvAdd">Add note</button></div>
  <table class="cs-list">${notes.join('') || '<tr><td class="muted">No notes yet.</td></tr>'}</table>
  <h3>Decision log</h3><p class="muted">Every decision made on this case, newest first. Undoing adds a line; nothing is erased.</p>
  <table class="cs-list"><tr><th>#</th><th>Section</th><th>Decision</th><th>Item</th><th>Value</th><th>By, when</th><th>State</th><th></th></tr>${log.join('') || '<tr><td colspan="8" class="muted">No decisions yet.</td></tr>'}</table>
  <h3>What happened to the case</h3><table class="cs-list">${hist.join('') || '<tr><td class="muted">Nothing yet.</td></tr>'}</table>`;
}
const scopeLabel = (s: string) => REVIEW_SECTIONS.find(x => x.id === s)?.label ?? (s === 'case' ? 'The whole case' : s);
