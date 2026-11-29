// The GSTR-1 client dashboard: two A4 pages the client can read and confirm. Plain words, no internal codes.
import { Doc, Page, A4, BRAND, hex, fit, textWidth, Rgb } from './pdf';
import { LOGO_PATHS, LOGO_VIEWBOX } from './logo';
import { SalesAnalysis, periodName, Money } from './analyse';

export interface PackInfo {
  legalName: string;
  gstin: string;
  /** shown on every page: who prepared the pack and when */
  preparedBy: string;
  preparedOn: string;
  /** pack reference: period and the short fingerprint of the JSON it describes */
  ref: string;
  /** messages from the checks that failed or were overridden, in plain words */
  checks?: string[];
  /** date by which the client is asked to reply (dd-mm-yyyy), if any */
  replyBy?: string;
  /** due date of the return, with a reminder of the late fee when it is near or past (text) */
  dueNote?: string;
}
const INK = hex('1A1F2E'),
  MUTED = hex('6B7388'),
  RULE = hex('D3D7E6'),
  PALE = hex('E3E6F5'),
  WARN = hex('B3261E'),
  AMBER = hex('FFF8E1');
const M = 40,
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

function band(p: Page, title: string, sub: string) {
  p.rect(0, 0, A4.w, 74, BRAND);
  const k = 0.115;
  p.svg(LOGO_PATHS, M, 18, k, [1, 1, 1]);
  p.text(A4.w - M, 34, title, { size: 15, bold: true, color: [1, 1, 1], align: 'right' });
  p.text(A4.w - M, 52, sub, { size: 9, color: hex('DDE1F2'), align: 'right' });
  void LOGO_VIEWBOX;
}
function clientLine(p: Page, info: PackInfo, a: SalesAnalysis, y: number) {
  p.text(M, y, info.legalName || 'Client', { size: 13, bold: true, color: INK });
  p.text(M, y + 14, `GSTIN ${info.gstin}   |   Sales for ${periodName(a.period)}   |   GSTR-1`, { size: 9, color: MUTED });
}
function heading(p: Page, y: number, t: string) {
  p.text(M, y, t, { size: 10.5, bold: true, color: BRAND });
  p.line(M, y + 4, M + W, y + 4, BRAND, 0.8);
  return y + 18;
}
function kpi(p: Page, x: number, y: number, w: number, label: string, value: string, sub?: string) {
  p.rect(x, y, w, 52, PALE);
  p.text(x + 8, y + 15, label, { size: 8, color: MUTED });
  p.text(x + 8, y + 34, value, { size: 14, bold: true, color: BRAND });
  if (sub) p.text(x + 8, y + 46, sub, { size: 7.5, color: MUTED });
}
/** a table: columns [header, width, align] and rows of strings */
function table(
  p: Page,
  y: number,
  cols: [string, number, 'left' | 'right'][],
  rows: string[][],
  opts: { bold?: number[]; size?: number } = {},
) {
  const size = opts.size ?? 8.5;
  let x = M;
  p.rect(M, y - 10, W, 15, BRAND);
  for (const [h, w, al] of cols) {
    p.text(al === 'right' ? x + w - 4 : x + 4, y, h, { size: 8, bold: true, color: [1, 1, 1], align: al });
    x += w;
  }
  y += 14;
  rows.forEach((r, i) => {
    const bold = opts.bold?.includes(i);
    if (i % 2) p.rect(M, y - 9.5, W, 14, hex('F6F7FB'));
    x = M;
    cols.forEach(([, w, al], j) => {
      const t = fit(r[j] ?? '', w - 8, size, !!bold);
      p.text(al === 'right' ? x + w - 4 : x + 4, y, t, { size, bold: !!bold, color: INK, align: al });
      x += w;
    });
    y += 14;
  });
  return y + 4;
}
/** a horizontal bar with a label, used for shares */
function barRow(p: Page, y: number, label: string, share: number, value: string, w = W) {
  const lw = 190,
    bw = w - lw - 110;
  p.text(M, y, fit(label, lw - 8, 8.5), { size: 8.5, color: INK });
  p.rect(M + lw, y - 7, bw, 8, hex('EEF0F8'));
  if (share > 0) p.rect(M + lw, y - 7, Math.max(1.5, bw * Math.min(1, share)), 8, BRAND);
  p.text(M + lw + bw + 6, y, pct(share), { size: 8.5, color: MUTED });
  p.text(M + w, y, value, { size: 8.5, color: INK, align: 'right' });
  return y + 15;
}
function trendChart(p: Page, y: number, a: SalesAnalysis) {
  const h = 78,
    n = a.trend.length;
  if (!n) return y;
  const max = Math.max(...a.trend.map(t => Math.max(t.taxable, 0)), 1);
  const bw = Math.min(46, (W - 20) / n - 14);
  p.line(M, y + h, M + W, y + h);
  a.trend.forEach((t, i) => {
    const x = M + 14 + i * ((W - 20) / n);
    const bh = Math.max(1, (Math.max(t.taxable, 0) / max) * (h - 18));
    p.rect(x, y + h - bh, bw, bh, t.here ? BRAND : hex('9AA3D4'));
    p.text(x + bw / 2, y + h - bh - 3, rs(t.taxable / 100000, 1).replace('Rs ', '') + 'L', {
      size: 7,
      color: MUTED,
      align: 'center',
    });
    p.text(x + bw / 2, y + h + 11, periodName(t.period, true), { size: 7.5, color: INK, align: 'center' });
  });
  return y + h + 24;
}
const sum = (m: Money) => m.tax;

