import { STEPS, noteKey } from '../app/wizard';
// Workpaper memory: every workbook the tool writes carries two hidden sheets, so that dropping the saved workpaper back in
// (alone) brings everything back:
//   _JJState  your settings and choices (matching settings, register column mappings, supplier / customer names, revenue
//             ledger classes and reasons, flow account types, moved lines and balances), as JSON split over cells A2, A3...
//   _JJFiles  the source files the workpaper was built from (returns, portal ledgers, registers, GL dumps), as a zip in base64
//             split over cells A2, A3...
// Returns and portal ledgers never change once filed, so they stay; registers, GL dumps and customer lists can be replaced
// by dropping a newer one with the workpaper (see main.ts).
import JSZip from 'jszip';
import { Reader, rc } from '../io/xlsx';
import { store, xmlEsc } from '../lib/util';
import type { TabId } from '../app/settings';
import { LOADER_VERSION } from '../lib/version';

export const STATE_SHEET = '_JJState';
export const FILES_SHEET = '_JJFiles';
const CHUNK = 32000; // Excel keeps up to 32,767 characters in a cell

export interface SavedFile {
  /** path inside the _JJFiles zip */
  p: string;
  name: string;
  kind: string;
  size: number;
}
/** Format of the hidden state: raise it only when the layout of SavedState changes, and add the step to MIGRATIONS so that
 * workpapers made by every earlier version still open (see docs/HANDOVER.md, "Old workpapers keep working"). */
export const STATE_FORMAT = 1;
/** MIGRATIONS[n] turns a state of format n into format n + 1 (none yet: format 1 is the first) */
export const MIGRATIONS: Record<number, (s: any) => any> = {};
/** a workpaper made by a newer version of the tool than this one */
export class NewerWorkpaperError extends Error {
  constructor(public app?: string) {
    super(
      `This workpaper was made by a newer version of the tool${app ? ` (v${app})` : ''}. Open the latest version of the tool to use it.`,
    );
  }
}
/** bring a saved state of any earlier format up to STATE_FORMAT; a newer one is refused with a plain message */
export function migrateState(s: any, migrations = MIGRATIONS, current = STATE_FORMAT): any {
  let v = Number(s?.v) || 1;
  if (v > current) throw new NewerWorkpaperError(s?.app);
  while (v < current) {
    const m = migrations[v];
    if (!m) throw new Error(`No migration from workpaper format ${v} to ${v + 1}`);
    s = { ...m(s), v: v + 1 };
    v++;
  }
  return s;
}

export interface SavedState {
  /** state format (STATE_FORMAT when written) */
  v: number;
  /** the version of the tool that wrote it */
  app?: string;
  tab: TabId;
  gstin: string;
  fy: string;
  legal?: string;
  savedAt: string;
  /** browser settings (store keys) at the time of the build */
  keys: Record<string, any>;
  files: SavedFile[];
}

// ------------------------------------------------------------------ what is saved
/** store keys of a tab for a client + year (besides the ones main.ts adds: register mappings, supplier names) */
export function tabKeys(tab: TabId, gstin: string, fy: string): string[] {
  const g = gstin || '-';
  const k = [`jjset:${tab}`, `jjign:${tab}`, ...STEPS[tab].map(s => noteKey(tab, s.id, gstin, fy))];
  if (tab === 'flow') k.push(`jjflow:acc:${g}`, `jjflow:${g}:${fy}`);
  if (tab === 'itc' || tab === 'annual') k.push(`jjurd:${g.toUpperCase()}`); // unregistered-supplier tags (Input Reco, applied in the Annual tab too)
  if (tab === 'itc') k.push(`jjflow:acc:${g}`, `jjgl:${g}`, `jjrev:cls:${g}`); // the GST accounts chosen for purchases built from a GL dump (shared with the flow tab)
  if (tab === 'revenue') k.push(`jjflow:acc:${g}`, `jjgl:${g}`, `jjrev:${g}:${fy}`, `jjrev:cls:${g}`, `jjrev:cust:${g}`);
  return k;
}
/** keys whose value is a map of choices (name → choice): restoring adds to what the browser has, the workpaper winning */
const isMerged = (k: string) =>
  k === 'jjalias' ||
  k === 'jjftype' ||
  k.startsWith('jjurd:') ||
  k.startsWith('jjflow:acc:') ||
  k.startsWith('jjrev:cls:') ||
  k.startsWith('jjrev:cust:');

export interface PackFile {
  name: string;
  kind: string;
  bytes: Uint8Array;
}
/** main.ts supplies the shared parts: register mappings, supplier names, the files in use */
let provider: (tab: TabId) => { keys: Record<string, any>; files: PackFile[]; legal?: string } = () => ({ keys: {}, files: [] });
export function setStateProvider(fn: typeof provider) {
  provider = fn;
}

