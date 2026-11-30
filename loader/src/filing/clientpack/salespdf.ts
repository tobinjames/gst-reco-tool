// The GSTR-1 client summary: ONE A4 page a small-business owner can read in a minute and confirm by reply. Big numbers, plain words,
// who the sales were to and a few things to look at. No charts, no tick boxes. The detail is in the Excel workings.
import { Doc, Page, A4, BRAND, hex, fit, textWidth, Rgb } from './pdf';
import { LOGO_PATHS } from './logo';
import { SalesAnalysis } from './analyse';

export interface PackInfo {
  legalName: string;
  gstin: string;
  /** shown in the footer: who prepared the pack and when */
  preparedBy: string;
  preparedOn: string;
  /** pack reference: period and the short fingerprint of the JSON it describes */
  ref: string;
  /** technical checks: not shown to the client (they are in the Excel workings) */
  checks?: string[];
  /** date by which the client is asked to reply (dd-mm-yyyy), if any */
  replyBy?: string;
  /** one line about the due date or a late fee, if it matters */
  dueNote?: string;
}
const INK = hex('1B2033'),
  MUTED = hex('6B7388'),
  SOFT = hex('F3F4FB'),
  LINE = hex('E1E4F0'),
  TRACK = hex('E6E9F6'),
  LIGHT = hex('A9B1DD'),
  GOOD = hex('1F8A5B'),
  WARM = hex('FFF6E0'),
  WARMLINE = hex('F0D9A0');
const M = 44,
  W = A4.w - 2 * M;

/** Indian digit grouping, "Rs" because the built-in PDF fonts have no rupee sign */
export function rs(v: number, decimals = 0): string {
  const neg = v < 0;
  const s = Math.abs(v).toFixed(decimals);
  const [i, d] = s.split('.');
  const last3 = i.slice(-3),
    rest = i.slice(0, -3);
  const g = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return (neg ? '-' : '') + 'Rs ' + g + (d ? '.' + d : '');
}
const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;
/** break a text into lines that fit the width */
export function wrap(s: string, width: number, size: number, bold = false): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w;
    if (textWidth(t, size, bold) > width && cur) out.push(cur), (cur = w);
    else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
function section(p: Page, y: number, title: string, note?: string) {
  p.text(M, y, title, { size: 12, bold: true, color: INK });
  if (note) p.text(M + W, y, note, { size: 8.5, color: MUTED, align: 'right' });
  return y + 16;
}
/** a share bar row: label, bar, amount */
function row(p: Page, y: number, label: string, share: number, amount: string, strong = false) {
  const lw = 200,
    aw = 96,
    bw = W - lw - aw - 16;
  p.text(M, y + 8, fit(label, lw - 10, 10, strong), { size: 10, bold: strong, color: INK });
  p.rrect(M + lw, y + 2, bw, 8, 4, TRACK);
  if (share > 0) p.rrect(M + lw, y + 2, Math.max(8, bw * Math.min(1, share)), 8, 4, BRAND);
  p.text(M + W, y + 9, amount, { size: 10, bold: true, color: INK, align: 'right' });
  return y + 22;
}
function card(p: Page, x: number, y: number, w: number, h: number, label: string, value: string, sub?: string, accent = false) {
  p.rrect(x, y, w, h, 10, accent ? BRAND : SOFT);
  p.text(x + 16, y + 22, label, { size: 9.5, color: accent ? hex('DDE1F2') : MUTED });
  p.text(x + 16, y + 50, value, { size: 22, bold: true, color: accent ? [1, 1, 1] : BRAND });
  if (sub) p.text(x + 16, y + 68, sub, { size: 9, color: accent ? hex('DDE1F2') : MUTED });
}

