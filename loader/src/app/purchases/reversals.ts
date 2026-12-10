// ITC reversals not tied to one invoice (rule 38, 43, 37 on a payable, section 17(5) true-ups): lines the person types, kept in the
// case as `reversal` decisions and written to the Reversals sheet of the ITC and GSTR-9 workbooks. A line is usable once it has a
// month, a rule that is a reversal and an amount; the others are shown and not written.
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import { TREATMENTS, treatByLabel } from '../../engine/purchases/gstr9cat';
import { bridgeMonths } from '../../engine/annual/build/itc';
import { MON3, esc, inr } from '../../lib/util';
import { decAttr } from '../dec';

export interface RevLine {
  /** MM/YYYY */
  period: string;
  /** a treatment label that reverses credit */
  rule: string;
  narration: string;
  /** CGST, SGST, IGST, Cess */
  amt: number[];
}
export const MAX_REV_LINES = 100;
export const REV_HEADS = ['CGST', 'SGST', 'IGST', 'Cess'];
const REV_TREAT = TREATMENTS.filter(t => t.rev);
export const lineOk = (l: RevLine) => !!l.period && !!treatByLabel(l.rule)?.rev && l.amt.length === 4 && l.amt.some(x => x !== 0);
/** the lines the case holds, with their decision keys, in the order they were added */
export const reversalLines = (c: Case) =>
  decisionsOf(c, 'purchases', 'reversal').map(d => ({ key: d.key, line: d.value as RevLine }));
/** what the workbook builders take: undefined when there is none (the workbook's own Reversals sheet is then left as it is) */
export function reversalsFor(c: Case): RevLine[] | undefined {
  const ok = reversalLines(c)
    .map(x => x.line)
    .filter(lineOk);
  return ok.length ? ok : undefined;
}
const monthLabel = (m: string) => `${MON3[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
export function reversalsPanel(c: Case): string {
  const L = reversalLines(c);
  const rows = L.map(
    ({ key, line: l }) =>
      `<tr class="${lineOk(l) ? '' : 'orphan'}"><td>${esc(monthLabel(l.period))}</td><td>${esc(l.rule)}</td><td>${esc(l.narration)}</td>${l.amt.map(a => `<td class="num">${a ? esc(inr(a)) : ''}</td>`).join('')}<td><button class="link" ${decAttr({ section: 'purchases', kind: 'reversal', key, value: null })}>remove</button></td></tr>`,
  );
  const sum = REV_HEADS.map((_, h) => L.filter(x => lineOk(x.line)).reduce((a, x) => a + x.line.amt[h], 0));
  return `<h3>ITC reversals</h3><p class="muted">Reversals of credit that are not tied to one invoice. They go into the Reversals sheet of the ITC and GSTR-9 workbooks.</p>
  ${L.length ? `<table class="cs-list"><tr><th>Month</th><th>Rule</th><th>Narration</th>${REV_HEADS.map(h => `<th>${h}</th>`).join('')}<th></th></tr>${rows.join('')}<tr><td colspan="3"><b>Total (lines ready to write)</b></td>${sum.map(v => `<td class="num"><b>${esc(inr(v))}</b></td>`).join('')}<td></td></tr></table>` : '<p class="muted">No reversals yet.</p>'}
  <div class="cs-drop"><label>Month <select id="rvMonth"><option value="">Month…</option>${bridgeMonths(c.client.fy)
    .map(m => `<option value="${m}">${esc(monthLabel(m))}</option>`)
    .join('')}</select></label>
  <label>Rule <select id="rvRule"><option value="">Rule…</option>${REV_TREAT.map(t => `<option value="${esc(t.label)}">${esc(t.label)}</option>`).join('')}</select></label>
  <label>What is reversed <input id="rvNarr"></label>
  ${REV_HEADS.map((h, k) => `<label>${h} <input id="rvAmt${k}" inputmode="decimal" placeholder="0"></label>`).join('')}
  <button id="rvAddLine" ${L.length >= MAX_REV_LINES ? 'disabled' : ''}>Add the reversal</button> <span id="rvLineErr" class="muted"></span></div>`;
}
