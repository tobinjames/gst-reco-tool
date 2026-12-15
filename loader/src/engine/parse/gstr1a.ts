// GSTR-1A as the portal shows it: the filed PDF is a SUMMARY (one line per table with the number of records and the totals),
// not a list of invoices. This file reads that PDF, the same lines typed by hand, pasted, or filled in an Excel/CSV sheet,
// and keeps them as a `gstr1a_summary` block that travels inside a small JSON file (so it is stored in workpapers like any
// other source file). gstr1.ts turns those lines into documents (see `summaryDocs` there).
import type { ThreeB } from './gstr3b';
import type { Gstr1Json } from '../../types/gstn1';

/** amounts in the order the portal prints them: value, IGST, CGST, SGST/UTGST, cess */
export type Amts = [number, number, number, number, number];

export interface OneALine {
  id: string;
  /** number of records (invoices / notes) the portal counts for the line */
  n: number;
  v: number;
  i: number;
  c: number;
  s: number;
  cs: number;
}
/** a table the tool does not combine into the month (nil, advances, e-commerce...), kept to show a warning */
export interface OneAOther {
  sec: string;
  label: string;
  n: number;
  amt: Amts;
}
export interface OneASummary {
  gstin: string;
  /** return period MMYYYY; a quarterly return is kept under the last month of its quarter */
  fp: string;
  quarterly?: boolean;
  legalName?: string;
  arn?: string;
  arnDate?: string;
  filed?: boolean;
  source: 'pdf' | 'manual' | 'paste' | 'sheet';
  lines: OneALine[];
  other: OneAOther[];
  /** "Total Liability (Outward supplies other than Reverse charge)" row, when read */
  liability?: Amts;
  /** what was found wrong or odd while reading (shown to the user) */
  notes: string[];
}
export interface OneAPdf {
  oneA: OneASummary;
  gstin: string;
  period: string;
  problems: string[];
}
/** what the PDF reader returns: a GSTR-3B or a GSTR-1A */
export type PdfParsed = ThreeB | OneAPdf;
export const isOneAPdf = (x: PdfParsed): x is OneAPdf => 'oneA' in x;

