// "Add a GSTR-1A": type, paste or load from a sheet the table totals of a GSTR-1A (the portal gives only a View page and a
// PDF with these totals, no JSON). The result is one small JSON file that goes through the normal file flow, so it is
// remembered in workpapers like any other source. The PDF itself is added through the normal drop zone.
import { esc } from '../lib/util';
import { readTable } from '../engine/parse/register';
import {
  OneALine,
  OneASummary,
  SPEC,
  checkSummary,
  fileNameOf,
  fromRows,
  rowsOfText,
  templateCsv,
  toJson,
} from '../engine/parse/gstr1a';

export interface OneAContext {
  gstin?: string;
  /** MMYYYY, when the user is working on one month */
  fp?: string;
  add: (f: File) => Promise<void>;
}
const COLS = ['n', 'v', 'i', 'c', 's', 'cs'] as const;
const HEAD = ['Records', 'Value (taxable)', 'IGST', 'CGST', 'SGST/UTGST', 'Cess'];
const fmt = (x: number) => (Math.round(x * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const CSS = `
.oa-ov{position:fixed;inset:0;background:rgba(20,24,50,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px}
.oa{background:#fff;border-radius:12px;max-width:1080px;width:100%;padding:18px 22px;box-shadow:0 12px 40px rgba(0,0,0,.3);font-size:13px}
.oa h2{margin:0 0 4px;font-size:17px}.oa .m{color:#667}.oa .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}
.oa .tabs{display:flex;gap:6px;margin:10px 0}.oa .tabs button{border:1px solid #d5d8e8;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer}
.oa .tabs button.on{background:#2C388E;color:#fff;border-color:#2C388E}
.oa table{border-collapse:collapse;width:100%}.oa th{background:#f0f2f9;text-align:right;padding:5px 6px;font-weight:600;white-space:nowrap}
.oa th:first-child,.oa td:first-child{text-align:left}.oa td{padding:2px 4px;border-bottom:1px solid #eceef6}
.oa td input{width:100%;text-align:right;border:1px solid transparent;border-radius:5px;padding:3px 5px;font:inherit;background:transparent}
.oa td input:hover{border-color:#d5d8e8}.oa td input:focus{outline:2px solid #aab3ee;background:#fff}.oa td input:disabled{background:#f3f4f8;cursor:not-allowed}
.oa tr.grp td{background:#e9ecf8;color:#2C388E;font-weight:700;padding:5px 6px}
.oa .iss{border-left:4px solid #ccc;border-radius:6px;padding:6px 10px;margin:5px 0}.oa .iss.bad{border-color:#b3261e;background:#fde9e7}.oa .iss.warn{border-color:#e29a1b;background:#fff3dc}.oa .iss.info{border-color:#1a7f4b;background:#e5f5ec}
.oa .pane{display:none}.oa .pane.on{display:block}.oa textarea{width:100%;height:100px;font:12px ui-monospace,Consolas,monospace}
.oa label{display:inline-flex;gap:6px;align-items:center;margin:0}.oa input[type=checkbox]{width:auto;margin:0}
.oa .tabs button{color:#223}.oa .tabs button.on{color:#fff}.oa table{table-layout:fixed}.oa th:first-child{width:36%}
.oa td:first-child{white-space:normal;line-height:1.3;padding:5px 6px}.oa td input{box-sizing:border-box;height:auto;margin:0;min-width:0}
.oa input.h{border:1px solid #d5d8e8;border-radius:6px;padding:4px 7px;font:inherit}
`;

export function openOneAEntry(ctx: OneAContext): void {
  const st: OneASummary = {
    gstin: ctx.gstin ?? '',
    fp: ctx.fp ?? '',
    source: 'manual',
    lines: [],
    other: [],
    notes: [],
  };
  const val: Record<string, number[]> = {}; // id -> [n, v, i, c, s, cs]
  let other = false;
  const ov = document.createElement('div');
  ov.className = 'oa-ov';
  ov.innerHTML = `<style>${CSS}</style><div class="oa" role="dialog" aria-label="Add a GSTR-1A">
  <div class="row"><h2 style="flex:1">Add a GSTR-1A</h2><button data-a="close">Close</button></div>
  <div class="m">The GSTR-1A is the optional amendment return of a month. The portal shows it as the total of each form table (and a PDF with the same totals). Enter those totals here, or drop the PDF in the main drop zone (it is recognised by its first page). New-record lines are added to the month; amendment lines (tables 9A, 9C, 10) are the "Net differential (amended minus original)" the portal prints.</div>
  <div class="row"><label>GSTIN <input class="h" data-f="gstin" size="18" maxlength="15" style="text-transform:uppercase"></label>
   <label>Return month <input class="h" type="month" data-f="month"></label>
   <label title="A quarterly (QRMP) return is kept under the last month of its quarter"><input type="checkbox" data-f="q"> quarterly return (enter the quarter's last month)</label></div>
  <div class="tabs"><button class="on" data-t="type">Type it in</button><button data-t="paste">Paste</button><button data-t="sheet">Excel / CSV sheet</button><button data-t="pdf">PDF</button></div>
  <div class="pane" data-p="paste"><div class="m">Paste rows copied from the sheet below (columns: line, description, records, value, IGST, CGST, SGST, cess).</div><textarea data-f="paste"></textarea><div class="row"><button data-a="readpaste">Read pasted rows</button><span class="m" data-f="pmsg"></span></div></div>
  <div class="pane" data-p="sheet"><div class="row"><button data-a="tpl">Download the sheet (CSV, opens in Excel)</button><span class="m">Fill the numbers, save as .xlsx or .csv, and load it here.</span></div><div class="row"><input type="file" accept=".csv,.xlsx" data-f="sheetfile"><span class="m" data-f="smsg"></span></div></div>
  <div class="pane" data-p="pdf"><div class="m">Drop the PDF in the main drop zone, or choose it here. It is read in this browser; nothing leaves your computer. Only the portal's own PDF works (a scan or a photo has no text).</div><div class="row"><input type="file" accept=".pdf" data-f="pdffile"></div></div>
  <div style="overflow:auto;max-height:46vh;margin-top:6px"><table><thead><tr><th>Line</th>${HEAD.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody data-f="body"></tbody></table></div>
  <div class="row"><label><input type="checkbox" data-f="other"> This GSTR-1A also has entries in tables 8 (nil-rated), 11 (advances), 14 / 15 (e-commerce)</label><span class="m">They are not combined into the month yet; a warning keeps them visible.</span></div>
  <div data-f="chk"></div>
  <div class="row"><button class="pri" data-a="add" style="background:#2C388E;color:#fff;border-radius:8px;padding:7px 16px">Add this GSTR-1A</button><span class="m" data-f="tot"></span></div></div>`;
  document.body.appendChild(ov);
  const q = <T extends HTMLElement>(sel: string) => ov.querySelector(sel) as T;
  const body = q<HTMLElement>('[data-f=body]');

  let g = '';
  for (const s of SPEC) {
    const head =
      s.group === 'new'
        ? 'New records (tables 4 to 7, credit/debit notes in 9B)'
        : 'Amendments: net differential (tables 9A, 9C, 10)';
    if (head !== g) {
      g = head;
      body.insertAdjacentHTML('beforeend', `<tr class="grp"><td colspan="7">${head}</td></tr>`);
    }
    const dis = [false, false, !s.igst, !s.cgst, !s.cgst, false];
    body.insertAdjacentHTML(
      'beforeend',
      `<tr data-id="${s.id}"><td><b>${s.id}</b> <span class="m">${esc(s.label)}</span></td>${COLS.map((c, k) => `<td><input data-id="${s.id}" data-k="${k}" ${dis[k] ? 'disabled' : ''} inputmode="decimal"></td>`).join('')}</tr>`,
    );
  }
  const inputs = () => Array.from(ov.querySelectorAll<HTMLInputElement>('td input[data-id]'));
  const num = (t: string) => {
    const x = parseFloat(t.replace(/,/g, ''));
    return isFinite(x) ? x : 0;
  };
  const collect = (): OneASummary => {
    const lines: OneALine[] = [];
    const by: Record<string, number[]> = {};
    for (const i of inputs()) (by[i.dataset.id!] ||= [0, 0, 0, 0, 0, 0])[+i.dataset.k!] = num(i.value);
    for (const [id, a] of Object.entries(by))
      if (a.some(x => x)) lines.push({ id, n: a[0], v: a[1], i: a[2], c: a[3], s: a[4], cs: a[5] });
    const mo = /(\d{4})-(\d{2})/.exec(q<HTMLInputElement>('[data-f=month]').value);
    return {
      ...st,
      gstin: q<HTMLInputElement>('[data-f=gstin]').value.trim().toUpperCase(),
      fp: mo ? mo[2] + mo[1] : '',
      quarterly: q<HTMLInputElement>('[data-f=q]').checked || undefined,
      lines,
      other: other ? [{ sec: '8/11/14/15', label: 'entries reported by the user', n: 1, amt: [0, 0, 0, 0, 0] }] : [],
    };
  };
  const refresh = () => {
    other = q<HTMLInputElement>('[data-f=other]').checked;
    const s = collect();
    const cs = checkSummary(s);
    // a missing GSTIN / month is only an error once something is entered
    q('[data-f=chk]').innerHTML =
      cs.map(c => `<div class="iss ${c.level}">${esc(c.msg)}</div>`).join('') ||
      (s.lines.length ? '' : '<div class="iss">Nothing entered yet.</div>');
    const t = s.lines.reduce((a, l) => [a[0] + l.v, a[1] + l.i + l.c + l.s + l.cs], [0, 0]);
    q('[data-f=tot]').textContent = s.lines.length ? `${s.lines.length} line(s) · value ${fmt(t[0])} · tax ${fmt(t[1])}` : '';
    const bad = cs.some(c => c.level === 'bad') || !s.lines.length;
    const btn = q<HTMLButtonElement>('[data-a=add]');
    btn.disabled = bad;
    btn.style.opacity = bad ? '.5' : '1';
  };
  const fill = (s: OneASummary) => {
    for (const i of inputs()) i.value = '';
    for (const l of s.lines) {
      const a = [l.n, l.v, l.i, l.c, l.s, l.cs];
      a.forEach((v, k) => {
        const el = ov.querySelector<HTMLInputElement>(`input[data-id="${l.id}"][data-k="${k}"]`);
        if (el && v) el.value = String(v);
      });
    }
    if (s.gstin) q<HTMLInputElement>('[data-f=gstin]').value = s.gstin;
    if (/^\d{6}$/.test(s.fp)) q<HTMLInputElement>('[data-f=month]').value = `${s.fp.slice(2)}-${s.fp.slice(0, 2)}`;
    if (s.quarterly !== undefined) q<HTMLInputElement>('[data-f=q]').checked = !!s.quarterly;
    refresh();
  };
  void val;
  q<HTMLInputElement>('[data-f=gstin]').value = st.gstin;
  if (/^\d{6}$/.test(st.fp)) q<HTMLInputElement>('[data-f=month]').value = `${st.fp.slice(2)}-${st.fp.slice(0, 2)}`;

  const close = () => ov.remove();
  ov.addEventListener('input', refresh);
  ov.addEventListener('click', async e => {
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!b) {
      if (e.target === ov) close();
      return;
    }
    if (b.dataset.t) {
      ov.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
      ov.querySelectorAll<HTMLElement>('.pane').forEach(p => p.classList.toggle('on', p.dataset.p === b.dataset.t));
    } else if (b.dataset.a === 'close') close();
    else if (b.dataset.a === 'readpaste') {
      const s = fromRows(rowsOfText(q<HTMLTextAreaElement>('[data-f=paste]').value), 'paste');
      q('[data-f=pmsg]').textContent = s.lines.length
        ? `${s.lines.length} line(s) read`
        : 'No lines found: paste rows that start with the line id (4A, 5, 10 ...)';
      if (s.lines.length) fill(s);
      st.source = 'paste';
    } else if (b.dataset.a === 'tpl') {
      const s = collect();
      const blob = new Blob(['﻿' + templateCsv(s.gstin, s.fp)], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'GSTR-1A_entry_sheet.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } else if (b.dataset.a === 'add') {
      const s = collect();
      s.source = st.source;
      const f = new File([JSON.stringify(toJson(s))], fileNameOf(s), { type: 'application/json' });
      close();
      await ctx.add(f);
    }
  });
  q<HTMLInputElement>('[data-f=sheetfile]').onchange = async e => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const sheets = await readTable(f.name, new Uint8Array(await f.arrayBuffer()));
      let best: OneASummary | null = null;
      for (const sh of sheets) {
        const s = fromRows(sh.rows as unknown[][], 'sheet');
        if (!best || s.lines.length > best.lines.length) best = s;
      }
      q('[data-f=smsg]').textContent =
        best && best.lines.length ? `${best.lines.length} line(s) read` : 'No lines found: use the sheet downloaded here';
      if (best && best.lines.length) {
        fill(best);
        st.source = 'sheet';
      }
    } catch (err) {
      q('[data-f=smsg]').textContent = err instanceof Error ? err.message : String(err);
    }
  };
  q<HTMLInputElement>('[data-f=pdffile]').onchange = async e => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    close();
    await ctx.add(f);
  };
  refresh();
}
