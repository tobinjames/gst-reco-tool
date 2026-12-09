// Gather what the Purchases section reads from the files of a case: the GSTR-2B files and the purchase register.
// File contents are not in the case, only references; the caller supplies the bytes by content hash.
import type { Case } from '../../case/types';
import { classify } from '../../engine/annual/build/classify';
import { row } from '../../engine/annual/build/shared';
import { process2b } from '../../engine/parse/gstr2b';
import { purchaseRows } from '../../engine/parse/regrows';
import type { ReconRow } from '../../engine/purchases/recon';
import { fyShift, type Warn } from '../../lib/util';
import type { Gstn2bFile } from '../../types/gstn2b';
import type { InFile } from '../../types/files';
import type { ThreeB } from '../../engine/parse/gstr3b';
import { BOOKS_SLOT, type PurchasesParsed } from './section';

export interface Loaded<P = PurchasesParsed> {
  parsed: P | null;
  /** files that could not be read, in words */
  problems: string[];
  warnings: string[];
}
export async function loadPurchases(
  c: Case,
  bytes: Map<string, Uint8Array>,
  cache: Map<string, InFile>,
  parsePdf: (b: Uint8Array, name: string) => Promise<ThreeB>,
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
  for (const f of c.files.filter(x => x.status === 'confirmed')) {
    if (f.source === 'portal' && f.kind === 'GSTR-2B') {
      const y = await inFile(f.name, f.hash);
      if (y) twoB.push({ name: f.name, json: y.json as Gstn2bFile });
    } else if (f.source === BOOKS_SLOT) {
      const b = bytes.get(f.hash);
      if (!b) {
        problems.push(`${f.name}: the file is not loaded in this session. Add it again on the Files screen.`);
        continue;
      }
      const r = await purchaseRows(f.name, b, c.client.fy);
      if (r.problem) problems.push(`${f.name}: ${r.problem}`);
      else bookRows = bookRows.concat(r.rows);
    }
  }
  if (!twoB.length || !bookRows.length) return { parsed: null, problems, warnings: [] };
  const warns: Warn[] = [];
  const fy = c.client.fy;
  const rows2b = process2b(twoB, fy, fyShift(fy, -1), fyShift(fy, 1), warns).rows.map(row);
  return {
    parsed: { bookRows, rows2b },
    problems,
    warnings: warns.map(w => (typeof w === 'string' ? w : String((w as { msg?: string }).msg ?? JSON.stringify(w)))),
  };
}