/** the lines of the form the tool understands. `new` = adds to the month; `diff` = net differential of an amendment table */
export interface OneASpec {
  id: string;
  label: string;
  group: 'new' | 'diff';
  /** which tax columns the portal shows for the line (B2CL, exports and SEZ without payment have fewer) */
  igst: boolean;
  cgst: boolean;
  /** document kind it becomes */
  fam: 'B2B' | 'B2CL' | 'EXP' | 'B2CS' | 'CDN' | 'CDNUR';
  invTyp?: string;
  rcm?: 'Y';
  table: string;
}
const S = (
  id: string,
  group: OneASpec['group'],
  table: string,
  label: string,
  fam: OneASpec['fam'],
  extra: Partial<OneASpec> = {},
): OneASpec => ({ id, group, table, label, fam, igst: true, cgst: true, ...extra });
export const SPEC: OneASpec[] = [
  S('4A', 'new', '4A', 'B2B supplies, regular', 'B2B', { invTyp: 'R' }),
  S('4B', 'new', '4B', 'B2B supplies, reverse charge', 'B2B', { invTyp: 'R', rcm: 'Y' }),
  S('5', 'new', '5', 'B2CL (inter-State to unregistered, above ₹1 lakh)', 'B2CL', { cgst: false }),
  S('6A-EXPWP', 'new', '6A', 'Exports with payment (EXPWP)', 'EXP', { invTyp: 'WPAY', cgst: false }),
  S('6A-EXPWOP', 'new', '6A', 'Exports without payment (EXPWOP)', 'EXP', { invTyp: 'WOPAY', cgst: false, igst: false }),
  S('6B-SEZWP', 'new', '6B', 'Supplies to SEZ with payment (SEZWP)', 'B2B', { invTyp: 'SEWP', cgst: false }),
  S('6B-SEZWOP', 'new', '6B', 'Supplies to SEZ without payment (SEZWOP)', 'B2B', { invTyp: 'SEWOP', cgst: false, igst: false }),
  S('6C', 'new', '6C', 'Deemed exports (DE)', 'B2B', { invTyp: 'DE' }),
  S('7', 'new', '7', 'B2CS: other supplies to unregistered, net of notes', 'B2CS'),
  S('9B-B2B', 'new', '9B', 'Credit/debit notes, registered: B2B regular (net: debit minus credit)', 'CDN', { invTyp: 'R' }),
  S('9B-B2B-RC', 'new', '9B', 'Credit/debit notes, registered: B2B reverse charge (net)', 'CDN', { invTyp: 'R', rcm: 'Y' }),
  S('9B-SEZ', 'new', '9B', 'Credit/debit notes, registered: SEZ (net)', 'CDN', { invTyp: 'SEWP', cgst: false }),
  S('9B-DE', 'new', '9B', 'Credit/debit notes, registered: deemed exports (net)', 'CDN', { invTyp: 'DE' }),
  S('9B-B2CL', 'new', '9B', 'Credit/debit notes, unregistered: B2CL (net)', 'CDNUR', { invTyp: 'B2CL', cgst: false }),
  S('9B-EXPWP', 'new', '9B', 'Credit/debit notes, unregistered: EXPWP (net)', 'CDNUR', { invTyp: 'EXPWP', cgst: false }),
  S('9B-EXPWOP', 'new', '9B', 'Credit/debit notes, unregistered: EXPWOP (net)', 'CDNUR', {
    invTyp: 'EXPWOP',
    cgst: false,
    igst: false,
  }),
  S('9A-B2B', 'diff', '9A', 'Amended B2B regular: net differential (amended minus original)', 'B2B', { invTyp: 'R' }),
  S('9A-B2B-RC', 'diff', '9A', 'Amended B2B reverse charge: net differential', 'B2B', { invTyp: 'R', rcm: 'Y' }),
  S('9A-B2CL', 'diff', '9A', 'Amended B2CL: net differential', 'B2CL', { cgst: false }),
  S('9A-EXPWP', 'diff', '9A', 'Amended exports with payment: net differential', 'EXP', { invTyp: 'WPAY', cgst: false }),
  S('9A-EXPWOP', 'diff', '9A', 'Amended exports without payment: net differential', 'EXP', {
    invTyp: 'WOPAY',
    cgst: false,
    igst: false,
  }),
  S('9A-SEZWP', 'diff', '9A', 'Amended SEZ with payment: net differential', 'B2B', { invTyp: 'SEWP', cgst: false }),
  S('9A-SEZWOP', 'diff', '9A', 'Amended SEZ without payment: net differential', 'B2B', {
    invTyp: 'SEWOP',
    cgst: false,
    igst: false,
  }),
  S('9A-DE', 'diff', '9A', 'Amended deemed exports: net differential', 'B2B', { invTyp: 'DE' }),
  S('9C-CDNR', 'diff', '9C', 'Amended credit/debit notes, registered: net differential (all types together)', 'CDN', {
    invTyp: 'R',
  }),
  S('9C-CDNUR', 'diff', '9C', 'Amended credit/debit notes, unregistered: net differential (all types together)', 'CDNUR', {
    invTyp: 'B2CL',
    cgst: false,
  }),
  S('10', 'diff', '10', 'Amended B2CS: net differential', 'B2CS'),
];
export const SPEC_BY_ID = new Map(SPEC.map(s => [s.id, s]));