export function packState(tab: TabId, gstin: string, fy: string, savedAt: string): { state: SavedState; files: PackFile[] } {
  const extra = provider(tab);
  const keys: Record<string, any> = {};
  for (const k of tabKeys(tab, gstin, fy)) {
    const v = store.get(k);
    if (v !== null && v !== undefined) keys[k] = v;
  }
  Object.assign(keys, extra.keys);
  const files = extra.files;
  return {
    state: {
      v: STATE_FORMAT,
      app: LOADER_VERSION,
      tab,
      gstin,
      fy,
      legal: extra.legal,
      savedAt,
      keys,
      files: files.map((f, i) => ({
        p: `${String(i + 1).padStart(3, '0')}_${f.name.replace(/[\\/:*?"<>|]/g, '_')}`,
        name: f.name,
        kind: f.kind,
        size: f.bytes.length,
      })),
    },
    files,
  };
}

// ------------------------------------------------------------------ writing the hidden sheets
export const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s: string) => {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};
const chunks = (s: string) => {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += CHUNK) out.push(s.slice(i, i + CHUNK));
  return out.length ? out : [''];
};
function sheetXml(note: string, parts: string[]) {
  const cell = (r: number, t: string) =>
    `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(t)}</t></is></c></row>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${cell(1, note)}${parts.map((p, i) => cell(i + 2, p)).join('')}</sheetData></worksheet>`;
}

