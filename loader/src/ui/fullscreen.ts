// Full screen for the long invoice lists (Review matches, Revenue reco lists, GST flow lines): a button next to the list
// makes it fill the window so many rows can be ticked and matched at once. Esc or the button again goes back. The list is
// redrawn by its tab all the time, so the button lives outside it and only a CSS class is toggled on the list itself.

const open = new Set<HTMLElement>();

export function attachFullscreen(box: HTMLElement | null) {
  if (!box || box.dataset.fs) return;
  box.dataset.fs = '1';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ghost small fs-btn';
  const sync = () => {
    const on = box.classList.contains('fsmode');
    btn.textContent = on ? '✕ Exit full screen' : '⛶ Full screen';
    btn.title = on ? 'Back to the page (Esc)' : 'Fill the window with this list';
    document.body.classList.toggle('fsopen', open.size > 0);
  };
  btn.onclick = () => {
    const on = box.classList.toggle('fsmode');
    on ? open.add(box) : open.delete(box);
    btn.classList.toggle('fs-on', on);
    sync();
  };
  sync();
  box.parentElement?.insertBefore(btn, box);
  // a tab that is hidden (display: none) must not leave a stray button: follow the list's visibility
  const host = box.closest('section') as HTMLElement | null;
  if (host) {
    const sh = () => (btn.style.display = host.style.display === 'none' || host.hidden ? 'none' : '');
    new MutationObserver(sh).observe(host, { attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
    sh();
  }
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !open.size) return;
  for (const b of open) {
    b.classList.remove('fsmode');
    (b.previousElementSibling as HTMLElement | null)?.classList.remove('fs-on');
  }
  open.clear();
  document.body.classList.remove('fsopen');
  document.querySelectorAll('.fs-btn').forEach((x: any) => (x.textContent = '⛶ Full screen'));
});
