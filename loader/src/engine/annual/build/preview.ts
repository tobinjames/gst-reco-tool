// The Review step's reconciliation preview: runs the matching in the browser without writing a workbook.
// (Moved out of build.ts, which re-exports everything here.)
import { G1File, processGstr1 } from '../../parse/gstr1';
import { process2b } from '../../parse/gstr2b';
import { Warn, fyShift } from '../../../lib/util';
import { Reader } from '../../../io/xlsx';
import { readRows } from '../../../io/integrity';
import { layoutOf } from '../../../reports/reconsheets';
import { DEFAULT_MATCH, reconPurchases, reconSales } from '../../purchases/recon';
import type { InFile } from '../../../types/files';
import { row } from './shared';
import { keepEditedTypes, reconStateFor } from './readstate';
import type { Decisions, ReconExtra } from '../../../types/build';

/**
 * Review step: run the reconciliations in the browser without writing a workbook.
 * Uses the same raw rows as the build (new 2B / GSTR-1 files, else those in the dropped workbook) and that workbook's codes and remarks.
 */
export async function reconPreview(
  files: InFile[],
  fy: string,
  mode: 'itc' | 'annual',
  extra: { sales?: any[][]; purchases?: any[][] } & ReconExtra,
) {
  const warns: Warn[] = [];
  const py = fyShift(fy, -1),
    ny = fyShift(fy, 1);
  const base = files.find(f => f.kind === 'Workbook' && (mode === 'itc') === (f.note === 'ITC reconciliation workbook'));
  const baseRd = base ? await Reader.open(base.bytes!) : null;
  const bl = await layoutOf(baseRd);
  const fromBase = async (sh: string) =>
    baseRd && baseRd.has(sh)
      ? sh === 'Books_Purchase' && mode === 'itc'
        ? await readRows(baseRd, sh, bl.b, bl.co)
        : await readRows(baseRd, sh, 6)
      : [];
  const b2 = files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json }));
  const raw2b = b2.length ? process2b(b2, fy, py, ny, warns).rows.map(row) : await fromBase('RAW_2B');
  const g1 = files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json }) as G1File);
  const raw1 = mode === 'annual' ? (g1.length ? processGstr1(g1, fy, ny, warns).rows.map(row) : await fromBase('RAW_GSTR1')) : [];
  const nonzero = (rows: any[][], cols: number[]) =>
    rows.filter(r => r && cols.some(i => typeof r[i] === 'number' && r[i] !== 0));
  const bp = nonzero(extra.purchases ?? (await fromBase('Books_Purchase')), [12, 13, 14, 15, 16]);
  const bs =
    mode === 'annual'
      ? nonzero(
          extra.sales ? await keepEditedTypes(extra.sales, baseRd, warns) : await fromBase('Books_Sales'),
          [11, 12, 13, 14, 15],
        )
      : [];
  const { remarks, manual, keepApart, rcm, cat } = await reconStateFor(baseRd, files, mode);
  const mo = extra.match ?? DEFAULT_MATCH;
  const notes: string[] = [];
  const out: {
    purchases?: ReturnType<typeof reconPurchases>;
    sales?: ReturnType<typeof reconSales>;
    notes: string[];
    saved: { purchases: Decisions; sales: Decisions };
  } = {
    notes,
    saved: {
      purchases: { manual: manual.Recon_Purchases, keepApart: keepApart.Recon_Purchases, rcm, cat },
      sales: { manual: manual.Recon_Sales, keepApart: keepApart.Recon_Sales },
    },
  };
  if (bp.length && raw2b.length) {
    const d = extra.decisions?.purchases;
    out.purchases = reconPurchases(
      bp,
      raw2b,
      fy,
      ny,
      remarks,
      d?.manual ?? manual.Recon_Purchases,
      notes,
      mo,
      d?.keepApart ?? keepApart.Recon_Purchases,
      d?.rcm ?? rcm,
      d?.cat ?? cat,
      extra.keywords,
    );
  }
  if (bs.length && raw1.length) {
    const d = extra.decisions?.sales;
    out.sales = reconSales(
      bs,
      raw1,
      fy,
      ny,
      remarks,
      d?.manual ?? manual.Recon_Sales,
      notes,
      mo,
      d?.keepApart ?? keepApart.Recon_Sales,
    );
  }
  return out;
}