export function salesPdf(a: SalesAnalysis, info: PackInfo): Uint8Array {
  const doc = new Doc();
  doc.title = `Sales summary ${periodName(a.period)} - ${info.legalName}`;
  let p = doc.add();
  band(p, 'Sales summary for your confirmation', `${periodName(a.period)}  |  before GSTR-1 is filed`);
  clientLine(p, info, a, 100);
  let y = 126;
  const w4 = (W - 3 * 8) / 4;
  kpi(p, M, y, w4, 'Sales (taxable value)', rs(a.total.taxable), `${a.documents} documents`);
  kpi(p, M + (w4 + 8), y, w4, 'GST on these sales', rs(a.total.tax), 'IGST + CGST + SGST + cess');
  const nr = a.byGroup.find(g => g.group === 'B2B'),
    nc = a.byGroup.find(g => g.group === 'B2C');
  kpi(
    p,
    M + 2 * (w4 + 8),
    y,
    w4,
    a.variant === 'b2c' ? 'Retail (B2C) sales' : 'Sales to businesses',
    rs((a.variant === 'b2c' ? nc : nr)?.money.taxable ?? 0),
    `${(a.variant === 'b2c' ? nc : nr)?.docs ?? 0} documents`,
  );
  kpi(
    p,
    M + 3 * (w4 + 8),
    y,
    w4,
    'Credit notes',
    rs(-a.notes.credit.money.taxable),
    `${a.notes.credit.docs} note${a.notes.credit.docs === 1 ? '' : 's'}`,
  );
  y += 70;
  y = heading(p, y, 'GST by type');
  y = table(
    p,
    y,
    [
      ['Tax', 140, 'left'],
      ['Amount', 120, 'right'],
    ],
    [
      ['Central GST (CGST)', rs(a.total.cgst)],
      ['State GST (SGST/UTGST)', rs(a.total.sgst)],
      ['Integrated GST (IGST)', rs(a.total.igst)],
      ['Cess', rs(a.total.cess)],
      ['Total GST', rs(a.total.tax)],
    ],
    { bold: [4] },
  );
  y += 4;
  y = heading(p, y, 'Where the sales come from');
  y = table(
    p,
    y,
    [
      ['Type of sale', 190, 'left'],
      ['Documents', 70, 'right'],
      ['Taxable value', 130, 'right'],
      ['GST', 125, 'right'],
    ],
    [
      ...a.byGroup.map(g => [g.group, String(g.docs), rs(g.money.taxable), rs(sum(g.money))]),
      ['Total', String(a.documents), rs(a.total.taxable), rs(a.total.tax)],
    ],
    { bold: [a.byGroup.length] },
  );
  y += 4;
  // the part that depends on the kind of client
  if (a.variant !== 'b2c') {
    y = heading(
      p,
      y,
      a.variant === 'mixed' ? `Largest business customers (${pct(a.b2bShare)} of sales are to businesses)` : 'Largest customers',
    );
    const top = a.topParties.slice(0, a.variant === 'mixed' ? 5 : 10);
    top.forEach(t => (y = barRow(p, y, `${t.name} (${t.gstin})`, t.share, rs(t.taxable))));
    const left = a.topParties.length - top.length + a.otherParties.count;
    if (left > 0) {
      const t = a.topParties.slice(top.length).reduce((s, x) => s + x.taxable, 0) + a.otherParties.taxable;
      y = barRow(
        p,
        y,
        `${left} other customer${left > 1 ? 's' : ''}`,
        a.total.taxable ? t / (a.byGroup.find(g => g.group === 'B2B')?.money.taxable || 1) : 0,
        rs(t),
      );
    }
    if (!top.length) p.text(M, y, 'No sales to registered customers in this period.', { size: 9, color: MUTED }), (y += 15);
  }
  if (a.variant !== 'b2b') {
    y += 6;
    if (y > 640) {
      p = doc.add();
      band(p, 'Sales summary for your confirmation', `${periodName(a.period)}  |  continued`);
      y = 100;
    }
    y = heading(p, y, 'Sales by GST rate');
    a.byRate.filter(r => r.taxable).forEach(r => (y = barRow(p, y, `${r.rate}% GST`, r.share, rs(r.taxable))));
    y += 6;
    y = heading(p, y, 'Sales by state of supply');
    a.byState.slice(0, 6).forEach(s => (y = barRow(p, y, s.state, s.share, rs(s.taxable))));
    if (a.variant === 'b2c' && a.topDays.length) {
      y += 6;
      y = heading(p, y, 'Days with the highest sales');
      y = table(
        p,
        y,
        [
          ['Date', 120, 'left'],
          ['Bills', 80, 'right'],
          ['Sales', 150, 'right'],
        ],
        a.topDays.map(d => [d.date.split('-').reverse().join('-'), String(d.docs), rs(d.taxable)]),
      );
    }
  }
  // page 2
  p = doc.add();
  band(p, 'Sales summary for your confirmation', `${periodName(a.period)}  |  trend and points to confirm`);
  clientLine(p, info, a, 100);
  y = 130;
  y = heading(p, y, 'Sales over the last months (Rs lakh, taxable value)');
  y = trendChart(p, y + 4, a);
  if (a.previous || a.lastYear) {
    y = table(
      p,
      y,
      [
        ['', 150, 'left'],
        ['Sales', 125, 'right'],
        ['GST', 125, 'right'],
        ['Change in sales', 115, 'right'],
      ],
      [
        [periodName(a.period), rs(a.total.taxable), rs(a.total.tax), ''],
        ...(a.previous
          ? [
              [
                periodName(a.previous.period),
                rs(a.previous.taxable),
                rs(a.previous.tax),
                a.previous.taxable
                  ? `${a.total.taxable >= a.previous.taxable ? '+' : '-'}${pct(Math.abs(a.total.taxable - a.previous.taxable) / a.previous.taxable)}`
                  : '',
              ],
            ]
          : []),
        ...(a.lastYear
          ? [
              [
                periodName(a.lastYear.period),
                rs(a.lastYear.taxable),
                rs(a.lastYear.tax),
                a.lastYear.taxable
                  ? `${a.total.taxable >= a.lastYear.taxable ? '+' : '-'}${pct(Math.abs(a.total.taxable - a.lastYear.taxable) / a.lastYear.taxable)}`
                  : '',
              ],
            ]
          : []),
      ],
      { bold: [0] },
    );
  }
  y += 6;
  if (a.changes.length) {
    y = heading(p, y, 'What changed');
    for (const c of a.changes) p.text(M + 8, y, '-  ' + fit(c, W - 20, 9), { size: 9 }), (y += 14);
    y += 6;
  }
  y = heading(p, y, a.confirm.length ? 'Please look at these' : 'Points to confirm');
  if (!a.confirm.length) p.text(M + 8, y, 'Nothing unusual found in this month.', { size: 9, color: MUTED }), (y += 16);
  for (const c of a.confirm) {
    const lines = wrap(c, W - 24, 9);
    lines.forEach((l, i) => p.text(M + (i ? 20 : 8), y + i * 12, (i ? '' : '-  ') + l, { size: 9 }));
    y += lines.length * 12 + 4;
  }
  if (info.checks?.length) {
    y += 4;
    y = heading(p, y, 'Checks made before filing');
    for (const c of info.checks.slice(0, 6)) {
      const lines = wrap(c, W - 24, 8.5);
      lines.forEach((l, i) => p.text(M + (i ? 20 : 8), y + i * 11, (i ? '' : '-  ') + l, { size: 8.5, color: MUTED }));
      y += lines.length * 11 + 3;
    }
  }
  if (info.dueNote) {
    y += 6;
    const lines = wrap(info.dueNote, W - 20, 9);
    p.rect(M, y - 11, W, lines.length * 12 + 10, AMBER, hex('E0C060'));
    lines.forEach((l, i) => p.text(M + 10, y + i * 12, l, { size: 9, bold: !i, color: INK }));
    y += lines.length * 12 + 16;
  }
  // confirmation block, bottom of page 2
  const by = Math.max(y + 10, 640);
  if (by > 740) p = doc.add();
  const cy = by > 740 ? 100 : by;
  p.rect(M, cy, W, 120, undefined, BRAND, 1);
  p.text(M + 12, cy + 20, 'Your confirmation', { size: 11, bold: true, color: BRAND });
  p.text(M + 12, cy + 36, `Please confirm that the sales and GST shown for ${periodName(a.period)} are complete and correct.`, {
    size: 9,
  });
  box(p, M + 12, cy + 48, 'Confirmed');
  box(p, M + 110, cy + 48, 'I have queries');
  p.text(M + 12, cy + 94, 'Name and signature:', { size: 8.5, color: MUTED });
  p.line(M + 100, cy + 95, M + 290, cy + 95, MUTED);
  p.text(M + 305, cy + 94, 'Date:', { size: 8.5, color: MUTED });
  p.line(M + 335, cy + 95, M + 440, cy + 95, MUTED);
  p.text(M + 12, cy + 112, `Reference ${info.ref}${info.replyBy ? `   |   please reply by ${info.replyBy}` : ''}`, {
    size: 8,
    color: MUTED,
  });
  void INK;
  return doc.build((pg, no, total) => {
    pg.line(M, A4.h - 38, M + W, A4.h - 38, RULE);
    pg.text(M, A4.h - 26, `Prepared by ${info.preparedBy || 'James & James LLP'} on ${info.preparedOn}   |   ${info.ref}`, {
      size: 7.5,
      color: MUTED,
    });
    pg.text(A4.w - M, A4.h - 26, `Page ${no} of ${total}`, { size: 7.5, color: MUTED, align: 'right' });
  });
}
function box(p: Page, x: number, y: number, label: string) {
  p.rect(x, y, 11, 11, undefined, MUTED, 0.8);
  p.text(x + 17, y + 9, label, { size: 9 });
}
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
export type { Rgb };
