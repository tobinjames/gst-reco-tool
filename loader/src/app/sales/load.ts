// Gather what the Sales section reads from the files of a case: the GSTR-1 files and the sales register.
import type { Case } from '../../case/types';
import type { PdfParsed } from '../../engine/parse/gstr1a';
import { classify } from '../../engine/annual/build/classify';
import { row } from '../../engine/annual/build/shared';
import { processGstr1, type G1File } from '../../engine/parse/gstr1';
import type { ThreeB } from '../../engine/parse/gstr3b';
import { salesRows } from '../../engine/parse/regrows';
import type { ReconRow } from '../../engine/purchases/recon';
import { fyShift, type Warn } from '../../lib/util';
import type { BookFile } from '../../engine/ledgers/types';
import type { InFile } from '../../types/files';
import type { Loaded } from '../purchases/load';
import { SALES_SLOT, type SalesParsed } from './section';

export async function loadSales(
  c: Case,
  bytes: Map<string, Uint8Array>,
  cache: Map<string, InFile>,
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
): Promise<Loaded<SalesParsed>> {
  const problems: string[] = [];
  const g1: G1File[] = [];
  const threeB: ThreeB[] = [];
  let customerList: { name: string; gstin: string }[] | undefined;
  const glBooks: BookFile[] = [];
  let bookRows: ReconRow[] = [];
  const missing = (name: string) =>
    problems.push(`${name}: the file is not loaded in this session. Add it again on the Files screen.`);
  for (const f of c.files.filter(x => x.status === 'confirmed')) {
    if (f.source === 'portal' && f.kind === 'GSTR-1') {
      let y = cache.get(f.hash);
      if (!y) {
        const b = bytes.get(f.hash);
        if (!b) {
          missing(f.name);
          continue;
        }
        y = (await classify(f.name, b, parsePdf))[0];
        if (y) cache.set(f.hash, y);
      }
      if (y) g1.push({ name: f.name, json: y.json as G1File['json'] });
    } else if (f.source === 'portal' && f.kind === 'GSTR-3B') {
      let y = cache.get(f.hash);
      if (!y) {
        const b = bytes.get(f.hash);
        if (!b) {
          missing(f.name);
          continue;
        }
        y = (await classify(f.name, b, parsePdf))[0];
        if (y) cache.set(f.hash, y);
      }
      if (y?.threeB) threeB.push(y.threeB);
    } else if (f.source === 'customer-list') {
      const b = bytes.get(f.hash);
      if (!b) {
        missing(f.name);
        continue;
      }
      const y = (await classify(f.name, b, parsePdf))[0];
      if (y?.customers) customerList = (customerList ?? []).concat(y.customers);
    } else if (f.source === 'gl-dump' && f.kind === 'Books ledger') {
      let y = cache.get(f.hash);
      if (!y) {
        const b = bytes.get(f.hash);
        if (!b) {
          missing(f.name);
          continue;
        }
        y = (await classify(f.name, b, parsePdf))[0];
        if (y) cache.set(f.hash, y);
      }
      if (y?.books) glBooks.push(y.books);
    } else if (f.source === SALES_SLOT) {
      const b = bytes.get(f.hash);
      if (!b) {
        missing(f.name);
        continue;
      }
      const r = await salesRows(f.name, b, c.client.fy);
      if (r.problem) problems.push(`${f.name}: ${r.problem}`);
      else bookRows = bookRows.concat(r.rows);
    }
  }
  if (!g1.length || !(bookRows.length || glBooks.length)) return { parsed: null, problems, warnings: [] };
  const warns: Warn[] = [];
  const fy = c.client.fy;
  const g1Rows = processGstr1(g1, fy, fyShift(fy, 1), warns).rows;
  const rows1 = g1Rows.map(row);
  return {
    parsed: { bookRows, rows1, g1: g1Rows, threeB, customerList, glBooks: glBooks.length ? glBooks : undefined },
    problems,
    warnings: warns.map(w => (typeof w === 'string' ? w : String((w as { msg?: string }).msg ?? JSON.stringify(w)))),
  };
}
