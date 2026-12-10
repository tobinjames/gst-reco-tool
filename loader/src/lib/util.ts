// Shared helpers
export type Amt = [number, number, number, number, number]; // Taxable, CGST, SGST, IGST, Cess

export const n = (v: unknown): number => {
  if (v === null || v === undefined || v === '' || v === '-') return 0;
  const x = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return isFinite(x) ? x : 0;
};
/** push many items without spreading (a spread of 100k+ items overflows the call stack) */
export function pushAll<T>(to: T[], from: readonly T[]) {
  for (const x of from) to.push(x);
  return to.length;
}

export function maxOf(a: readonly number[], floor = -Infinity) {
  let m = floor;
  for (const x of a) if (x > m) m = x;
  return m;
}

export const r2 = (x: number) => Math.round(x * 100) / 100;
export const zero = (): Amt => [0, 0, 0, 0, 0];
export const add = (a: Amt, b: Amt, sign = 1): Amt => a.map((v, i) => r2(v + sign * b[i])) as Amt;
export const neg = (a: Amt): Amt => a.map(v => r2(-v)) as Amt;
export const isZero = (a: Amt) => a.every(v => Math.abs(v) < 0.005);

/** "2025-26" for a date in that FY. Accepts dd-mm-yyyy or dd/mm/yyyy */
export function fyOfDate(d: string | undefined): string {
  if (!d) return '';
  const m = d.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!m) return '';
  const mon = +m[2],
    yr = +m[3];
  const start = mon >= 4 ? yr : yr - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}
/** "2025-26" for a return period MMYYYY */
export function fyOfPeriod(p: string | undefined): string {
  if (!p || p.length !== 6) return '';
  return fyOfDate(`01-${p.slice(0, 2)}-${p.slice(2)}`);
}
export function fyShift(fy: string, by: number): string {
  const s = +fy.slice(0, 4) + by;
  return `${s}-${String(s + 1).slice(2)}`;
}
/** item detail → Amt (GSTR-1 style keys) */
export function amtOf(o: any, txKey = 'txval'): Amt {
  return [r2(n(o?.[txKey])), r2(n(o?.camt)), r2(n(o?.samt)), r2(n(o?.iamt)), r2(n(o?.csamt))];
}
/** GSTR-2B style keys */
export function amt2b(o: any): Amt {
  return [r2(n(o?.txval)), r2(n(o?.cgst)), r2(n(o?.sgst)), r2(n(o?.igst)), r2(n(o?.cess))];
}
export const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

export interface RawRow {
  key: string;
  amt: Amt;
  info: (string | number)[];
}
export interface Warn {
  level: 'info' | 'warn' | 'error';
  file: string;
  msg: string;
}

