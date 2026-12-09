// Read a GSTR-3B PDF with pdf.js, run in the page itself (no separate worker file) so the tool works when opened straight from disk.
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import * as pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { linesFromItems, parse3b } from '../engine/parse/gstr3b';

(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfWorker;

export async function parsePdf(b: Uint8Array, name: string) {
  const doc = await pdfjs.getDocument({ data: b.slice() }).promise;
  const pages: Parameters<typeof linesFromItems>[0] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await (await doc.getPage(i)).getTextContent());
  return parse3b(linesFromItems(pages), name);
}
