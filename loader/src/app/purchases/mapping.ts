// "Data & mapping" of the Purchases screen: how each purchase register file was read (sheet, header row, which column is which field,
// defaults for ITC type and status), changeable by the person, and what was read from the GSTR-2B files (read-only: the portal file
// has fixed fields). Pure functions: the case and the previews in, HTML or a new setting out.
import { colsOf } from '../../engine/parse/register';
import { columnLetter, type RegPreview, type RegSetup } from '../../engine/parse/regrows';
import { esc } from '../../lib/util';

export type MapChange =
  | { t: 'sheet'; v: number }
  | { t: 'header'; v: number }
  | { t: 'field'; id: string; cols: number[]; multi: boolean }
  | { t: 'default'; k: 'itcType' | 'status' | 'purNoGstin'; v: string }
  | { t: 'reset' };

/** the setting after a change; undefined = back to automatic */
export function applyMapChange(prev: RegSetup | undefined, cur: RegPreview, ch: MapChange): RegSetup | undefined {
  const p: RegSetup = { ...(prev ?? {}) };
  switch (ch.t) {
    case 'reset':
      return undefined;
    case 'sheet':
      // another sheet: its header and columns are found again
      return { ...(p.defaults ? { defaults: p.defaults } : {}), sheet: ch.v };
    case 'header':
      return { ...(p.sheet != null ? { sheet: p.sheet } : {}), ...(p.defaults ? { defaults: p.defaults } : {}), header: ch.v };
    case 'field': {
      const map = { ...(p.map ?? {}) };
      map[ch.id] = ch.multi ? (ch.cols.length ? ch.cols : -1) : (ch.cols[0] ?? -1);
      return { ...p, sheet: p.sheet ?? cur.sheet, header: p.header ?? cur.header, map };
    }
    case 'default':
      return { ...p, defaults: { ...(p.defaults ?? {}), [ch.k]: ch.v } };
  }
}

const opt = (v: string | number, label: string, sel: boolean) =>
  `<option value="${esc(String(v))}" ${sel ? 'selected' : ''}>${esc(label)}</option>`;
const colLabel = (r: RegPreview, j: number) => {
  const c = r.columns[j];
  const s = c?.samples[0] ? ` · e.g. ${c.samples[0].slice(0, 24)}` : '';
  return `${columnLetter(j)}: ${c?.head ?? ''}${s}`;
};
const ITC_TYPES = ['Inputs', 'Input Services', 'Capital Goods'];
const STATUSES = ['Availed', 'Not availed'];
const NO_GSTIN = [
  ['RCM-UNREG', 'Reverse charge, unregistered supplier'],
  ['IMPS', 'Import of services'],
  ['IMPG', 'Import of goods'],
  ['B2B', 'Ordinary B2B'],
];

