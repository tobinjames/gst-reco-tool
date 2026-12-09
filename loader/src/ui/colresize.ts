// Drag the right edge of a column header to change its width in the long lists (Review, Revenue reco, GST flow lines).
// The lists are redrawn all the time, so a watcher puts the handles on every new table and puts back the saved widths
// (kept in the browser per list and column name). Double-click an edge to put that list back to automatic widths.
import { store } from '../lib/util';

const KEY = 'colw:';

function load(id: string): Record<string, number> {
  return store.get(KEY + id) || {};
}

function enhance(id: string, table: HTMLTableElement) {
  if (table.dataset.rs) return;
  const head = table.querySelector('tr');
  if (!head) return;
  table.dataset.rs = '1';
  const ths = [...head.children].filter(c => c.tagName === 'TH') as HTMLElement[];
  const name = (t: HTMLElement) => (t.dataset.cn ??= (t.textContent || '').trim());
  const saved = load(id);
  const fix = () => {
    if (table.classList.contains('rs-fixed')) return;
    const w = ths.map(t => t.getBoundingClientRect().width);
    ths.forEach((t, i) => (t.style.width = w[i] + 'px'));
    table.classList.add('rs-fixed');
    table.style.width = w.reduce((a, b) => a + b, 0) + 'px';
  };
  const total = () => {
    table.style.width = ths.reduce((a, t) => a + (parseFloat(t.style.width) || t.offsetWidth), 0) + 'px';
  };
  if (ths.some(t => name(t) && saved[name(t)])) {
    ths.forEach(t => {
      if (name(t) && saved[name(t)]) t.style.width = saved[name(t)] + 'px';
    });
    // columns without a saved width keep what the browser gave them
    const auto = ths.map(t => t.getBoundingClientRect().width);
    ths.forEach((t, i) => {
      if (!t.style.width) t.style.width = auto[i] + 'px';
    });
    table.classList.add('rs-fixed');
    total();
  }
  ths.forEach(t => {
    if (!name(t)) return; // the tick-box column
    const h = document.createElement('span');
    h.className = 'rs-h';
    h.title = 'Drag to change the width · double-click to reset';
    h.onmousedown = e => {
      e.preventDefault();
      e.stopPropagation();
      fix();
      const x0 = e.clientX,
        w0 = t.getBoundingClientRect().width;
      document.body.classList.add('rs-drag');
      const mv = (m: MouseEvent) => {
        t.style.width = Math.max(40, w0 + m.clientX - x0) + 'px';
        total();
      };
      const up = () => {
        document.removeEventListener('mousemove', mv);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('rs-drag');
        const s = load(id);
        ths.forEach(x => name(x) && (s[name(x)] = Math.round(x.getBoundingClientRect().width)));
        store.set(KEY + id, s);
      };
      document.addEventListener('mousemove', mv);
      document.addEventListener('mouseup', up);
    };
    h.onclick = e => e.stopPropagation();
    h.ondblclick = e => {
      e.stopPropagation();
      store.set(KEY + id, {});
      table.classList.remove('rs-fixed');
      table.style.width = '';
      ths.forEach(x => (x.style.width = ''));
    };
    t.appendChild(h);
  });
}

export function attachColResize(box: HTMLElement | null) {
  if (!box) return;
  const id = box.id;
  let queued = false;
  const run = () => {
    queued = false;
    box.querySelectorAll<HTMLTableElement>('table.rv, table.fl').forEach(t => enhance(id, t));
  };
  new MutationObserver(() => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(run);
    }
  }).observe(box, { childList: true, subtree: true });
  run();
}