// ---- shared by the page modules (HTML) and the Excel writers
/** text for HTML */
export const esc = (s: any) =>
  String(s ?? '').replace(/[&<>"]/g, c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }) as any)[c]);
/** text for XML inside .xlsx: escaped, and characters Excel rejects (control characters, broken surrogate pairs) removed */
export const xmlEsc = (s: any) =>
  String(s ?? '')
    .replace(/[&<>"]/g, c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }) as any)[c])
    .replace(
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      '',
    );
/** 1,23,456.70 (Indian grouping, two decimals) */
export const inr = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** settings remembered in this browser (JSON); never throws. Where the browser keeps nothing (a private window,
 * storage blocked), values are held in memory for this visit, so a restored workpaper still applies. */
const mem = new Map<string, string>();
export const store = {
  get(k: string) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(k);
    } catch {
      /* storage unavailable */
    }
    if (raw === null) raw = mem.get(k) ?? null;
    try {
      return JSON.parse(raw || 'null');
    } catch {
      return null;
    }
  },
  set(k: string, v: any) {
    const raw = JSON.stringify(v);
    mem.set(k, raw);
    try {
      localStorage.setItem(k, raw);
    } catch {
      /* storage unavailable */
    }
  },
  del(k: string) {
    mem.delete(k);
    try {
      localStorage.removeItem(k);
    } catch {
      /* storage unavailable */
    }
  },
};

/**
 * Run a redraw that replaces a block of the page (a list with tick boxes, say) and keep the page, and any scrolled
 * table inside it, exactly where the user was. Without this the page gets briefly shorter and the browser jumps up.
 */
export function keepScroll<T>(fn: () => T): T {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fn();
  const x = window.scrollX,
    y = window.scrollY;
  const wraps = [...document.querySelectorAll<HTMLElement>('.tablewrap')].map(e => [e, e.scrollTop, e.scrollLeft] as const);
  try {
    return fn();
  } finally {
    // the table may have been replaced by the redraw: find its new copy by position in the page
    const now = [...document.querySelectorAll<HTMLElement>('.tablewrap')];
    wraps.forEach(([, t, l], i) => {
      if (now[i] && (now[i].scrollTop !== t || now[i].scrollLeft !== l)) {
        now[i].scrollTop = t;
        now[i].scrollLeft = l;
      }
    });
    if (Math.abs(window.scrollY - y) > 1 || Math.abs(window.scrollX - x) > 1) window.scrollTo(x, y);
  }
}

/** SHA-1 of some bytes, as hex (identifies a file by its content) */
export async function sha1(bytes: Uint8Array) {
  const h = await crypto.subtle.digest('SHA-1', bytes as BufferSource);
  return Array.from(new Uint8Array(h))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// ---- small helpers that were copied into several modules (WP8): one copy each, here
/** a document number reduced to letters and digits in upper case: "inv/26-27/0045" becomes "INV26270045" */
export const normNo = (s: unknown) =>
  String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
/** days since 1970 of a dd-mm-yyyy date, NaN when it is not one */
export const dayNo = (d: string) => {
  const m = String(d).match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) / 86400000 : NaN;
};
/** Excel date serial of a dd-mm-yyyy date, null when it is not one */
export const serial = (d: string) => {
  const m = d.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? Math.round((Date.UTC(+m[3], +m[2] - 1, +m[1]) - Date.UTC(1899, 11, 30)) / 86400000) : null;
};
/** now as dd-mm-yyyy hh:mm, local time */
export const nowTxt = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** text with every run of white space made one space, and trimmed */
export const txt = (v: unknown) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();
/** the same, in lower case */
export const low = (v: unknown) => txt(v).toLowerCase();
/** a heading compared loosely: lower case, "_" "." and spaces as one space, no brackets or rupee signs */
export const clean = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\s_.]+/g, ' ')
    .replace(/[()₹]/g, '')
    .trim();
/** lower case words: everything but letters and digits becomes one space */
export const alnumKey = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** a number from a cell: numbers as they are, text with thousands commas parsed, anything else 0 */
export const nz = (v: unknown) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')) || 0);
/** an amount for a table: an en dash when it is (nearly) zero */
export const inrDash = (v: number) => (Math.abs(v) < 0.005 ? '–' : inr(v));
/** month names, January first */
export const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** the same in lower case, for reading month names out of dates and file names */
export const MON3_LOWER = MON3.map(m => m.toLowerCase());
/** a GSTIN: 2-digit state, PAN, entity number, registration number, 14th character (Z in practice; GSTN also allows 1-9 and A-J), check character */
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z1-9A-J][0-9A-Z]$/;
/** "dd-mm-yyyy" -> "yyyy-mm" ('' when it is not that) */
export const ymOfDate = (d: string): string => {
  const m = String(d).match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}` : '';
};
/** "Jan-26", "January 2026", "012026", "01/2026" -> "2026-01" ('' when it is none of these) */
export function ymOfPeriod(v: unknown): string {
  const s = low(v);
  let m = s.match(/^([a-z]{3})[a-z]*[-/ ']*(\d{2}|\d{4})$/);
  if (m) {
    const mi = MON3_LOWER.indexOf(m[1]);
    if (mi >= 0) return `${m[2].length === 2 ? '20' + m[2] : m[2]}-${String(mi + 1).padStart(2, '0')}`;
  }
  m = s.match(/^(\d{2})[-/]?(\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${m[1]}`;
  return '';
}
