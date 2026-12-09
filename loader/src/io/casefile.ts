// The case file: `<GSTIN>_<FY>_Case.xlsx`. A cover sheet for people and a hidden `_JJCase` sheet holding the Case JSON.
// "Export case with files" also embeds the source files in a hidden `_JJFiles` sheet (zip, base64) so the file opens alone.
import JSZip from 'jszip';
import { CASE_SHEET, CASE_FILES_SHEET } from '../case/constants';
import { caseFromJson, caseToJson } from '../case/format';
import { addHiddenSheets, b64, joined, unb64 } from '../case/state';
import type { Case } from '../case/types';
import { Reader } from './xlsx';
import { simpleXlsx } from './xlsxbook';

export const caseFileName = (c: Case) => `${c.client.gstin || 'NO-GSTIN'}_${c.client.fy}_Case.xlsx`;

const coverRows = (c: Case): (string | number)[][] => [
  ['Item', 'Value'],
  ['Client', c.client.name],
  ['GSTIN', c.client.gstin],
  ['Financial year', c.client.fy],
  ['Returns filed', c.client.frequency],
  ['Files in the case', c.files.filter(f => f.status === 'confirmed').length],
  ['Decisions made', c.decisions.filter(d => !d.undoes).length],
  ['Last saved by app version', c.app],
  ['', ''],
  [
    'This is a case file of the James & James GST Reco Loader. Open it in the Loader to carry on; the details are in a hidden sheet. Do not edit it in Excel.',
    '',
  ],
];

/** the case file's bytes; `files` (content hash → bytes) are embedded when given */
export async function writeCaseFile(c: Case, files?: Map<string, Uint8Array>): Promise<Uint8Array> {
  const base = await simpleXlsx('Case', coverRows(c), ['Case file', `${c.client.name || c.client.gstin} · ${c.client.fy}`]);
  const sheets: [string, string, string][] = [
    [
      CASE_SHEET,
      'Saved by the James & James GST Reco Loader: the case (settings, decisions, notes, history). Do not edit.',
      caseToJson(c),
    ],
  ];
  if (files && files.size) {
    const z = new JSZip();
    for (const [h, bytes] of files) z.file(h, bytes);
    sheets.push([
      CASE_FILES_SHEET,
      'Saved by the James & James GST Reco Loader: the source files of this case (zip, base64). Do not edit.',
      b64(await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })),
    ]);
  }
  return addHiddenSheets(base, sheets);
}
/** the case in a file, with the embedded source files (content hash → bytes), or null if it is not a case file */
export async function readCaseFile(bytes: Uint8Array): Promise<{ case: Case; files: Map<string, Uint8Array> } | null> {
  const rd = await Reader.open(bytes);
  if (!rd.has(CASE_SHEET)) return null;
  const c = caseFromJson(await joined(rd, CASE_SHEET)); // a newer file throws NewerCaseError, which the caller shows
  const files = new Map<string, Uint8Array>();
  if (rd.has(CASE_FILES_SHEET)) {
    const data = await joined(rd, CASE_FILES_SHEET);
    if (data) {
      const z = await JSZip.loadAsync(unb64(data));
      for (const name of Object.keys(z.files)) if (!z.files[name].dir) files.set(name, await z.files[name].async('uint8array'));
    }
  }
  return { case: c, files };
}
