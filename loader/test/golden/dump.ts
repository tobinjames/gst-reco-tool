// Golden snapshots, part 1: turn a finished workbook into readable lines, and freeze the clock.
//
// A workbook is written as one line per non-empty cell, "B7 | <value>" or "B7 | =<formula>", sheet by sheet in sheet
// order, so a difference shows as "sheets.Summary: no longer B7 | 1200" / "now B7 | 1250". Numbers keep full precision.
// The two hidden sheets the Loader adds (the saved settings and the zipped source files) are decoded: the settings are
// shown as JSON, the zip as its list of file names and sizes (the zip bytes themselves are not compared).
import { FILES_SHEET, STATE_SHEET } from '../../src/state';
import { Cell, Reader, rc } from '../../src/xlsx';

/** The tool writes "built at" times into workbooks. Every snapshot runs with this clock so they are reproducible. */
const FIXED_NOW = Date.UTC(2026, 11, 9, 10, 0, 0);
const RealDate = Date;
class FrozenDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(FIXED_NOW);
    else super(...(args as [number]));
  }
  static override now() {
    return FIXED_NOW;
  }
}
export function freezeClock() {
  globalThis.Date = FrozenDate as unknown as DateConstructor;
}
/** the "saved at" text the page puts in the workbook state; fixed for the same reason */
export const SAVED_AT = '09-12-2026 10:00';

export interface BookDump {
  /** sheet name → one line per non-empty cell */
  sheets: Record<string, string[]>;
  /** the hidden settings sheet, decoded (absent if the workbook has none) */
  state?: unknown;
}

function show(c: Cell): string {
  const v = c.v;
  const val =
    v === null || v === undefined
      ? ''
      : typeof v === 'object' && 'error' in v
        ? '#' + String((v as { error: unknown }).error)
        : typeof v === 'string'
          ? JSON.stringify(v)
          : String(v);
  return c.f ? `=${c.ftext ?? ''}${val ? ' → ' + val : ''}` : val;
}

export async function dumpBook(bytes: Uint8Array): Promise<BookDump> {
  const rd = await Reader.open(bytes);
  const out: BookDump = { sheets: {} };
  for (const name of rd.sheetNames()) {
    const cells = await rd.sheet(name);
    if (name === FILES_SHEET) continue;
    if (name === STATE_SHEET) {
      const parts = [...cells.entries()]
        .map(([ref, c]) => ({ row: rc(ref)[0], text: String(c.v ?? '') }))
        .filter(x => x.row > 1)
        .sort((a, b) => a.row - b.row)
        .map(x => x.text);
      out.state = JSON.parse(parts.join(''));
      continue;
    }
    out.sheets[name] = [...cells.entries()]
      .filter(([, c]) => c.f || (c.v !== null && c.v !== undefined && c.v !== ''))
      .sort(([a], [b]) => {
        const [ra, ca] = rc(a),
          [rb, cb] = rc(b);
        return ra - rb || ca - cb;
      })
      .map(([ref, c]) => `${ref} | ${show(c)}`);
  }
  return out;
}

/** values that came out of the engines, rounded to 6 decimals only to hide floating-point noise (not to 2: a cent matters) */
export function plain(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 1e6) / 1e6;
  if (Array.isArray(v)) return v.map(plain);
  if (v instanceof Map) return plain(Object.fromEntries(v));
  if (v instanceof Set) return plain([...v]);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => typeof x !== 'function' && !(x instanceof Uint8Array))
        .map(([k, x]) => [k, plain(x)]),
    );
  }
  return v;
}
