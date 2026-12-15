// Read a GSTR-3B PDF with pdf.js, run in the page itself (no separate worker file) so the tool works when opened straight from disk.
import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import * as pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { linesFromItems, parse3b } from '../engine/parse/gstr3b';
import { parseOneAItems, type PdfParsed } from '../engine/parse/gstr1a';

(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfWorker;

export async function parsePdf(b: Uint8Array, name: string): Promise<PdfParsed> {
  const doc = await pdfjs.getDocument({ data: b.slice() }).promise;
  const pages: Parameters<typeof linesFromItems>[0] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await (await doc.getPage(i)).getTextContent());
  // a GSTR-1A says "FORM GSTR-1A" at the top of its first page; a GSTR-3B may only mention it in a note
  const top = pages[0]?.items
    .map(it => it.str)
    .join(' ')
    .slice(0, 600);
  if (top && /FORM\s+GSTR-1A/i.test(top) && !/FORM\s+GSTR-3B/i.test(top)) return parseOneAItems(pages, name);
  return parse3b(linesFromItems(pages), name);
}
