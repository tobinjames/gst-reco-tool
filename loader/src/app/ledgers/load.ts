// Gather what the GST ledgers section reads from the files of a case: portal ledgers, the books ledgers, and GSTR-3B files.
import type { Case } from '../../case/types';
import type { PdfParsed } from '../../engine/parse/gstr1a';
import { classify } from '../../engine/annual/build/classify';
import type { InFile } from '../../types/files';
import type { Loaded } from '../purchases/load';
import { BOOKS_SLOT, type LedgersParsed } from './section';

export async function loadLedgers(
  c: Case,
  bytes: Map<string, Uint8Array>,
  cache: Map<string, InFile>,
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
): Promise<Loaded<LedgersParsed>> {
  const problems: string[] = [];
  const out: LedgersParsed = { books: [], portal: [], threeB: [] };
  for (const f of c.files.filter(x => x.status === 'confirmed')) {
    const wanted =
      (f.source === 'portal' && (f.kind === 'Portal ledger' || f.kind === 'GSTR-3B')) ||
      (f.source === BOOKS_SLOT && f.kind === 'Books ledger');
    if (!wanted) continue;
    let y = cache.get(f.hash);
    if (!y) {
      const b = bytes.get(f.hash);
      if (!b) {
        problems.push(`${f.name}: the file is not loaded in this session. Add it again on the Files screen.`);
        continue;
      }
      y = (await classify(f.name, b, parsePdf))[0];
      if (y) cache.set(f.hash, y);
    }
    if (!y) continue;
    if (y.kind === 'Portal ledger' && y.portal) out.portal.push({ file: f.name, ledger: y.portal });
    else if (y.kind === 'Books ledger' && y.books) out.books.push(y.books);
    else if (y.kind === 'GSTR-3B' && y.threeB) out.threeB.push(y.threeB);
  }
  if (!out.portal.length && !out.books.length) return { parsed: null, problems, warnings: [] };
  return { parsed: out, problems, warnings: [] };
}
