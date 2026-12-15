// Gather what the Annual return reads: every GSTN file of the case classified, and the two registers read to rows.
import type { Case } from '../../case/types';
import type { PdfParsed } from '../../engine/parse/gstr1a';
import { classify } from '../../engine/annual/build/classify';
import type { ThreeB } from '../../engine/parse/gstr3b';
import { purchaseRows, salesRows } from '../../engine/parse/regrows';
import type { InFile } from '../../types/files';
import { processGstr1, type G1File } from '../../engine/parse/gstr1';
import { fyShift, type RawRow } from '../../lib/util';
import type { Loaded } from '../purchases/load';
import { BOOKS_SLOT as PURCHASE_SLOT } from '../purchases/section';
import { SALES_SLOT } from '../sales/section';
import { ANNUAL_KINDS, type AnnualParsed } from './section';

export interface Gathered {
  files: InFile[];
  purchases: unknown[][];
  sales: unknown[][];
  problems: string[];
  g1?: RawRow[];
  threeB?: ThreeB[];
  customerList?: { name: string; gstin: string }[];
}
/** the portal files of the case classified and the two registers read to rows (shared by the Annual return and the ITC workbook) */
export async function gather(
  c: Case,
  bytes: Map<string, Uint8Array>,
  cache: Map<string, InFile>,
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
): Promise<Gathered> {
  const problems: string[] = [];
  const files: InFile[] = [];
  let purchases: unknown[][] = [];
  let sales: unknown[][] = [];
  let customerList: { name: string; gstin: string }[] | undefined;
  const missing = (name: string) =>
    problems.push(`${name}: the file is not loaded in this session. Add it again on the Files screen.`);
  for (const f of c.files.filter(x => x.status === 'confirmed')) {
    const b = bytes.get(f.hash);
    if (f.source === 'portal' && ANNUAL_KINDS.includes(f.kind)) {
      let y = cache.get(f.hash);
      if (!y) {
        if (!b) {
          missing(f.name);
          continue;
        }
        y = (await classify(f.name, b, parsePdf))[0];
        if (y) cache.set(f.hash, y);
      }
      if (y) files.push(y);
    } else if (f.source === 'customer-list') {
      const b = bytes.get(f.hash);
      if (!b) {
        missing(f.name);
        continue;
      }
      const y = (await classify(f.name, b, parsePdf))[0];
      if (y?.customers) customerList = (customerList ?? []).concat(y.customers);
    } else if (f.source === PURCHASE_SLOT || f.source === SALES_SLOT) {
      if (!b) {
        missing(f.name);
        continue;
      }
      const r = f.source === SALES_SLOT ? await salesRows(f.name, b, c.client.fy) : await purchaseRows(f.name, b, c.client.fy);
      if (r.problem) problems.push(`${f.name}: ${r.problem}`);
      else if (f.source === SALES_SLOT) sales = sales.concat(r.rows);
      else purchases = purchases.concat(r.rows);
    }
  }
  // what the sales statements need, read once here and not each time the screen is drawn
  const g1Files = files.filter(f => f.kind === 'GSTR-1' && f.json).map(f => ({ name: f.name, json: f.json as G1File['json'] }));
  const fy = c.client.fy;
  const g1 = g1Files.length ? processGstr1(g1Files, fy, fyShift(fy, 1), []).rows : undefined;
  const threeB = files.filter(f => f.kind === 'GSTR-3B' && f.threeB).map(f => f.threeB!);
  return { files, purchases, sales, problems, g1, threeB, customerList };
}
export async function loadAnnual(
  c: Case,
  bytes: Map<string, Uint8Array>,
  cache: Map<string, InFile>,
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
  template: () => Promise<Uint8Array>,
): Promise<Loaded<AnnualParsed>> {
  const { files, purchases, sales, problems, g1, threeB, customerList } = await gather(c, bytes, cache, parsePdf);
  if (!files.length || !purchases.length || !sales.length) return { parsed: null, problems, warnings: [] };
  return { parsed: { files, purchases, sales, template: await template(), g1, threeB, customerList }, problems, warnings: [] };
}
