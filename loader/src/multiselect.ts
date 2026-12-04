// Tick-box drop-downs (pick several values of a filter at once) shared by the invoice and line lists.
import { esc } from './util';

export interface MsUi {
  /** drop-downs that are open (kept across redraws of the list) and the scroll position of their lists */
  open: Set<string>;
  scroll: Record<string, number>;
}

export const num = (s: string) => {
  const v = parseFloat(String(s).replace(/[, ₹]/g, ''));
  return isNaN(v) ? null : v;
};
/** a drop-down of tick boxes: pick several values at once. Open state is kept by the caller across redraws. */
export function msHtml(key: string, label: string, opts: { v: string; t: string }[], sel: Set<string>, open: boolean) {
  const cur =
    sel.size === 0 ? 'All' : sel.size === 1 ? opts.find(o => o.v === [...sel][0])?.t || [...sel][0] : `${sel.size} selected`;
  return `<div class="ms-wrap"><span class="ms-lab">${esc(label)}</span><details class="ms" data-ms="${key}" ${open ? 'open' : ''}><summary class="${sel.size ? 'on' : ''}">${esc(cur)}</summary>
    <div class="ms-pop">${opts.length > 8 ? '<input type="search" class="ms-q" placeholder="Search…" />' : ''}<div class="ms-acts"><button type="button" class="link" data-msclr="${key}">Clear (all)</button></div>
    <div class="ms-list">${opts.map(o => `<label data-t="${esc(o.t.toLowerCase())}"><input type="checkbox" data-msv="${esc(o.v)}" ${sel.has(o.v) ? 'checked' : ''}/> ${esc(o.t)}</label>`).join('')}</div></div></details></div>`;
}

/** wire the drop-downs inside box; key is whatever was given to msHtml, get returns that filter's Set */
export function wireMs(box: HTMLElement, ui: MsUi, get: (key: string) => Set<string>, changed: () => void) {
  box.querySelectorAll('details.ms').forEach((d: any) => {
    const key = d.dataset.ms;
    const list = d.querySelector('.ms-list');
    if (list && ui.scroll[key]) list.scrollTop = ui.scroll[key];
    d.ontoggle = () => (d.open ? ui.open.add(key) : ui.open.delete(key));
    d.querySelectorAll('input[data-msv]').forEach((c: any) => {
      c.onchange = () => {
        const s = get(key);
        c.checked ? s.add(c.dataset.msv) : s.delete(c.dataset.msv);
        ui.scroll[key] = list.scrollTop;
        changed();
      };
    });
    d.querySelector('[data-msclr]')!.onclick = () => {
      get(key).clear();
      ui.scroll[key] = 0;
      changed();
    };
    const q = d.querySelector('.ms-q');
    if (q)
      q.oninput = () =>
        d
          .querySelectorAll('.ms-list label')
          .forEach((l: any) => (l.hidden = !!q.value && !l.dataset.t.includes(q.value.toLowerCase())));
  });
}

let docWired = false;
if (!docWired) {
  docWired = true;
  document.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    document.querySelectorAll('details.ms[open]').forEach((d: any) => {
      if (!d.contains(t)) d.open = false;
    });
  });
}
