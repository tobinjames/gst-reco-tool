// Amount rules of the Workpaper design system: Indian grouping, negatives in brackets, zero as an en dash, missing value blank.
// The rupee sign goes in the column header, not in the cells; the short form is only for cards and summaries.
export function formatAmount(v: number | null | undefined, decimals: 0 | 2 = 0): string {
  if (v == null || Number.isNaN(v)) return '';
  const r = Math.round(Math.abs(v) * 10 ** decimals) / 10 ** decimals;
  if (r === 0) return '–';
  const t = r.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return v < 0 ? `(${t})` : t;
}
/** ₹18.42 Cr, ₹31.5 L; below a lakh the full amount. Show the full figure on hover. */
export function shortAmount(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  const trim = (n: number, d: number) => String(+n.toFixed(d));
  if (a >= 1e7) return `${s}₹${trim(a / 1e7, 2)} Cr`;
  if (a >= 1e5) return `${s}₹${trim(a / 1e5, 1)} L`;
  return `${s}₹${formatAmount(a)}`;
}