const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** add (or replace) the two hidden sheets in a finished .xlsx */
/** add hidden sheets holding text (chunked into cells) to a workbook: [sheet name, note for people, data] */
export async function addHiddenSheets(bytes: Uint8Array, sheets: [string, string, string][]): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(bytes);
  let wb = await z.file('xl/workbook.xml')!.async('string');
  let rels = await z.file('xl/_rels/workbook.xml.rels')!.async('string');
  let ct = await z.file('[Content_Types].xml')!.async('string');
  const relTarget = (rid: string) =>
    [...rels.matchAll(/<Relationship\b[^>]*>/g)]
      .map(m => m[0])
      .find(r => r.includes(`Id="${rid}"`))
      ?.match(/Target="([^"]+)"/)?.[1];
  for (const [name, note, data] of sheets) {
    const xml = sheetXml(note, chunks(data));
    const tag = [...wb.matchAll(/<sheet\b[^>]*\/>/g)].map(m => m[0]).find(t => t.includes(`name="${name}"`));
    if (tag) {
      const tgt = relTarget(tag.match(/r:id="([^"]+)"/)![1])!;
      z.file(tgt.startsWith('/') ? tgt.slice(1) : 'xl/' + tgt, xml);
      continue;
    }
    const ids = [...wb.matchAll(/sheetId="(\d+)"/g)].map(m => +m[1]);
    const sid = Math.max(0, ...ids) + 1;
    let n = 1;
    while (rels.includes(`Id="rIdJJ${n}"`)) n++;
    const rid = `rIdJJ${n}`;
    let fn = 1;
    while (z.file(`xl/worksheets/jj${fn}.xml`)) fn++;
    const path = `worksheets/jj${fn}.xml`;
    z.file('xl/' + path, xml);
    // openpyxl templates declare xmlns:r on each <sheet>, not on <workbook>: declare it on the new one too, or Excel
    // reports the file as damaged (the r: prefix would be undefined)
    wb = wb.replace(
      '</sheets>',
      `<sheet xmlns:r="${R_NS}" name="${name}" sheetId="${sid}" state="hidden" r:id="${rid}"/></sheets>`,
    );
    rels = rels.replace(
      '</Relationships>',
      `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${path}"/></Relationships>`,
    );
    ct = ct.replace(
      '</Types>',
      `<Override PartName="/xl/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    );
  }
  z.file('xl/workbook.xml', wb);
  z.file('xl/_rels/workbook.xml.rels', rels);
  z.file('[Content_Types].xml', ct);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
export async function addStateSheets(bytes: Uint8Array, pack: { state: SavedState; files: PackFile[] }): Promise<Uint8Array> {
  const inner = new JSZip();
  pack.state.files.forEach((f, i) => inner.file(f.p, pack.files[i].bytes));
  const filesB64 = pack.files.length ? b64(await inner.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })) : '';
  return addHiddenSheets(bytes, [
    [
      STATE_SHEET,
      'Saved by the James & James GST Reco Loader: your settings and choices, read back when this workbook is dropped into the Loader. Do not edit.',
      JSON.stringify(pack.state),
    ],
    [
      FILES_SHEET,
      'Saved by the James & James GST Reco Loader: the source files of this workpaper (zip, base64), so it can be dropped back alone. Do not edit.',
      filesB64,
    ],
  ]);
}

// ------------------------------------------------------------------ reading them back
export async function joined(rd: Reader, sheet: string) {
  const parts: [number, string][] = [];
  for (const [ref, c] of await rd.sheet(sheet)) {
    const [r, col] = rc(ref);
    if (col === 1 && r >= 2 && c.v !== null && c.v !== undefined) parts.push([r, String(c.v)]);
  }
  return parts
    .sort((a, b) => a[0] - b[0])
    .map(p => p[1])
    .join('');
}
export async function readState(rd: Reader): Promise<SavedState | null> {
  if (!rd.has(STATE_SHEET)) return null;
  try {
    const s = JSON.parse(await joined(rd, STATE_SHEET));
    if (!s || !s.keys || !(Number(s.v) >= 1)) return null;
    return migrateState(s);
  } catch (e) {
    if (e instanceof NewerWorkpaperError) throw e;
    return null;
  }
}
/** the source files saved in the workpaper */
export async function readSavedFiles(rd: Reader, st: SavedState): Promise<PackFile[]> {
  if (!rd.has(FILES_SHEET) || !st.files?.length) return [];
  const data = await joined(rd, FILES_SHEET);
  if (!data) return [];
  const z = await JSZip.loadAsync(unb64(data));
  const out: PackFile[] = [];
  for (const f of st.files) {
    const e = z.file(f.p);
    if (e) out.push({ name: f.name, kind: f.kind, bytes: await e.async('uint8array') });
  }
  return out;
}

// ------------------------------------------------------------------ applying (with undo)
export interface Restored {
  /** the workpaper's file name */
  from: string;
  state: SavedState;
  /** what the browser had before, to put back (null = nothing) */
  undo: Record<string, any>;
  lines: string[];
  /** source files added from the workpaper */
  nFiles?: number;
}
const n = (o: any) => (o && typeof o === 'object' ? Object.keys(o).length : 0);
/** what a set of saved keys holds, in words */
export function describeKeys(keys: Record<string, any>): string[] {
  const out: string[] = [];
  const maps = Object.keys(keys).filter(k => k.startsWith('jjmap:')).length;
  for (const [k, v] of Object.entries(keys)) {
    if (k.startsWith('jjset:')) out.push('Matching settings');
    else if (k.startsWith('jjign:')) {
      if (n(v)) out.push(`${n(v)} file(s) ignored in this tab`);
    } else if (k === 'jjalias') {
      const ok = Object.values(v || {}).filter(Boolean).length;
      if (n(v)) out.push(`${ok} supplier name(s) matched to a GSTIN${n(v) > ok ? `, ${n(v) - ok} marked "none of these"` : ''}`);
    } else if (k.startsWith('jjurd:')) {
      if (n(v)) out.push(`${n(v)} unregistered-supplier tag(s)`);
    } else if (k.startsWith('jjgl:')) {
      const c = n(v?.roles) + n(v?.types) + n(v?.vouchers);
      if (c || v?.from || v?.to)
        out.push(
          `GL dump choices: ${n(v?.roles)} ledger role(s), ${n(v?.types)} voucher type(s), ${n(v?.vouchers)} voucher decision(s)${v?.from || v?.to ? ', a period' : ''}`,
        );
    } else if (k.startsWith('jjflow:acc:')) {
      if (n(v)) out.push(`${n(v)} books account type(s) / head(s)`);
    } else if (k.startsWith('jjflow:')) {
      const bal = n(v?.bal?.books) + n(v?.bal?.portal);
      const bits = [
        n(v?.ov) ? `${n(v.ov)} line(s) moved or changed` : '',
        bal ? `${bal} balance(s) entered` : '',
        v?.from && v?.to ? `months ${v.from} to ${v.to}` : '',
        v?.audit?.length ? `${v.audit.length} Audit entr(ies)` : '',
      ].filter(Boolean);
      if (bits.length) out.push('Ledger flow: ' + bits.join(', '));
    } else if (k.startsWith('jjrev:cls:')) {
      if (n(v)) out.push(`${n(v)} revenue ledger class(es)`);
    } else if (k.startsWith('jjrev:cust:')) {
      if (n(v)) out.push(`${n(v)} customer name match(es)`);
    } else if (k.startsWith('jjrev:')) {
      const bits = [
        n(v?.user?.reasons) ? `${n(v.user.reasons)} reason(s) / remark(s)` : '',
        n(v?.user?.b2c) ? `${n(v.user.b2c)} B2CS month(s)` : '',
        n(v?.user?.cat) ? `${n(v.user.cat)} invoice categor(ies) set by hand` : '',
        v?.audit?.length ? `${v.audit.length} Audit entr(ies)` : '',
      ].filter(Boolean);
      if (bits.length) out.push('Revenue reco: ' + bits.join(', '));
    }
  }
  if (maps) out.push(`Column mapping of ${maps} register(s)`);
  return out;
}
export function applyState(from: string, st: SavedState): Restored {
  const undo: Record<string, any> = {};
  for (const [k, v] of Object.entries(st.keys)) {
    const cur = store.get(k);
    undo[k] = cur;
    if (isMerged(k) && cur && typeof cur === 'object' && v && typeof v === 'object') store.set(k, { ...cur, ...v });
    else if (k.startsWith('jjrev:') && !k.startsWith('jjrev:cls:') && !k.startsWith('jjrev:cust:') && cur?.imported)
      // keep the list of workbooks already read back in this browser
      store.set(k, { ...v, imported: [...new Set([...(v?.imported || []), ...cur.imported])] });
    else store.set(k, v);
  }
  return { from, state: st, undo, lines: describeKeys(st.keys) };
}
export function undoState(r: Restored) {
  for (const [k, v] of Object.entries(r.undo)) {
    if (v === null || v === undefined) store.del(k);
    else store.set(k, v);
  }
}