function fileHtml(r: RegPreview): string {
  const bad = r.missing.length > 0;
  const chart = r.kind === 'chart';
  const rows = r.fields
    .map(f => {
      const cols = colsOf(r.map[f.id]);
      const options = r.columns.map((_, j) => j);
      const chips = f.multi
        ? cols
            .map(
              j =>
                `<span class="tag">${columnLetter(j)}: ${esc(r.columns[j]?.head ?? '')} <button type="button" class="link" data-rm="${j}" aria-label="Remove column ${columnLetter(j)}">remove</button></span>`,
            )
            .join(' ')
        : '';
      const single = !f.multi
        ? `<select class="wp-select" data-rmap="field" data-id="${esc(f.id)}"><option value="">Not used</option>${options.map(j => opt(j, colLabel(r, j), cols[0] === j)).join('')}</select>`
        : `${chips} <select class="wp-select" data-rmap="add" data-id="${esc(f.id)}"><option value="">Add a column…</option>${options
            .filter(j => !cols.includes(j))
            .map(j => opt(j, colLabel(r, j), false))
            .join('')}</select>`;
      const miss = f.required && !cols.length;
      return `<tr data-cols="${cols.join(',')}"><td>${esc(f.label)}${f.required ? ' <span class="muted">(needed)</span>' : ''}</td><td>${single}</td><td>${miss ? '<span class="wp-badge wp-badge--danger">No column</span>' : cols.length ? '<span class="wp-badge wp-badge--success">Mapped</span>' : '<span class="wp-badge wp-badge--neutral">Not used</span>'}</td></tr>`;
    })
    .join('');
  const warn = [
    bad
      ? `<div class="wp-alert wp-alert--error">We could not find a column for: ${esc(r.missing.join(', '))}. Pick the right column below and the register will be read again.</div>`
      : '',
    r.unused.length
      ? `<div class="wp-alert wp-alert--warning">Amount columns not used by any field: ${esc(r.unused.map(j => `${columnLetter(j)} (${r.columns[j]?.head ?? ''})`).join(', '))}. In a register with one column per ledger this is usually a ledger that was missed.</div>`
      : '',
  ].join('');
  return `<div class="rmap" data-sig="${esc(r.sig)}"><div class="wp-card__head"><h3 class="wp-card__title">${esc(r.name)}</h3>
  ${bad ? '<span class="wp-badge wp-badge--danger">Needs mapping</span>' : r.changed ? '<span class="wp-badge wp-badge--brand">Changed by you</span>' : '<span class="wp-badge wp-badge--success">Read automatically</span>'}</div>
  ${warn}
  <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:end">
   <label class="wp-field"><span class="wp-field__label">Sheet</span><select class="wp-select" data-rmap="sheet">${r.sheets.map((s, i) => opt(i, s, i === r.sheet)).join('')}</select></label>
   <label class="wp-field"><span class="wp-field__label">Heading row</span><input class="wp-input" type="number" min="1" data-rmap="header" value="${r.header + 1}" style="width:100px"></label>
   ${
     chart
       ? ''
       : `<label class="wp-field"><span class="wp-field__label">ITC type when the register does not say</span><select class="wp-select" data-rmap="default" data-k="itcType">${ITC_TYPES.map(v => opt(v, v, v === r.defaults.itcType)).join('')}</select></label>
   <label class="wp-field"><span class="wp-field__label">ITC status when the register does not say</span><select class="wp-select" data-rmap="default" data-k="status">${STATUSES.map(v => opt(v, v, v === r.defaults.status)).join('')}</select></label>
   <label class="wp-field"><span class="wp-field__label">Rows without a supplier GSTIN are</span><select class="wp-select" data-rmap="default" data-k="purNoGstin">${NO_GSTIN.map(([v, l]) => opt(v, l, v === r.defaults.purNoGstin)).join('')}</select></label>`
   }
   ${r.changed ? '<button type="button" class="ghost" data-rmap="reset">Back to automatic</button>' : ''}
  </div>
  <div class="wp-table-wrap"><table class="wp-table"><tr><th>Field</th><th>Column in your file</th><th></th></tr>${rows}</table></div></div>`;
}
export interface TwoBInfo {
  files: number;
  rows: number;
  months: number;
}
export function mappingHtml(registers: RegPreview[], twoB: TwoBInfo | null, warnings: string[]): string {
  const reg = registers.length
    ? registers.map(fileHtml).join('')
    : '<div class="wp-empty"><p class="wp-empty__title">No purchase register yet</p><p class="wp-empty__text">Add the purchase register on the Files screen, with the slot Purchase register. Its columns are shown here.</p></div>';
  const b = twoB
    ? `<p>${twoB.files} GSTR-2B file(s), ${twoB.months} month(s), ${twoB.rows} document line(s) read. The portal file has fixed fields, so there is nothing to map.</p>${warnings.map(w => `<div class="wp-alert wp-alert--warning">${esc(w)}</div>`).join('')}`
    : '<p class="muted">No GSTR-2B read yet. Add the monthly GSTR-2B JSON files on the Files screen.</p>';
  return `<div class="wp-card" id="rmapCard"><div class="wp-card__head"><h2 style="margin:0">Data &amp; mapping</h2></div>
  <h3 class="wp-card__title">Your files</h3>${reg}<h3 class="wp-card__title">GSTR-2B</h3>${b}</div>`;
}