const num = (t: string) => {
  const x = parseFloat(t.replace(/,/g, ''));
  return isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "2025-26" + "Jan-Mar" / "Aug" -> { fp: '032026', quarterly } ; null when it cannot be told */
export function periodFrom(fy: string, label: string): { fp: string; quarterly: boolean } | null {
  const y0 = /^(\d{4})/.exec(fy.trim());
  const ms = label
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .split(' ')
    .map(w => MON.indexOf(w.slice(0, 3)))
    .filter(i => i >= 0);
  if (!y0 || !ms.length) return null;
  const m = ms[ms.length - 1] + 1;
  const y = m >= 4 ? +y0[1] : +y0[1] + 1;
  return { fp: String(m).padStart(2, '0') + y, quarterly: ms.length > 1 };
}

// ---------- reading the PDF ----------
export interface TextItem {
  str: string;
  transform: number[];
  width?: number;
}
interface PLine {
  y: number;
  page: number;
  its: { x: number; r: number; s: string }[];
}
// where the five amount columns end (right edge of the numbers) on the pages pdfmake makes; moved with the header row
const ANCH = [459, 543, 628, 713, 798];
const HOFF = [57, 73, 67, 71, 55];

function toLines(pages: { items: TextItem[] }[]): PLine[] {
  const out: PLine[] = [];
  pages.forEach((pg, pi) => {
    const items = pg.items.filter(
      it => it.str && it.str.trim() && Math.abs(it.transform[1]) < 0.01 && Math.abs(it.transform[2]) < 0.01,
    );
    items.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
    const ls: PLine[] = [];
    for (const it of items) {
      let l = ls.find(L => Math.abs(L.y - it.transform[5]) < 2.5);
      if (!l) ls.push((l = { y: it.transform[5], page: pi + 1, its: [] }));
      const x = it.transform[4];
      l.its.push({ x, r: x + (it.width || 0), s: it.str.trim() });
    }
    for (const l of ls) l.its.sort((a, b) => a.x - b.x);
    out.push(...ls);
  });
  return out;
}

const AMT = /^-?[\d,]+\.\d\d$/;
/** a data line: label (left of x 265), records (integer in the narrow column), amounts by column */
function dataOf(l: PLine, anch: number[]) {
  const label: string[] = [];
  let n: number | null = null;
  const amt: (number | null)[] = [null, null, null, null, null];
  for (const it of l.its) {
    if (AMT.test(it.s)) {
      let best = -1,
        bd = 1e9;
      anch.forEach((a, k) => {
        const d = Math.abs(a - it.r);
        if (d < bd) (bd = d), (best = k);
      });
      if (bd <= 30) amt[best] = num(it.s);
    } else if (/^\d+$/.test(it.s) && it.x > 262 && it.x < 310) n = +it.s;
    else if (it.x < 262) label.push(it.s);
  }
  return { label: label.join(' '), n, amt, has: n !== null || amt.some(a => a !== null) };
}

const zero = (): Amts => [0, 0, 0, 0, 0];
const SECHEAD = /^(\d{1,2}[A-C]?(?:\s*\(\w+\))?(?:\s*,\s*\d{1,2}[A-C]\(\d\))*)\s*[-–]/;

/** read the text of a filed GSTR-1A PDF (pdf.js text items, one list per page) */
export function parseOneAItems(pages: { items: TextItem[] }[], fileName = ''): OneAPdf {
  const lines = toLines(pages);
  const notes: string[] = [];
  const res: OneASummary = { gstin: '', fp: '', source: 'pdf', lines: [], other: [], notes };
  let fy = '',
    taxPeriod = '';
  let anch = ANCH;
  // header block
  let titleFiled = false;
  for (const l of lines) {
    const text = l.its.map(i => i.s).join(' ');
    if (/FORM\s+GSTR-1A/i.test(text)) titleFiled = titleFiled || /\bFILED\b/i.test(text);
    const val = (minX = 340) =>
      l.its
        .filter(i => i.x >= minX)
        .map(i => i.s)
        .join('');
    if (/^1\s+GSTIN/.test(text)) res.gstin = val().replace(/\s/g, '');
    else if (/Legal name of the registered person/i.test(text))
      res.legalName = l.its
        .filter(i => i.x >= 340)
        .map(i => i.s)
        .join(' ');
    else if (/^\(c\)/.test(text) && /ARN/.test(text) && !/ARN date/.test(text)) res.arn = val();
    else if (/^\(d\)\s+ARN date/.test(text)) res.arnDate = val();
    else if (/^Financial year/.test(text))
      fy = l.its
        .filter(i => i.x >= 700)
        .map(i => i.s)
        .join('');
    else if (/^Tax period/.test(text))
      taxPeriod = l.its
        .filter(i => i.x >= 700)
        .map(i => i.s)
        .join('');
  }
  res.filed = titleFiled || !!res.arn;
  const per = periodFrom(fy, taxPeriod);
  if (per) {
    res.fp = per.fp;
    res.quarterly = per.quarterly;
  } else notes.push(`Could not read the tax period (found "${fy} ${taxPeriod}"): enter the month by hand`);
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z]\w[Z]\w$/.test(res.gstin)) notes.push(`GSTIN "${res.gstin}" looks wrong: check the PDF`);
  if (!res.filed) notes.push('This GSTR-1A does not say FILED (a draft or a preview?): only a filed return should be used');

  // body
  let sec = '',
    head = '',
    ctx = '',
    pend = '',
    amdN = 0;
  const tot: Record<string, Amts> = {};
  const found: { id: string; n: number; amt: Amts; sec: string }[] = [];
  const otherLines: OneAOther[] = [];
  let subs: Record<string, { id: string; n: number; amt: Amts }[]> = {};
  for (const l of lines) {
    const text = l.its.map(i => i.s).join(' ');
    if (/Integrated/.test(text) && /Central/.test(text)) {
      const left = (w: string) => l.its.find(i => i.s.startsWith(w))?.x;
      const ls = [left('Value'), left('Integrated'), left('Central'), left('State'), left('Cess')];
      if (ls.every(v => v !== undefined)) anch = ls.map((v, k) => (v as number) + HOFF[k]);
      continue;
    }
    if (/IP Address|Description|^No\.|^records|^Type$/.test(text) && !AMT.test(text)) continue;
    const head0 = l.its[0];
    if (head0 && head0.x < 50 && SECHEAD.test(text)) {
      head = text;
      sec = SECHEAD.exec(text)![1].replace(/\s+/g, '');
      ctx = '';
      amdN = 0;
      pend = '';
      continue;
    }
    if (/^Total Liability/.test(text)) {
      const d = dataOf(l, anch);
      res.liability = d.amt.map(a => a ?? 0) as Amts;
      sec = 'LIAB';
      continue;
    }
    if (/^Verification/.test(text)) {
      sec = 'END';
      continue;
    }
    const d = dataOf(l, anch);
    if (!d.has) {
      // a heading or a wrapped label line: keep it as context for the rows that follow
      if (l.its[0] && l.its[0].x >= 55) {
        if (pend && l.its[0].x >= 70)
          pend += ' ' + text; // continuation of a wrapped label
        else ctx = text;
      }
      if (l.its[0] && l.its[0].x >= 70 && !pend) pend = '';
      continue;
    }
    const label = (pend ? pend + ' ' : '') + d.label;
    pend = '';
    const amt = d.amt.map(a => a ?? 0) as Amts;
    let n = d.n ?? 0;
    const lab = label.replace(/\s+/g, ' ').trim();
    // the portal counts the records on the "Amended amount - Total" line, not on the differential line
    if (/^Amended amount/i.test(lab)) amdN = n;
    else if (/^Net differential/i.test(lab) && d.n === null) n = amdN;
    const add = (id: string) => found.push({ id, n, amt, sec });
    const H = head.toLowerCase(),
      C = ctx.toLowerCase();
    const allZero = n === 0 && amt.every(a => a === 0);
    switch (sec) {
      case '4A':
        if (/^Total/.test(lab)) add('4A');
        break;
      case '4B':
        if (/^Total/.test(lab)) add('4B');
        break;
      case '5':
        if (/^Total/.test(lab)) add('5');
        break;
      case '6A':
        if (/^- ?EXPWOP/.test(lab)) add('6A-EXPWOP');
        else if (/^- ?EXPWP/.test(lab)) add('6A-EXPWP');
        break;
      case '6B':
        if (/^- ?SEZWOP/.test(lab)) add('6B-SEZWOP');
        else if (/^- ?SEZWP/.test(lab)) add('6B-SEZWP');
        break;
      case '6C':
        if (/^Total/.test(lab)) add('6C');
        break;
      case '7':
        if (/^Total/.test(lab)) add('7');
        break;
      case '9A': {
        const k = /reverse charge/.test(H)
          ? 'B2B-RC'
          : /table 4/.test(H)
            ? 'B2B'
            : /table 5/.test(H)
              ? 'B2CL'
              : /table 6a/.test(H)
                ? 'EXP'
                : /table 6b/.test(H)
                  ? 'SEZ'
                  : /table 6c/.test(H)
                    ? 'DE'
                    : '';
        if (!k) break;
        if (/^Net differential/i.test(lab)) {
          if (k === 'EXP' || k === 'SEZ') tot['9A-' + k] = amt;
          else add('9A-' + k);
        } else if (/^- ?(EXPWOP|EXPWP|SEZWOP|SEZWP)/.test(lab)) {
          const t = /^- ?(\w+)/.exec(lab)![1];
          (subs['9A-' + k] ||= []).push({ id: '9A-' + t, n, amt });
        }
        break;
      }
      case '9B': {
        if (/Net Total/i.test(lab)) {
          const k = /reverse charge/.test(C) ? '9B-B2B-RC' : /6b/.test(C) ? '9B-SEZ' : /6c/.test(C) ? '9B-DE' : '9B-B2B';
          add(k);
        } else if (/^- ?(B2CL|EXPWOP|EXPWP)/.test(lab) && /unregistered/.test(H)) add('9B-' + /^- ?(\w+)/.exec(lab)![1]);
        break;
      }
      case '9C': {
        if (/^Net Differential/i.test(lab)) add(/CDNURA/i.test(H) ? '9C-CDNUR' : '9C-CDNR');
        break;
      }
      case '10':
        if (/^Net differential/i.test(lab)) add('10');
        break;
      case 'LIAB':
      case 'END':
        break;
      default:
        // tables the tool does not combine: keep what is there to show a warning
        if (!allZero) otherLines.push({ sec: sec + ' ' + (head.split(/[-–]/)[1] || '').trim().slice(0, 60), label: lab, n, amt });
    }
  }
  // exports / SEZ amendments: the sub-lines are taken as the split of the "Net differential - Total" line when they tie
  for (const [k, sub] of Object.entries(subs)) {
    const t = tot[k] ?? zero();
    const sum = sub.reduce((a, x) => a.map((v, i) => v + x.amt[i]) as Amts, zero());
    if (sum.every((v, i) => Math.abs(v - t[i]) < 1)) for (const x of sub) found.push({ id: x.id, n: x.n, amt: x.amt, sec: '9A' });
    else if (t.some(v => v !== 0)) {
      const id = k === '9A-EXP' ? '9A-EXPWP' : '9A-SEZWP';
      found.push({ id, n: sub.reduce((a, x) => a + x.n, 0), amt: t, sec: '9A' });
      notes.push(
        `Table 9A ${k.slice(3)}: the lines below the total do not add up to it, so the total is taken as ${id.slice(3)} (with payment). Check`,
      );
    }
  }
  for (const f of found) {
    if (f.n === 0 && f.amt.every(a => a === 0)) continue;
    res.lines.push({ id: f.id, n: f.n, v: f.amt[0], i: f.amt[1], c: f.amt[2], s: f.amt[3], cs: f.amt[4] });
  }
  res.other = otherLines;
  if (!lines.length) notes.push('No text in the PDF: it looks scanned or printed as a picture. Use the sheet or typing instead');
  void fileName;
  return { oneA: res, gstin: res.gstin, period: res.fp, problems: [] };
}

