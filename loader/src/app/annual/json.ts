// The GSTR-9 upload JSON, made the way the Annual return tab makes it: from the workbook after it was opened and saved in Excel
// (the formulas then hold their values). Errors block the download; changes made to the workbook since the tool built it need to
// be acknowledged first. The panel is a pure function of the result.
import { esc, inr } from '../../lib/util';
import type { Gen9Result } from '../../engine/annual/gen9';

export const jsonName = (r: Gen9Result) => `${r.gstin || 'GSTIN'}_${r.fy}_GSTR9_upload.json`;
export interface JsonPanel {
  html: string;
  /** the file to offer, or null when errors block it */
  download: { name: string; text: string } | null;
  /** the download waits for the person to tick the acknowledgement */
  needsAck: boolean;
}
export function jsonPanel(r: Gen9Result): JsonPanel {
  const errors = r.msgs.filter(m => m.level === 'error');
  const others = r.msgs.filter(m => m.level !== 'error');
  const ig = r.integrity;
  const igErr = ig?.items.filter(i => i.level === 'error') ?? [];
  const heads = ['txval', 'camt', 'samt', 'iamt', 'csamt'];
  const lines = r.lines
    .map(
      l =>
        `<tr><td>${esc(l.table.replace('table', 'Table '))}</td><td>${esc(l.field)}</td>${heads.map(h => `<td class="num">${h in l.values ? esc(inr(l.values[h])) : ''}</td>`).join('')}</tr>`,
    )
    .join('');
  const edit = ig
    ? `<h3>Edit check${ig.builtAt ? ` <span class="muted">built by the Loader on ${esc(ig.builtAt)}</span>` : ''}</h3>
       <ul>${ig.items.map(i => `<li class="${i.level}"><b>${esc(i.area)}:</b> ${esc(i.msg)}</li>`).join('')}</ul>
       ${ig.adjustments.length ? `<p>Your adjustments and Basis changes (${ig.adjustments.length}):</p><table class="cs-list"><tr><th>Row</th><th>Change</th><th>Detail</th><th>Remark</th></tr>${ig.adjustments.map(a => `<tr><td>${esc(a.where)}</td><td>${esc(a.what)}</td><td>${esc(a.values)}</td><td>${esc(a.remark)}</td></tr>`).join('')}</table>` : '<p class="muted">No adjustments or Basis changes.</p>'}`
    : '';
  const name = jsonName(r);
  const body = errors.length
    ? `<ul>${errors.map(m => `<li class="error">${esc(m.msg)}</li>`).join('')}</ul><p class="cs-msg">Fix the errors above and drop the saved workbook again. The JSON is not offered while there are errors.</p>`
    : igErr.length
      ? `<p class="cs-msg">The workbook differs from what the Loader produced (see the edit check). Review those changes before uploading.</p>
         <label><input type="checkbox" id="csAck"> I have reviewed these changes</label><p id="csJsonWrap" hidden><button data-json-dl>Download ${esc(name)}</button></p>`
      : `<p><button data-json-dl>Download ${esc(name)}</button></p>`;
  const html = `<h3>GSTR-9 upload JSON</h3><p><b>${esc(r.gstin)} · FY ${esc(r.fy)}</b> · ${r.lines.length} entries ready.</p>${edit}${body}
    ${others.length ? `<h3>Review before uploading (${others.length})</h3><ul>${others.map(m => `<li class="${m.level}">${esc(m.msg)}</li>`).join('')}</ul>` : ''}
    <details><summary>What goes into the JSON</summary><table class="cs-list"><tr><th>Table</th><th>Field</th><th>Taxable</th><th>Central</th><th>State/UT</th><th>Integrated</th><th>Cess</th></tr>${lines}</table>
    <p class="muted">6A, 8A and the paid columns of Table 9 are not uploaded: the portal fills them. Rows that are zero both here and on the portal are left out, as the GSTN offline tool does.</p></details>`;
  return { html, download: errors.length ? null : { name, text: r.text }, needsAck: !errors.length && igErr.length > 0 };
}
