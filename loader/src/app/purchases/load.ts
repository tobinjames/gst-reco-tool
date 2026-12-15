// Gather what the Purchases section reads from the files of a case: the GSTR-2B files and the purchase register.
// File contents are not in the case, only references; the caller supplies the bytes by content hash.
import type { Case } from '../../case/types';
import type { PdfParsed } from '../../engine/parse/gstr1a';
import { classify } from '../../engine/annual/build/classify';
import { row } from '../../engine/annual/build/shared';
import { process2b } from '../../engine/parse/gstr2b';
import { purchaseRows, registerPreview, registerSig, type RegPreview } from '../../engine/parse/regrows';
import { readTable } from '../../engine/parse/register';
import type { ReconRow } from '../../engine/purchases/recon';
import { fyShift, type Warn } from '../../lib/util';
import type { Gstn2bFile } from '../../types/gstn2b';
import type { InFile } from '../../types/files';
import { BOOKS_SLOT, type PurchasesParsed } from './section';
import { CHART_SLOT, GL_SLOT, sourceOf } from './ledger';
import { chartLedgers, chartPreview } from '../../engine/parse/chart';
import type { LedgerInfo } from '../../engine/books/glpurchases';
import type { BookFile } from '../../engine/ledgers/types';

export interface Loaded<P = PurchasesParsed> {
  parsed: P | null;
  /** files that could not be read, in words */
  problems: string[];
  warnings: string[];
  /** what the mapping screen shows about each register file, even when the section could not run */
  registers?: RegPreview[];
  /** what was read from the GSTR-2B files */
  twoB?: { files: number; rows: number; months: number };
}
export async function loadPurchases(
  c: Case,
  bytes: Map<string, Uint8Array>,
  cache: Map<string, InFile>,
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
): Promise<Loaded> {
  const problems: string[] = [];
  const inFile = async (name: string, hash: string): Promise<InFile | null> => {
    const hit = cache.get(hash);
    if (hit) return hit;
    const b = bytes.get(hash);
    if (!b) {
      problems.push(`${name}: the file is not loaded in this session. Add it again on the Files screen.`);
      return null;
    }
    const got = (await classify(name, b, parsePdf))[0];
    if (got) cache.set(hash, got);
    return got ?? null;
  };
  const twoB: { name: string; json: Gstn2bFile }[] = [];
  let bookRows: ReconRow[] = [];
  const previews: RegPreview[] = [];
  const glBooks: BookFile[] = [];
  let master: LedgerInfo[] = [];
  const chart: LedgerInfo[] = [];
  for (const f of c.files.filter(x => x.status === 'confirmed')) {
    if (f.source === 'portal' && f.kind === 'GSTR-2B') {
      const y = await inFile(f.name, f.hash);
      if (y) twoB.push({ name: f.name, json: y.json as Gstn2bFile });
    } else if (f.source === GL_SLOT && f.kind === 'Books ledger') {
      const y = await inFile(f.name, f.hash);
      if (y?.books) glBooks.push(y.books);
      if (y?.master) master = master.concat(y.master);
    } else if (f.source === CHART_SLOT) {
      const b = bytes.get(f.hash);
      if (!b) {
        problems.push(`${f.name}: the file is not loaded in this session. Add it again on the Files screen.`);
        continue;
      }
      const over = c.setup.mapping?.[(await chartPreview(f.name, b)).sig];
      previews.push(await chartPreview(f.name, b, over));
      const r = await chartLedgers(f.name, b, over);
      if (r.problem) problems.push(`${f.name}: ${r.problem}`);
      else chart.push(...r.ledgers);
    } else if (f.source === BOOKS_SLOT) {
      const b = bytes.get(f.hash);
      if (!b) {
        problems.push(`${f.name}: the file is not loaded in this session. Add it again on the Files screen.`);
        continue;
      }
      const over = c.setup.mapping?.[registerSig('purchases', await readTable(f.name, b))];
      previews.push(await registerPreview(f.name, b, c.client.fy, 'purchases', over));
      const r = await purchaseRows(f.name, b, c.client.fy, over);
      if (r.problem) problems.push(`${f.name}: ${r.problem}`);
      else bookRows = bookRows.concat(r.rows);
    }
  }
  // a register that cannot be read still gets its mapping screen: the person fixes the columns there
  // the chart of accounts says more than the dump's own ledger master, so it comes last (the later entry for a name wins)
  master = master.concat(chart);
  const fromLedger = sourceOf(c) === 'ledger';
  if (!twoB.length || !(fromLedger ? glBooks.length : bookRows.length))
    return { parsed: null, problems, warnings: [], registers: previews };

  const warns: Warn[] = [];
  const fy = c.client.fy;
  const rows2b = process2b(twoB, fy, fyShift(fy, -1), fyShift(fy, 1), warns).rows.map(row);
  return {
    parsed: { bookRows, rows2b, registers: previews, twoBFiles: twoB.length, glBooks, master },
    registers: previews,
    twoB: { files: twoB.length, rows: rows2b.length, months: new Set(rows2b.map(r => String(r[8] ?? ''))).size },
    problems,
    warnings: warns.map(w => (typeof w === 'string' ? w : String((w as { msg?: string }).msg ?? JSON.stringify(w)))),
  };
}
