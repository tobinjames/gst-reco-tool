// A small evaluator for the formulas of the GSTR-9 workbook, so the summary can be shown before Excel has calculated the file.
// Uses the cached value of a cell when there is one, otherwise evaluates its formula. Supports the functions the workbook's
// summary rows use (SUMIFS, IF, IFERROR, INDEX/MATCH, AND, OR, N, LEFT, ABS, MIN, MAX, ROUND, SUM, COUNTIF with a plain criterion);
// anything else throws Unsupported and the caller shows that figure as "not available". Read-only; never writes.
import { Reader } from './xlsx';

export class Unsupported extends Error {}
type V = number | string | boolean | null;
interface Rng {
  sheet: string;
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}
type Val = V | Rng;
const isRng = (x: Val): x is Rng => typeof x === 'object' && x !== null;
const colNum = (c: string) => c.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n: number) => {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const MAXROW = 1048576;

export class Evaluator {
  private cells = new Map<string, Map<string, { v: any; f: boolean; ftext?: string }>>();
  /** true once a formula without a saved result was worked out */
  evaluated = false;
  private memo = new Map<string, V>();
  private busy = new Set<string>();
  private cols = new Map<string, Map<number, Map<number, number>>>(); // sheet → col → row (for used-row lists)
  constructor(private rd: Reader) {}

  async load(sheets: string[]) {
    for (const s of sheets) if (this.rd.has(s) && !this.cells.has(s)) this.cells.set(s, (await this.rd.sheet(s)) as any);
  }
  private usedRows(sheet: string, col: number): number[] {
    let m = this.cols.get(sheet);
    if (!m) this.cols.set(sheet, (m = new Map()));
    let rows = m.get(col);
    if (!rows) {
      rows = new Map();
      const cm = this.cells.get(sheet);
      const name = colName(col);
      if (cm)
        for (const k of cm.keys())
          if (k.startsWith(name) && /^\d+$/.test(k.slice(name.length))) rows.set(+k.slice(name.length), 1);
      m.set(col, rows);
    }
    return [...rows.keys()];
  }

  /** value of one cell (cached, or evaluated) */
  cell(sheet: string, ref: string): V {
    const key = sheet + '!' + ref;
    if (this.memo.has(key)) return this.memo.get(key)!;
    if (!this.cells.has(sheet) && this.rd.has(sheet)) throw new Unsupported('sheet not loaded');
    const c = this.cells.get(sheet)?.get(ref);
    let out: V;
    if (!c) out = null;
    else if (c.v !== null && c.v !== undefined && !(typeof c.v === 'object' && 'error' in c.v)) out = c.v;
    else if (c.v && typeof c.v === 'object') out = null;
    else if (!c.f || !c.ftext) out = null;
    else {
      if (this.busy.has(key)) throw new Unsupported('circular');
      this.evaluated = true;
      this.busy.add(key);
      try {
        out = this.eval(c.ftext, sheet);
      } finally {
        this.busy.delete(key);
      }
    }
    this.memo.set(key, out);
    return out;
  }

  eval(formula: string, sheet: string): V {
    const p = new Parser(formula, sheet, this);
    const v = p.parse();
    return isRng(v) ? this.first(v) : v;
  }
  first(r: Rng): V {
    return this.cell(r.sheet, colName(r.c1) + r.r1);
  }
  /** cells of a range that exist (rows beyond the used area are blank) */
  rangeRows(r: Rng, col: number): number[] {
    return this.usedRows(r.sheet, col).filter(x => x >= r.r1 && x <= r.r2);
  }
  name(n: string): string | undefined {
    return this.rd.names.get(n);
  }
}

const num = (x: V): number =>
  typeof x === 'number' ? x : x === null || x === '' ? 0 : typeof x === 'boolean' ? +x : Number.isFinite(+x) ? +x : NaN;
const truthy = (x: V) => (typeof x === 'string' ? x !== '' : !!x);

class Parser {
  private i = 0;
  constructor(
    private s: string,
    private sheet: string,
    private ev: Evaluator,
  ) {}
  parse(): Val {
    const v = this.cmp();
    this.ws();
    if (this.i < this.s.length) throw new Unsupported('trailing ' + this.s.slice(this.i, this.i + 10));
    return v;
  }
  private ws() {
    while (this.s[this.i] === ' ') this.i++;
  }
  private peek(t: string) {
    this.ws();
    return this.s.startsWith(t, this.i);
  }
  private eat(t: string) {
    if (!this.peek(t)) return false;
    this.i += t.length;
    return true;
  }
  private scalar(x: Val): V {
    return isRng(x) ? this.ev.first(x) : x;
  }
  private cmp(): Val {
    const a = this.add();
    for (const op of ['<=', '>=', '<>', '<', '>', '=']) {
      if (this.peek(op)) {
        this.i += op.length;
        const x = this.scalar(a),
          y = this.scalar(this.add());
        const both =
          typeof x === 'string' && typeof y === 'string'
            ? [x.toLowerCase(), y.toLowerCase()]
            : [typeof x === 'string' ? x : num(x), typeof y === 'string' ? y : num(y)];
        const [l, r] = both as [any, any];
        const nullish = (v: V) => v === null || v === '';
        if (op === '=') return typeof l !== typeof r ? nullish(x) && nullish(y) : l === r;
        if (op === '<>') return typeof l !== typeof r ? !(nullish(x) && nullish(y)) : l !== r;
        return op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r;
      }
    }
    return a;
  }
  private add(): Val {
    let a = this.mul();
    for (;;) {
      if (this.peek('+')) {
        this.i++;
        a = num(this.scalar(a)) + num(this.scalar(this.mul()));
      } else if (this.peek('-')) {
        this.i++;
        a = num(this.scalar(a)) - num(this.scalar(this.mul()));
      } else if (this.peek('&')) {
        this.i++;
        const x = this.scalar(a),
          y = this.scalar(this.mul());
        a = (x ?? '') + '' + (y ?? '');
      } else return a;
    }
  }
  private mul(): Val {
    let a = this.un();
    for (;;) {
      if (this.peek('*')) {
        this.i++;
        a = num(this.scalar(a)) * num(this.scalar(this.un()));
      } else if (this.peek('/')) {
        this.i++;
        const d = num(this.scalar(this.un()));
        if (d === 0) throw new Unsupported('div0');
        a = num(this.scalar(a)) / d;
      } else return a;
    }
  }
  private un(): Val {
    if (this.eat('-')) return -num(this.scalar(this.un()));
    if (this.eat('+')) return this.un();
    return this.primary();
  }
  private primary(): Val {
    this.ws();
    const s = this.s;
    if (this.eat('(')) {
      const v = this.cmp();
      if (!this.eat(')')) throw new Unsupported('paren');
      return v;
    }
    if (s[this.i] === '"') {
      let j = this.i + 1,
        out = '';
      for (; j < s.length; j++) {
        if (s[j] === '"') {
          if (s[j + 1] === '"') {
            out += '"';
            j++;
          } else break;
        } else out += s[j];
      }
      this.i = j + 1;
      return out;
    }
    const n = s.slice(this.i).match(/^\d+(\.\d+)?([eE][+-]?\d+)?/);
    if (n) {
      this.i += n[0].length;
      return +n[0];
    }
    // reference, range, function or name
    const m = s
      .slice(this.i)
      .match(
        /^(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(\$?[A-Z]{1,3}\$?\d+|\$?[A-Z]{1,3}:\$?[A-Z]{1,3})(?::(\$?[A-Z]{1,3}\$?\d+))?(?![A-Za-z0-9_(])/,
      );
    if (m) {
      this.i += m[0].length;
      const sheet = m[1] ? m[1].replace(/^'|'$/g, '').replace(/''/g, "'") : this.sheet;
      return this.ref(sheet, m[2], m[3]);
    }
    const f = s.slice(this.i).match(/^([A-Za-z_][A-Za-z0-9_.]*)\(/);
    if (f) {
      this.i += f[0].length;
      return this.call(f[1].toUpperCase());
    }
    const nm = s.slice(this.i).match(/^[A-Za-z_][A-Za-z0-9_.]*/);
    if (nm) {
      const w = nm[0].toUpperCase();
      this.i += nm[0].length;
      if (w === 'TRUE') return true;
      if (w === 'FALSE') return false;
      const target = this.ev.name(nm[0]);
      if (!target) throw new Unsupported('name ' + nm[0]);
      if (/^-?\d+(\.\d+)?$/.test(target)) return +target;
      if (target.startsWith('"')) return target.slice(1, -1);
      return this.scalar(new Parser(target, this.sheet, this.ev).parse());
    }
    throw new Unsupported('token ' + s.slice(this.i, this.i + 12));
  }
  private ref(sheet: string, a: string, b?: string): Val {
    a = a.replace(/\$/g, '');
    b = b?.replace(/\$/g, '');
    if (/^[A-Z]+:[A-Z]+$/.test(a)) {
      const [c1, c2] = a.split(':');
      return { sheet, c1: colNum(c1), c2: colNum(c2), r1: 1, r2: MAXROW };
    }
    const p = a.match(/^([A-Z]+)(\d+)$/)!;
    if (!b) return this.ev.cell(sheet, a);
    const q = b.match(/^([A-Z]+)(\d+)$/)!;
    return { sheet, c1: colNum(p[1]), r1: +p[2], c2: colNum(q[1]), r2: +q[2] };
  }
  private args(): Val[] {
    const out: Val[] = [];
    if (this.eat(')')) return out;
    for (;;) {
      out.push(this.cmp());
      if (this.eat(',')) continue;
      if (this.eat(')')) return out;
      throw new Unsupported('args');
    }
  }
  /** IF / IFERROR evaluate lazily: only the branch taken */
  private lazy(fn: 'IF' | 'IFERROR'): Val {
    const start = this.i;
    const skip = () => {
      let depth = 0,
        inStr = false;
      for (; this.i < this.s.length; this.i++) {
        const ch = this.s[this.i];
        if (ch === '"') inStr = !inStr;
        if (inStr) continue;
        if (ch === '(') depth++;
        else if (ch === ')') {
          if (depth === 0) return;
          depth--;
        } else if (ch === ',' && depth === 0) return;
      }
    };
    void start;
    const spans: [number, number][] = [];
    for (;;) {
      const a = this.i;
      skip();
      spans.push([a, this.i]);
      if (this.s[this.i] === ',') {
        this.i++;
        continue;
      }
      if (this.s[this.i] === ')') {
        this.i++;
        break;
      }
      throw new Unsupported('lazy');
    }
    const run = (k: number): Val => {
      if (!spans[k]) return false;
      const txt = this.s.slice(spans[k][0], spans[k][1]);
      if (txt.trim() === '') return null;
      return this.scalar(new Parser(txt, this.sheet, this.ev).parse());
    };
    if (fn === 'IF') return truthy(run(0) as V) ? run(1) : spans.length > 2 ? run(2) : false;
    try {
      return run(0);
    } catch (e) {
      if (e instanceof Unsupported && !/^(err|na)/.test(e.message)) {
        // a lookup that finds nothing raises 'na'; any other unsupported piece stays unsupported
        throw e;
      }
      return run(1);
    }
  }
  private call(fn: string): Val {
    if (fn === 'IF' || fn === 'IFERROR') return this.lazy(fn);
    let a = this.args();
    const sc = (k: number) => this.scalar(a[k]);
    const numsOf = (xs: Val[]) => {
      const out: number[] = [];
      for (const x of xs) {
        if (isRng(x)) {
          for (let c = x.c1; c <= x.c2; c++)
            for (const r of this.ev.rangeRows(x, c)) {
              const v = this.ev.cell(x.sheet, colName(c) + r);
              if (typeof v === 'number') out.push(v);
            }
        } else out.push(num(x));
      }
      return out;
    };
    switch (fn) {
      case 'N':
        return typeof sc(0) === 'number' ? (sc(0) as number) : 0;
      case 'ABS':
        return Math.abs(num(sc(0)));
      case 'ROUND': {
        const k = Math.pow(10, num(sc(1)));
        return Math.round(num(sc(0)) * k) / k;
      }
      case 'MAX':
        return Math.max(0, ...numsOf(a));
      case 'MIN': {
        const x = numsOf(a);
        return x.length ? Math.min(...x) : 0;
      }
      case 'SUM':
        return numsOf(a).reduce((p, q) => p + q, 0);
      case 'AND':
        return a.every(x => truthy(this.scalar(x)));
      case 'OR':
        return a.some(x => truthy(this.scalar(x)));
      case 'LEFT':
        return String(sc(0) ?? '').slice(0, num(sc(1)));
      case 'RIGHT': {
        const t = String(sc(0) ?? ''),
          k = num(sc(1));
        return k <= 0 ? '' : t.slice(-k);
      }
      case 'VALUE': {
        const x = sc(0);
        if (typeof x === 'number') return x;
        const n = Number(String(x ?? '').trim());
        if (!Number.isFinite(n) || String(x ?? '').trim() === '') throw new Unsupported('value');
        return n;
      }
      case 'DATE': {
        const y = num(sc(0)),
          m = num(sc(1)),
          d = num(sc(2));
        return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
      }
      case 'LEN':
        return String(sc(0) ?? '').length;
      case 'SUMIF':
      case 'SUMIFS':
      case 'COUNTIF': {
        if (fn === 'SUMIF') a = a.length > 2 ? [a[2], a[0], a[1]] : [a[0], a[0], a[1]];
        const sums = fn !== 'COUNTIF' ? (a[0] as Rng) : null;
        const pairs: [Rng, V][] = [];
        for (let k = fn !== 'COUNTIF' ? 1 : 0; k + 1 < a.length; k += 2) pairs.push([a[k] as Rng, this.scalar(a[k + 1])]);
        if ((sums && !isRng(sums)) || pairs.some(([r]) => !isRng(r))) throw new Unsupported('range');
        const [r0, c0] = [pairs[0][0], pairs[0][1]];
        for (const [, crit] of pairs) {
          if (typeof crit === 'string' && /^(<|>|=|<>)/.test(crit) && !/^=/.test(crit)) throw new Unsupported('criterion');
          if (typeof crit === 'string' && /[*?]/.test(crit) && crit !== '?*') throw new Unsupported('wildcard');
        }
        void c0;
        let total = 0;
        // rows that have a value in the first criteria column (a blank cell never equals a non-blank criterion)
        for (const r of this.ev.rangeRows(r0, r0.c1)) {
          let ok = true;
          for (const [rg, crit] of pairs) {
            const v = this.ev.cell(rg.sheet, colName(rg.c1) + (rg.r1 + (r - r0.r1)));
            const want = typeof crit === 'string' && crit.startsWith('=') ? crit.slice(1) : crit;
            const eq =
              want === '?*'
                ? typeof v === 'string' && v !== ''
                : typeof want === 'string' || typeof v === 'string'
                  ? String(v ?? '').toLowerCase() === String(want ?? '').toLowerCase()
                  : num(v) === num(want);
            if (!eq) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          if (sums) {
            const sv = this.ev.cell(sums.sheet, colName(sums.c1) + (sums.r1 + (r - r0.r1)));
            total += typeof sv === 'number' ? sv : 0;
          } else total++;
        }
        return total;
      }
      case 'MATCH': {
        const look = sc(0),
          rg = a[1];
        if (!isRng(rg) || (a[2] !== undefined && num(sc(2)) !== 0)) throw new Unsupported('match');
        for (const r of this.ev.rangeRows(rg, rg.c1)) {
          const v = this.ev.cell(rg.sheet, colName(rg.c1) + r);
          if (String(v ?? '').toLowerCase() === String(look ?? '').toLowerCase() && String(look ?? '') !== '')
            return r - rg.r1 + 1;
        }
        throw new Unsupported('na');
      }
      case 'INDEX': {
        const rg = a[0];
        if (!isRng(rg) || rg.c1 !== rg.c2) throw new Unsupported('index');
        return this.ev.cell(rg.sheet, colName(rg.c1) + (rg.r1 + num(sc(1)) - 1));
      }
      default:
        throw new Unsupported('function ' + fn);
    }
  }
}
