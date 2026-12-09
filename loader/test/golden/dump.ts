// Golden snapshots, part 1: turn a finished workbook into readable lines, and freeze the clock.
//
// A workbook is written as one line per non-empty cell, "B7 | <value>" or "B7 | =<formula>", sheet by sheet in sheet
// order, so a difference shows as "sheets.Summary: no longer B7 | 1200" / "now B7 | 1250". Numbers keep full precision.
// The two hidden sheets the Loader adds (the saved settings and the zipped source files) are decoded: the settings are
// shown as JSON, the zip as its list of file names and sizes (the zip bytes themselves are not compared).
import { FILES_SHEET, STATE_SHEET } from '../../src/case/state';
import { LOADER_VERSION } from '../../src/lib/version';
import { Cell, Reader, rc } from '../../src/io/xlsx';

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

const VERSION_NOW = '<current LOADER_VERSION>';
const INTEGRITY_SHEET = '_Integrity';
/**
 * _Integrity holds the loader version and a signature over the sheet hashes and that version. Both change at every release,
 * so they are shown as placeholders; the sheet hashes beside them (the data) stay pinned.
 */
function versionFree(lines: string[]): string[] {
  const label = new Map<string, string>(); // row number -> text in column A
  for (const l of lines) {
    const m = l.match(/^A(\d+) \| "(.*)"$/);
    if (m) label.set(m[1], m[2]);
  }
  return lines.map(l => {
    const m = l.match(/^B(\d+) \| /);
    const what = m ? label.get(m[1]) : undefined;
    if (what === 'loader_version' && l.endsWith(JSON.stringify(LOADER_VERSION))) return `B${m![1]} | "${VERSION_NOW}"`;
    if (what === 'signature') return `B${m![1]} | "<signature: depends on LOADER_VERSION>"`;
    return l;
  });
}

export interface BookDump {
  /** sheet name → one line per non-empty cell */
  sheets: Record<string, string[]>;
  /** the hidden settings sheet, decoded (absent if the workbook has none) */
  state?: unknown;
}

function show(c: Cell): string {
  const v: unknown = c.v;
  const val =
    v === null || v === undefined
      ? ''
      : typeof v === 'object' && 'error' in v
        ? '#' + String((v as { error: unknown }).error)
        : typeof v === 'string'
          ? JSON.stringify(v.split(`Loader v${LOADER_VERSION}`).join('Loader v<LOADER_VERSION>'))
          : String(v);
  return c.f ? `=${c.ftext ?? ''}${val ? ' → ' + val : ''}` : val;
}

/**
 * `base`: a dump of the empty template. Cells that are still exactly as in the template are left out, so a workbook
 * snapshot shows what the build wrote, not the template's 60,000 fixed cells again (the template has its own scenario).
 */
export async function dumpBook(bytes: Uint8Array, base?: BookDump): Promise<BookDump> {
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
      const state = JSON.parse(parts.join('')) as Record<string, unknown>;
      // the version that saved the workbook is not a result: a release must not turn every snapshot red
      out.state = state.app === LOADER_VERSION ? { ...state, app: VERSION_NOW } : state;
      continue;
    }
    const fixed = new Set(base?.sheets[name] ?? []);
    const lines = [...cells.entries()]
      .filter(([, c]) => c.f || (c.v !== null && c.v !== undefined && c.v !== ''))
      .sort(([a], [b]) => {
        const [ra, ca] = rc(a),
          [rb, cb] = rc(b);
        return ra - rb || ca - cb;
      })
      .map(([ref, c]) => `${ref} | ${show(c)}`);
    out.sheets[name] = (name === INTEGRITY_SHEET ? versionFree(lines) : lines).filter(l => !fixed.has(l));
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
