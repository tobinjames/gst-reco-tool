// A small PDF writer for the client packs: A4 pages, the built-in Helvetica fonts (no font files), vector rectangles, lines
// and paths (the J&J logo is an SVG path turned into PDF drawing operators). No library and nothing is sent anywhere.
// The rupee sign is not in the built-in fonts, so amounts are printed "Rs 12,34,567" (decision for Tobin: embed a font instead).
export const A4 = { w: 595, h: 842 };
export type Rgb = [number, number, number];
export const hex = (h: string): Rgb => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
export const BRAND = hex('2C388E');

// Helvetica and Helvetica-Bold advance widths of the printable ASCII characters 32..126 (per 1000 em)
const W_REG = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778,
  722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const W_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778,
  722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278,
  556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
/** keep to what the built-in font prints: map the usual symbols, replace anything else by '?' */
export function ascii(s: string): string {
  return s
    .replace(/₹/g, 'Rs ')
    .replace(/[–—−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, '-')
    .replace(/[^\x20-\x7e]/g, '?');
}
export const textWidth = (s: string, size: number, bold = false) =>
  (ascii(s)
    .split('')
    .reduce((a, c) => a + (bold ? W_BOLD : W_REG)[c.charCodeAt(0) - 32], 0) *
    size) /
  1000;
/** cut a text to a width, with "..." */
export function fit(s: string, width: number, size: number, bold = false): string {
  let t = ascii(s);
  if (textWidth(t, size, bold) <= width) return t;
  while (t.length > 1 && textWidth(t + '...', size, bold) > width) t = t.slice(0, -1);
  return t.trimEnd() + '...';
}
const esc = (s: string) => ascii(s).replace(/[\\()]/g, m => '\\' + m);
const f = (n: number) => (Math.round(n * 100) / 100).toString();
const col = (c: Rgb) => c.map(f).join(' ');

/** SVG path data (M L H V C Z, upper or lower case) to PDF drawing operators; (ox, oy) is where the SVG's 0,0 goes, y points down */
export function svgPathOps(d: string, ox: number, oy: number, k: number, pageH: number): string {
  const tok = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
  let i = 0,
    cmd = '',
    x = 0,
    y = 0,
    sx = 0,
    sy = 0;
  const out: string[] = [];
  const P = (px: number, py: number) => `${f(ox + px * k)} ${f(pageH - (oy + py * k))}`;
  const num = () => parseFloat(tok[i++]);
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') {
      out.push('h');
      x = sx;
      y = sy;
    } else if (C === 'M') {
      const a = num(),
        b = num();
      x = rel ? x + a : a;
      y = rel ? y + b : b;
      sx = x;
      sy = y;
      out.push(`${P(x, y)} m`);
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L') {
      const a = num(),
        b = num();
      x = rel ? x + a : a;
      y = rel ? y + b : b;
      out.push(`${P(x, y)} l`);
    } else if (C === 'H') {
      const a = num();
      x = rel ? x + a : a;
      out.push(`${P(x, y)} l`);
    } else if (C === 'V') {
      const a = num();
      y = rel ? y + a : a;
      out.push(`${P(x, y)} l`);
    } else if (C === 'C') {
      const v = [num(), num(), num(), num(), num(), num()];
      const p = v.map((n, j) => (rel ? n + (j % 2 ? y : x) : n));
      out.push(`${P(p[0], p[1])} ${P(p[2], p[3])} ${P(p[4], p[5])} c`);
      x = p[4];
      y = p[5];
    } else throw new Error(`svg path command ${cmd} not supported`);
  }
  return out.join('\n');
}

export interface TextOpts {
  size?: number;
  bold?: boolean;
  color?: Rgb;
  align?: 'left' | 'right' | 'center';
}
export class Page {
  ops: string[] = [];
  /** y is measured from the top of the page */
  rect(x: number, y: number, w: number, h: number, fill?: Rgb, stroke?: Rgb, lw = 0.5) {
    const p = `${f(x)} ${f(A4.h - y - h)} ${f(w)} ${f(h)} re`;
    if (fill && stroke) this.ops.push(`${col(fill)} rg ${col(stroke)} RG ${lw} w ${p} B`);
    else if (fill) this.ops.push(`${col(fill)} rg ${p} f`);
    else if (stroke) this.ops.push(`${col(stroke)} RG ${lw} w ${p} S`);
  }
  /** rounded rectangle (r = corner radius) */
  rrect(x: number, y: number, w: number, h: number, r: number, fill?: Rgb, stroke?: Rgb, lw = 0.5) {
    const k = 0.5523 * r,
      X = x,
      Y = A4.h - y - h;
    const path = `${f(X + r)} ${f(Y)} m ${f(X + w - r)} ${f(Y)} l ${f(X + w - r + k)} ${f(Y)} ${f(X + w)} ${f(Y + r - k)} ${f(X + w)} ${f(Y + r)} c ${f(X + w)} ${f(Y + h - r)} l ${f(X + w)} ${f(Y + h - r + k)} ${f(X + w - r + k)} ${f(Y + h)} ${f(X + w - r)} ${f(Y + h)} c ${f(X + r)} ${f(Y + h)} l ${f(X + r - k)} ${f(Y + h)} ${f(X)} ${f(Y + h - r + k)} ${f(X)} ${f(Y + h - r)} c ${f(X)} ${f(Y + r)} l ${f(X)} ${f(Y + r - k)} ${f(X + r - k)} ${f(Y)} ${f(X + r)} ${f(Y)} c h`;
    if (fill && stroke) this.ops.push(`${col(fill)} rg ${col(stroke)} RG ${lw} w ${path} B`);
    else if (fill) this.ops.push(`${col(fill)} rg ${path} f`);
    else if (stroke) this.ops.push(`${col(stroke)} RG ${lw} w ${path} S`);
  }
  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = [0.8, 0.82, 0.88], lw = 0.5) {
    this.ops.push(`${col(color)} RG ${lw} w ${f(x1)} ${f(A4.h - y1)} m ${f(x2)} ${f(A4.h - y2)} l S`);
  }
  text(x: number, y: number, s: string, o: TextOpts = {}) {
    const size = o.size ?? 9,
      bold = !!o.bold;
    const w = textWidth(s, size, bold);
    const px = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    this.ops.push(
      `BT ${col(o.color ?? [0.1, 0.12, 0.18])} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${f(px)} ${f(A4.h - y)} Td (${esc(s)}) Tj ET`,
    );
  }
  /** SVG path filled with a colour: the logo */
  svg(d: string[], x: number, y: number, k: number, fill: Rgb) {
    this.ops.push(`${col(fill)} rg`);
    for (const p of d) this.ops.push(svgPathOps(p, x, y, k, A4.h) + '\nf');
  }
}
export class Doc {
  pages: Page[] = [];
  title = '';
  add(): Page {
    const p = new Page();
    this.pages.push(p);
    return p;
  }
  /** the file; `footer(pageNo, total)` is drawn last on every page */
  build(footer?: (p: Page, no: number, total: number) => void): Uint8Array {
    this.pages.forEach((p, i) => footer?.(p, i + 1, this.pages.length));
    const objs: string[] = [];
    const add = (s: string) => objs.push(s) && objs.length;
    const cat = add('');
    const pagesObj = add('');
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids: number[] = [];
    for (const p of this.pages) {
      const body = p.ops.join('\n');
      const c = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      kids.push(
        add(
          `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`,
        ),
      );
    }
    const info = add(`<< /Title (${esc(this.title)}) /Producer (J&J GST Reco Loader) >>`);
    objs[cat - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const off: number[] = [];
    objs.forEach((o, i) => {
      off.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }
}
