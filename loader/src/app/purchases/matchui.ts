// The "Matching rules" card of the Purchases set-up: preset, the six rules, tolerances, supplier-name similarity and the vendor-name
// keywords. Pure HTML in, one settings object out (no DOM access except reading the form).
import { MATCH_PRESETS, type MatchOptions } from '../../engine/purchases/recon';
import { esc } from '../../lib/util';
import type { Case } from '../../case/types';
import { matchSettings, presetName, type MatchSettings } from '../matching';

const RULES: [keyof MatchOptions['rules'], string, string][] = [
  ['exact', 'Same invoice number', 'Same supplier GSTIN and invoice number, ignoring punctuation, spaces and case'],
  ['digits', 'Same digits of the number', 'The digits agree (INV-0045 = 45) and the amounts are within tolerance'],
  ['tail', 'Last digits of the number', 'One number ends with the other, or the last 3 or more digits agree'],
  ['dateAmt', 'GSTIN, date and amount', 'Same GSTIN, dates within the window, same amounts; the number is ignored'],
  ['otherGstin', 'Number and amount, GSTIN differs', 'Same number and amount but a different supplier GSTIN'],
  ['supplierTotal', 'Supplier totals', "A supplier's leftover documents agree in total on both sides"],
];
const field = (label: string, hint: string, control: string) =>
  `<label class="wp-field"><span class="wp-field__label">${esc(label)}</span>${control}<span class="wp-field__hint">${esc(hint)}</span></label>`;

export function matchCardHtml(c: Case): string {
  const s = matchSettings(c, 'itc');
  const cur = presetName(s.match);
  return `<div class="wp-card" id="msCard"><div class="wp-card__head"><h3 class="wp-card__title">Matching rules for purchases</h3>
  <span class="wp-badge wp-badge--brand">${esc(cur)}</span></div>
  <p class="muted">How a purchase register line is paired with a GSTR-2B line. Pick a preset, or change any rule.</p>
  <div class="wp-seg" role="group" aria-label="Preset">${Object.keys(MATCH_PRESETS)
    .map(k => `<button type="button" class="${k === cur ? 'is-on' : ''}" data-ms-preset="${esc(k)}">${esc(k)}</button>`)
    .join('')}</div>
  <div>${RULES.map(
    ([k, l, h], i) =>
      `<label style="display:flex;gap:10px;align-items:flex-start;margin:6px 0"><input type="checkbox" data-ms-rule="${k}" ${s.match.rules[k] ? 'checked' : ''}><span><b>${i + 1} · ${esc(l)}</b><br><span class="muted">${esc(h)}</span></span></label>`,
  ).join('')}</div>
  <div style="display:flex;gap:16px;flex-wrap:wrap">
  ${field('Tolerance (₹)', 'Amounts within this many rupees are equal', `<input class="wp-input" type="number" min="0" step="0.5" data-ms="tol" value="${s.match.tol}">`)}
  ${field('Tolerance (%)', 'Extra tolerance for rules 2 and 3, as a % of the amount', `<input class="wp-input" type="number" min="0" step="0.5" data-ms="pct" value="${s.match.pct}">`)}
  ${field('Date window (± days)', 'Used by rule 4', `<input class="wp-input" type="number" min="0" step="1" data-ms="days" value="${s.match.days}">`)}
  ${field('Amounts compared', 'What must agree for a match', `<select class="wp-select" data-ms="compare"><option value="both" ${s.match.compare === 'both' ? 'selected' : ''}>Taxable value and tax</option><option value="tax" ${s.match.compare === 'tax' ? 'selected' : ''}>Tax only</option></select>`)}
  ${field('Supplier name similarity (%)', 'A books name without GSTIN is suggested a 2B supplier at least this similar', `<input class="wp-input" type="number" min="30" max="100" step="1" data-ms="supNameMin" value="${s.supNameMin}">`)}
  </div>
  <h3 class="wp-card__title">Vendor-name keywords <span class="muted" style="font-weight:400">(GSTR-9 treatment)</span></h3>
  <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-ms="kwOn" ${s.kw.on ? 'checked' : ''}> Use keywords to default an invoice's GSTR-9 treatment</label>
  <div style="display:flex;gap:16px;flex-wrap:wrap">
  ${field('Blocked credit, section 17(5)', 'One keyword per line', `<textarea class="wp-input" rows="4" data-ms="kwBlocked">${esc(s.kw.blocked.join('\n'))}</textarea>`)}
  ${field('Ineligible', 'One keyword per line', `<textarea class="wp-input" rows="4" data-ms="kwIneligible">${esc(s.kw.ineligible.join('\n'))}</textarea>`)}
  </div></div>`;
}

const lines = (v: string) =>
  v
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean);
/** the settings now shown in the card; `preset` replaces the options by that preset first */
export function readMatchForm(root: ParentNode, c: Case, preset?: string): MatchSettings {
  const cur = matchSettings(c, 'itc');
  const val = (k: string) =>
    (root.querySelector(`[data-ms="${k}"]`) as HTMLInputElement | HTMLTextAreaElement | null)?.value ?? '';
  const n = (k: string, d: number) => (val(k) === '' || !Number.isFinite(+val(k)) ? d : +val(k));
  const chosen = preset ? MATCH_PRESETS[preset] : undefined;
  const rules = { ...cur.match.rules };
  for (const [k] of RULES)
    rules[k] = (root.querySelector(`[data-ms-rule="${k}"]`) as HTMLInputElement | null)?.checked ?? rules[k];
  const match: MatchOptions = chosen
    ? chosen
    : {
        rules,
        tol: Math.max(0, n('tol', cur.match.tol)),
        pct: Math.max(0, n('pct', cur.match.pct)),
        days: Math.max(0, Math.round(n('days', cur.match.days))),
        compare: val('compare') === 'tax' ? 'tax' : 'both',
      };
  return {
    match,
    supNameMin: Math.min(100, Math.max(30, n('supNameMin', cur.supNameMin))),
    kw: {
      on: (root.querySelector('[data-ms="kwOn"]') as HTMLInputElement | null)?.checked ?? cur.kw.on,
      blocked: root.querySelector('[data-ms="kwBlocked"]') ? lines(val('kwBlocked')) : cur.kw.blocked,
      ineligible: root.querySelector('[data-ms="kwIneligible"]') ? lines(val('kwIneligible')) : cur.kw.ineligible,
    },
  };
}
