// "Reversals" card of the ITC tab (Dec 2026): reversals of ITC that are not tied to one invoice (rule 38, 43, 37 on a whole
// payable, section 17(5) true-ups, ...). The lines go into the Reversals sheet of the workbook; the Rule42 calculator stays in Excel.
import { esc, inr } from '../lib/util';
import { TREATMENTS, treatByLabel } from '../engine/purchases/gstr9cat';
import { bridgeMonths, type InFile } from '../engine/annual/build';
import { readReversals, type ReversalLine } from '../engine/purchases/reversals';
import { Reader } from '../io/xlsx';

export type RevLine = Pick<ReversalLine, 'period' | 'rule' | 'narration' | 'amt'>;
export const MAX_REV_LINES = 100;
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m: string) => `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
const HEADS = ['CGST', 'SGST', 'IGST', 'Cess'];
const REV_TREAT = TREATMENTS.filter(t => t.rev);

/** a line is usable once it has a month, a rule and an amount; the others are shown but not written */
export const lineOk = (l: RevLine) => !!l.period && !!treatByLabel(l.rule)?.rev && l.amt.some(x => x !== 0);

export class ReversalsCard {
  /** null until the user touches the card: then the workbook's own lines are left as they are */
  private lines: RevLine[] | null = null;
  private loaded: RevLine[] = [];
  private sig = '';
  private hasWp = false;
  constructor(
    private card: HTMLElement,
    private box: HTMLElement,
    private inputs: () => { fy: string; files: InFile[]; active: boolean; annual?: boolean },
  ) {
    box.addEventListener('input', e => this.onInput(e));
    box.addEventListener('click', e => this.onClick(e));
  }

  /** what the build writes: undefined while the card is untouched */
  value(): RevLine[] | undefined {
    if (this.inputs().annual && this.hasWp) return undefined;
    return this.lines ? this.lines.filter(lineOk) : undefined;
  }

  async refresh() {
    const inp = this.inputs();
    this.card.style.display = inp.active ? '' : 'none';
    if (!inp.active) return;
    const wbf = inp.files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook' && f.bytes);
    const sig = inp.fy + '|' + (inp.annual ? 'a' : 'i') + '|' + (wbf?.hash || wbf?.name || '');
    if (sig !== this.sig) {
      this.sig = sig;
      this.lines = null;
      this.loaded = [];
      this.hasWp = !!wbf;
      if (wbf)
        try {
          const rv = await readReversals(await Reader.open(wbf.bytes!));
          this.loaded = rv.lines
            .filter(l => l.source === 'Reversals')
            .map(({ period, rule, narration, amt }) => ({ period, rule, narration, amt }));
        } catch {
          /* an older workbook without the sheet: nothing to read back */
        }
    }
    this.draw();
  }

  private cur(): RevLine[] {
    return this.lines ?? this.loaded;
  }
  private edit(): RevLine[] {
    return (this.lines ||= this.cur().map(l => ({ ...l, amt: [...l.amt] })));
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    const i = +(t.dataset.i ?? -1);
    if (i < 0 || !t.dataset.f) return;
    const l = this.edit()[i];
    if (!l) return;
    const f = t.dataset.f;
    if (f === 'period') l.period = t.value;
    else if (f === 'rule') l.rule = t.value;
    else if (f === 'narration') l.narration = t.value;
    else l.amt[+f] = Math.round((parseFloat(t.value.replace(/,/g, '')) || 0) * 100) / 100;
    if (t.tagName === 'SELECT') this.draw();
    else this.totals();
  }
  private onClick(e: Event) {
    const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!t) return;
    const a = t.dataset.act;
    if (a === 'add') {
      if (this.edit().length >= MAX_REV_LINES) return;
      this.edit().push({ period: '', rule: '', narration: '', amt: [0, 0, 0, 0] });
    } else if (a === 'del') this.edit().splice(+(t.dataset.i ?? -1), 1);
    else if (a === 'undo') this.lines = null;
    this.draw();
  }

  private totals() {
    const el = this.box.querySelector('[data-tot]');
    if (!el) return;
    const ok = this.cur().filter(lineOk);
    const sum = HEADS.map((_, h) => ok.reduce((a, l) => a + l.amt[h], 0));
    el.innerHTML = `Total reversed (lines ready to write): ${HEADS.map((n, h) => `${n} ${inr(sum[h])}`).join(' · ')}`;
  }

  private draw() {
    const { fy, annual } = this.inputs();
    // Annual return: the lines of a loaded Input Reco workpaper are used as they are; they are changed in Input Reco
    if (annual && this.hasWp) {
      this.box.innerHTML = `<p>Using the reversals saved in the Input Reco workpaper: <b>${this.loaded.length} line(s)</b>${this.loaded.length ? ` (${HEADS.map((n, h) => `${n} ${inr(this.loaded.reduce((a, l) => a + l.amt[h], 0))}`).join(' · ')})` : ''}, plus the rule 42 reversal on its Rule42 sheet. To change them, open the Input Reco tab.</p>`;
      return;
    }
    const months = bridgeMonths(fy);
    const L = this.cur();
    const opt = (v: string, l: string, sel: string) =>
      `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`;
    const rows = L.map(
      (l, i) => `<tr${lineOk(l) ? '' : ' class="warnrow"'}>
        <td><select data-i="${i}" data-f="period"><option value="">Month…</option>${months.map(m => opt(m, monthLabel(m), l.period)).join('')}${
          l.period && !months.includes(l.period) ? opt(l.period, l.period + ' (outside the year)', l.period) : ''
        }</select></td>
        <td><select data-i="${i}" data-f="rule"><option value="">Rule…</option>${REV_TREAT.map(t => opt(t.label, t.label, l.rule)).join('')}</select></td>
        <td><input data-i="${i}" data-f="narration" value="${esc(l.narration)}" placeholder="What is reversed" /></td>
        ${HEADS.map((h, k) => `<td><input class="r" inputmode="decimal" data-i="${i}" data-f="${k}" value="${l.amt[k] ? l.amt[k] : ''}" placeholder="${h}" /></td>`).join('')}
        <td><button class="small ghost" data-act="del" data-i="${i}" title="Remove this line">×</button></td></tr>`,
    ).join('');
    this.box.innerHTML = `${
      L.length
        ? `<div class="tablewrap"><table class="rv dense revtbl"><thead><tr><th>Month</th><th>Rule</th><th>Narration</th>${HEADS.map(h => `<th class="r">${h}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : '<p class="muted">No reversals yet.</p>'
    }
      <div class="row" style="margin-top:8px"><button class="small" data-act="add"${L.length >= MAX_REV_LINES ? ' disabled' : ''}>Add a reversal</button>${
        this.lines && this.loaded.length
          ? '<button class="small ghost" data-act="undo">Back to the lines saved in the workbook</button>'
          : ''
      }<span class="muted" data-tot></span></div>
      ${L.some(l => !lineOk(l)) ? '<p class="muted small">Lines marked in colour need a month, a rule and an amount before they are written.</p>' : ''}`;
    this.totals();
  }
}
