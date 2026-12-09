// Quarterly (QRMP) filers: GSTR-1 and GSTR-3B are filed once a quarter, in the quarter's last month, while books run month by month.
// Comparisons for such clients are made per quarter. 3B figures stay in the quarter-end month (see parse3b); nothing is split.
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM' → last month of its calendar quarter (Mar, Jun, Sep, Dec) */
export const quarterEndYm = (ym: string): string => {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const m = Math.ceil(+ym.slice(5) / 3) * 3;
  return `${ym.slice(0, 4)}-${String(m).padStart(2, '0')}`;
};

/** 'Apr-Jun 25' for a quarter-end 'YYYY-MM' */
export const quarterLabel = (qe: string): string => `${MON3[+qe.slice(5) - 3]}-${MON3[+qe.slice(5) - 1]} ${qe.slice(2, 4)}`;

/**
 * Is this a quarterly filer? Yes when a 3B PDF said so ("Apr-Jun"), or, for 3Bs read back from a saved workpaper (which keeps no
 * such flag), when at least two 3B periods (MMYYYY) are loaded and every one is a quarter-end month.
 */
export function isQuarterly(threeB: { period: string; quarterly?: boolean }[]): boolean {
  if (threeB.some(t => t.quarterly)) return true;
  const ps = [...new Set(threeB.map(t => t.period).filter(p => /^\d{6}$/.test(p)))];
  return ps.length >= 2 && ps.every(p => +p.slice(0, 2) % 3 === 0);
}
