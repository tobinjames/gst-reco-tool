// Shared by the real-file cases (cases.ts) and the golden snapshots (golden/run.ts): reading a case folder the way the
// Loader page does, and the JSON / diff helpers both use. One copy, so the two cannot drift apart.
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { isDeepStrictEqual } from 'util';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { InFile, classify } from '../src/engine/annual/build';
import { linesFromItems, parse3b } from '../src/engine/parse/gstr3b';
import {
  PURCHASE_FIELDS,
  RegKind,
  detectHeader,
  fieldsOf,
  guessMappingFull,
  isMapped,
  normalise,
  pickRegister,
  readTable,
} from '../src/engine/parse/register';

export interface CaseDef {
  mode: 'itc' | 'annual';
  fy: string;
  gstin?: string;
  legalName?: string;
  about?: string;
}
export const SKIP = new Set(['case.json', 'expected.json', 'README.md', 'notes.md']);

export async function parsePdf(b: Uint8Array, name: string) {
  const doc = await pdfjs.getDocument({ data: b, useSystemFonts: true }).promise;
  const pages: any[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await (await doc.getPage(i)).getTextContent());
  return parse3b(linesFromItems(pages), name);
}

/** classify every file of a folder, the way dropping them on the Loader page does */
export async function classifyDir(dir: string): Promise<InFile[]> {
  const files: InFile[] = [];
  for (const f of readdirSync(dir)
    .filter(f => !SKIP.has(f) && !f.startsWith('.'))
    .sort())
    files.push(...(await classify(f, new Uint8Array(readFileSync(join(dir, f))), parsePdf)));
  return files;
}

/** read one case folder: classify every file, then read the registers with the automatic choices of the Loader page */
export async function loadCase(dir: string, def: CaseDef) {
  return readRegisters(await classifyDir(dir), def);
}

export async function readRegisters(files: InFile[], def: Pick<CaseDef, 'mode' | 'fy'>) {
  // registers: same automatic choices as the Loader page (sheet, header row, column mapping, defaults)
  const regs: { sales?: any[][]; purchases?: any[][] } = {};
  const registers: any[] = [];
  for (const f of files.filter(f => f.kind === 'Register')) {
    const sheets = await readTable(f.name, f.bytes!);
    let { sheet, header, kind } = pickRegister(f.name, sheets);
    const rows = sheets[sheet].rows;
    if (def.mode === 'itc' && kind !== 'purchases') {
      kind = 'purchases' as RegKind;
      header = detectHeader(rows, PURCHASE_FIELDS);
    }
    const map = guessMappingFull(rows, header, fieldsOf(kind));
    const missing = fieldsOf(kind)
      .filter(x => x.required && !isMapped(map[x.id]))
      .map(x => x.label);
    if (missing.length) {
      registers.push({ file: f.name, kind, problem: 'columns not recognised: ' + missing.join(', ') });
      continue;
    }
    const d = {
      noGstinZeroTax: 'EXEMPT',
      itcType: 'Inputs',
      status: 'Availed',
      claimFy: def.fy,
      purNoGstin: isMapped(map.gstin) ? 'RCM-UNREG' : 'B2B',
    };
    const n = normalise(kind, rows, header, map, d, def.fy);
    (regs[kind] ||= []).push(...n.rows);
    const { grossOffEg, ...stats } = n.stats;
    registers.push({
      file: f.name,
      sheet: sheets[sheet].name,
      headerRow: header + 1,
      kind,
      columns: Object.fromEntries(
        Object.entries(map).map(([k, v]) => [
          k,
          (Array.isArray(v) ? v : [v]).map(j => String(rows[header][j] ?? '')).join(' + '),
        ]),
      ),
      stats,
    });
  }
  return { files, regs, registers };
}

/** JSON with one line per item, and lists of numbers kept on one line */
export const pretty = (v: any) =>
  JSON.stringify(v, null, 1).replace(/\[\s+([-\d.,\s]+?)\s+\]/g, (_, inner) => '[' + inner.replace(/\s+/g, ' ').trim() + ']') +
  '\n';

/** first few differences between two JSON values, as paths */
export function diffs(a: any, b: any, path = '', acc: string[] = []): string[] {
  if (acc.length >= 15 || isDeepStrictEqual(a, b)) return acc;
  if (Array.isArray(a) && Array.isArray(b) && a.every(x => typeof x === 'string') && b.every(x => typeof x === 'string')) {
    const sa = new Set(a),
      sb = new Set(b);
    for (const x of a) if (!sb.has(x) && acc.length < 15) acc.push(`${path}: no longer   ${x}`);
    for (const x of b) if (!sa.has(x) && acc.length < 15) acc.push(`${path}: now          ${x}`);
    if (!acc.length) acc.push(`${path}: same lines, different order`);
    return acc;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffs(a[k], b[k], path ? `${path}.${k}` : k, acc);
    return acc;
  }
  acc.push(`${path}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`);
  return acc;
}