// ---------- checks (PDF, typed and sheet alike) ----------
export interface OneACheck {
  level: 'bad' | 'warn' | 'info';
  msg: string;
  id?: string;
}
export function checkSummary(s: OneASummary): OneACheck[] {
  const out: OneACheck[] = [];
  for (const n of s.notes) out.push({ level: 'warn', msg: n });
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z]\w[Z]\w$/.test(s.gstin)) out.push({ level: 'bad', msg: 'GSTIN is missing or wrong' });
  if (!/^(0[1-9]|1[0-2])\d{4}$/.test(s.fp))
    out.push({ level: 'bad', msg: 'Return period is missing (month and year, like 032026)' });
  const seen = new Set<string>();
  for (const l of s.lines) {
    const sp = SPEC_BY_ID.get(l.id);
    if (!sp) {
      out.push({ level: 'bad', msg: `Unknown line ${l.id}`, id: l.id });
      continue;
    }
    if (seen.has(l.id)) out.push({ level: 'bad', msg: `${l.id} appears twice`, id: l.id });
    seen.add(l.id);
    if (!sp.igst && l.i) out.push({ level: 'warn', msg: `${l.id}: ${sp.label} normally has no IGST`, id: l.id });
    if (!sp.cgst && (l.c || l.s))
      out.push({ level: 'warn', msg: `${l.id}: ${sp.label} has no CGST/SGST column on the form`, id: l.id });
    if (l.n === 0 && l.v !== 0) out.push({ level: 'warn', msg: `${l.id}: amount but 0 records`, id: l.id });
    const tax = l.i + l.c + l.s + l.cs;
    if (sp.group === 'new' && sp.fam !== 'B2CS' && sp.fam !== 'CDN' && sp.fam !== 'CDNUR' && (l.v < 0 || tax < 0))
      out.push({ level: 'warn', msg: `${l.id}: negative amount in a table that cannot be negative`, id: l.id });
    if (l.c && Math.abs(l.c - l.s) > 1)
      out.push({
        level: 'warn',
        msg: `${l.id}: CGST ${l.c} and SGST ${l.s} differ: intra-State tax is normally equal`,
        id: l.id,
      });
  }
  // the form's own "Total liability" row (outward supplies other than reverse charge) against the lines
  if (s.liability) {
    const sum = zero();
    for (const l of s.lines) {
      const sp = SPEC_BY_ID.get(l.id);
      if (!sp || sp.rcm === 'Y') continue;
      if (l.id.startsWith('9B') && sp.fam !== 'CDN' && sp.fam !== 'CDNUR') continue;
      [l.v, l.i, l.c, l.s, l.cs].forEach((v, k) => (sum[k] += v));
    }
    const diff = s.liability.map((v, k) => r2(v - sum[k]));
    if (diff.some(d => Math.abs(d) > 1))
      out.push({
        level: 'warn',
        msg: `The form's "Total liability" row (value ${s.liability[0]}, IGST ${s.liability[1]}, CGST ${s.liability[2]}, SGST ${s.liability[3]}, cess ${s.liability[4]}) differs from the lines read by ${diff.join(' / ')}. Tables not read (advances, e-commerce, nil) can be the reason; otherwise check the lines`,
      });
    else out.push({ level: 'info', msg: 'Lines tie to the form\'s "Total liability" row' });
  }
  const unread = s.other.filter(o => /^(8|11|14|15)/.test(o.sec));
  if (unread.length)
    out.push({
      level: 'warn',
      msg: `Not combined into the month: ${[...new Set(unread.map(o => o.sec.split(' ')[0]))].map(t => 'Table ' + t).join(', ')} have entries in this GSTR-1A (nil-rated, advances, e-commerce). Check them by hand`,
    });
  return out;
}