export function salesPdf(a: SalesAnalysis, info: PackInfo): Uint8Array {
  const doc = new Doc();
  doc.title = `Sales summary ${a.label} - ${info.legalName}`;
  const p = doc.add();
  const month = a.label;

  // header
  p.svg(LOGO_PATHS, M, 30, 0.1, BRAND);
  p.text(M + W, 44, 'Sales summary', { size: 10, bold: true, color: BRAND, align: 'right' });
  p.text(M + W, 58, 'for your confirmation', { size: 9, color: MUTED, align: 'right' });
  p.text(M, 100, `Your sales for ${month}`, { size: 24, bold: true, color: INK });
  p.text(M, 120, `${info.legalName || 'Client'}   |   GSTIN ${info.gstin}`, { size: 10, color: MUTED });

  // the two numbers that matter
  let y = 142;
  const cw = (W - 12) / 2;
  card(
    p,
    M,
    y,
    cw,
    82,
    'Total sales',
    rs(a.total.taxable),
    `${a.documents} invoice${a.documents === 1 ? '' : 's'} and notes`,
    true,
  );
  card(p, M + cw + 12, y, cw, 82, 'GST on these sales', rs(a.total.tax), 'to be reported in your GSTR-1');
  y += 100;
  // the tax by type, in one plain line
  const parts = [
    ['CGST', a.total.cgst],
    ['SGST', a.total.sgst],
    ['IGST', a.total.igst],
    ['Cess', a.total.cess],
  ].filter(([, v]) => v);
  p.text(M, y + 4, parts.map(([k, v]) => `${k} ${rs(v as number)}`).join('     '), { size: 10, color: MUTED });
  y += 34;

  // who the sales were to
  const b2b = a.byGroup.find(g => g.group === 'B2B')?.money.taxable ?? 0,
    b2c = a.byGroup.find(g => g.group === 'B2C')?.money.taxable ?? 0;
  if (a.variant === 'b2b') {
    y = section(p, y, 'Your biggest customers', `${a.topParties.length + a.otherParties.count} customers`);
    const top = a.topParties.slice(0, 4);
    for (const t of top) y = row(p, y, t.name, t.share, rs(t.taxable));
    const left = a.topParties.length - top.length + a.otherParties.count;
    if (left > 0) {
      const t = a.topParties.slice(top.length).reduce((s, x) => s + x.taxable, 0) + a.otherParties.taxable;
      y = row(p, y, `${left} other customer${left > 1 ? 's' : ''}`, b2b ? t / b2b : 0, rs(t));
    }
  } else if (a.variant === 'b2c') {
    y = section(p, y, 'What you sold, by GST rate');
    for (const r of a.byRate.filter(r => r.taxable).slice(0, 5)) y = row(p, y, `${r.rate}% GST`, r.share, rs(r.taxable));
  } else {
    y = section(p, y, 'Who you sold to');
    y = row(p, y, 'Businesses (with GSTIN)', b2b / (b2b + b2c || 1), rs(b2b), true);
    y = row(p, y, 'Retail customers', b2c / (b2b + b2c || 1), rs(b2c), true);
    y += 4;
    if (a.topParties.length) p.text(M, (y += 8), 'Biggest business customers', { size: 9, color: MUTED }), (y += 8);
    for (const t of a.topParties.slice(0, 3)) y = row(p, y, t.name, t.share, rs(t.taxable));
  }

  // things to look at: plain words, at most three
  const look = a.confirm.slice(0, 2);
  y += 10;
  if (look.length) {
    const lines = look.map(t => wrap(t, W - 52, 9.5));
    const h = 34 + lines.reduce((s, l) => s + l.length * 12 + 4, 0);
    p.rrect(M, y, W, h, 10, WARM, WARMLINE);
    p.text(M + 16, y + 20, 'Please have a look at', { size: 10.5, bold: true, color: INK });
    let ly = y + 38;
    for (const l of lines) {
      p.rrect(M + 16, ly - 7, 5, 5, 2.5, hex('D9A400'));
      l.forEach((t, i) => p.text(M + 30, ly + i * 12, t, { size: 9.5, color: INK }));
      ly += l.length * 12 + 4;
    }
    y += h + 12;
  }
  // closing line: the client simply replies to the message that carried this page
  const cy = y + 14;
  const ask = wrap(
    `Please reply to us${info.replyBy ? ` by ${info.replyBy}` : ''} to confirm, or tell us what to change. We file your GSTR-1 after you confirm.`,
    W - 40,
    10,
  );
  const ch = 52 + ask.length * 13 + (info.dueNote ? 16 : 0);
  p.rrect(M, cy, W, ch, 12, SOFT);
  p.text(M + 20, cy + 28, 'Does this look right?', { size: 14, bold: true, color: BRAND });
  ask.forEach((t, i) => p.text(M + 20, cy + 48 + i * 13, t, { size: 10, color: INK }));
  if (info.dueNote) p.text(M + 20, cy + 48 + ask.length * 13 + 6, fit(info.dueNote, W - 40, 8.5), { size: 8.5, color: MUTED });

  return doc.build(pg => {
    pg.text(
      M,
      A4.h - 28,
      `Prepared by ${info.preparedBy || 'James & James LLP'}, Chartered Accountants, on ${info.preparedOn}. Full workings are in the Excel file sent with this page.   Ref. ${info.ref}`,
      {
        size: 7.5,
        color: MUTED,
      },
    );
  });
}
export type { Rgb };
