// Display settings of the design system: density (comfortable | compact) and text size (standard | large), remembered per browser.
export type Density = 'comfortable' | 'compact';
export type TextSize = 'standard' | 'large';
const K = 'jjshell:display';
export function readPrefs(): { density: Density; text: TextSize } {
  try {
    const p = JSON.parse(localStorage.getItem(K) ?? '{}') as { density?: Density; text?: TextSize };
    return { density: p.density === 'compact' ? 'compact' : 'comfortable', text: p.text === 'large' ? 'large' : 'standard' };
  } catch {
    return { density: 'comfortable', text: 'standard' };
  }
}
export function applyPrefs(p = readPrefs()): void {
  document.documentElement.dataset.density = p.density;
  document.documentElement.dataset.text = p.text;
}
export function setPref(k: 'density' | 'text', v: string): void {
  const p = { ...readPrefs(), [k]: v };
  localStorage.setItem(K, JSON.stringify(p));
  applyPrefs(p as ReturnType<typeof readPrefs>);
}
export const prefsHtml = (): string => {
  const p = readPrefs();
  const seg = (k: string, opts: [string, string][], cur: string) =>
    `<div class="wp-seg" role="group">${opts.map(([v, l]) => `<button type="button" class="${v === cur ? 'is-on' : ''}" data-pref="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<h3>Display</h3><div class="cs-density"><span>Density</span>${seg(
    'density',
    [
      ['comfortable', 'Comfortable'],
      ['compact', 'Compact'],
    ],
    p.density,
  )}
  <span>Text size</span>${seg(
    'text',
    [
      ['standard', 'Standard'],
      ['large', 'Large'],
    ],
    p.text,
  )}</div>
  <p class="muted">Compact suits people who work like they do in Excel. Large scales the whole page.</p>`;
};