// ---------- sheet / paste / typed entry ----------
const ids = () => SPEC.map(s => s.id);
const norm = (v: unknown) => String(v ?? '').trim();
/** rows of a pasted text (tabs or commas) */
export function rowsOfText(t: string): string[][] {
  return t
    .split(/\r?\n/)
    .filter(l => l.trim())
    .map(l => (l.includes('\t') ? l.split('\t') : l.split(',')).map(c => c.trim().replace(/^"|"$/g, '')));
}
/** read the entry layout (also what the template has): GSTIN and period rows, then one row per line id */
export function fromRows(rows: unknown[][], source: 'sheet' | 'paste'): OneASummary {
  const s: OneASummary = { gstin: '', fp: '', source, lines: [], other: [], notes: [] };
  const idset = new Set(ids());
  for (const r of rows) {
    const c = r.map(norm);
    const k = (c[0] || '').toUpperCase();
    const first = c.slice(1).find(x => x);
    if (/^GSTIN/.test(k)) s.gstin = (first || '').toUpperCase();
    else if (/^(RETURN )?PERIOD|^MONTH/.test(k)) {
      const m = /(\d{1,2})\D*(\d{4})/.exec(first || '');
      if (m) s.fp = m[1].padStart(2, '0') + m[2];
    } else if (/^QUARTER/.test(k)) s.quarterly = /^(y|yes|1|true)/i.test(first || '');
    else if (idset.has(k)) {
      const nums = c
        .slice(1)
        .filter(x => x !== '' && /^-?[\d,]*\.?\d+$/.test(x.replace(/\s/g, '')))
        .map(num);
      const [n = 0, v = 0, i = 0, cg = 0, sg = 0, cs = 0] = nums;
      if (n || v || i || cg || sg || cs) s.lines.push({ id: k, n, v, i, c: cg, s: sg, cs });
    }
  }
  return s;
}
/** a CSV the user can open in Excel, fill in and load back (or paste from) */
export function templateCsv(gstin = '', fp = ''): string {
  const q = (x: string) => (/[",]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x);
  const head = [
    ['GSTIN', gstin],
    ['Return period (MMYYYY)', fp],
    ['Quarterly return? (yes/no)', 'no'],
    [],
    ['Line', 'What it is (form table)', 'Records', 'Value', 'IGST', 'CGST', 'SGST/UTGST', 'Cess'],
  ];
  const body = SPEC.map(s => [s.id, `Table ${s.table}: ${s.label}`, '', '', '', '', '', '']);
  return [...head, ...body].map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}

/** the JSON file that carries a GSTR-1A summary through the tool (read back by isGstr1 / extract) */
export function toJson(s: OneASummary): Gstr1Json {
  return {
    gstin: s.gstin,
    fp: s.fp,
    ...(s.quarterly ? { filing_typ: 'Q' } : {}),
    gstr1a_summary: s,
  };
}
export const fileNameOf = (s: OneASummary) => `GSTR1A_${s.gstin}_${s.fp}.json`;
