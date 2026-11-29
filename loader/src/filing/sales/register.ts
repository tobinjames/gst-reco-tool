// Sales register upload: the existing register reader (header detection, column mapping, Tally columnar, Zoho) does the
// reading (register.ts normalise); this turns its rows into Sales rows and reads the extra columns a filing register may carry
// (Section Code, Return Period, reverse charge, original document, export details), which are used as given and only validated.
import { Mapping, RegDefaults, normalise } from '../../register';
import { Row } from '../common';
import { fillRows, FillContext } from './fill';
import { isoDate, num } from './derive';

/** extra columns of a filing register (header text → Sales column) */
const EXTRA: [RegExp, string][] = [
  [/^(section|section code|sec code)$/i, 'Section Code'],
  [/^(return period|period|filing period)$/i, 'Return Period'],
  [/^(reverse charge|rcm|rchrg)$/i, 'Reverse Charge'],
  [/^(original (invoice|doc|document) (no|number)|original no|orig inv no)$/i, 'Original Doc No'],
  [/^(original (invoice|doc|document) date|original date|orig inv date)$/i, 'Original Doc Date'],
  [/^(port code|port)$/i, 'Port Code'],
  [/^(shipping bill (no|number)|sb no)$/i, 'Shipping Bill No'],
  [/^(shipping bill date|sb date)$/i, 'Shipping Bill Date'],
  [/^(irn|e-?invoice irn)$/i, 'E-invoice IRN'],
  [/^(export type|exp type)$/i, 'Export Type'],
];
const DOC: Record<string, string> = { INV: 'Invoice', CN: 'Credit note', DN: 'Debit note' };

export interface RegisterOptions extends FillContext {
  fy: string;
  /** file name, written into Source */
  source: string;
  defaults?: Partial<RegDefaults>;
}
export interface RegisterResult {
  rows: Row[];
  stats: ReturnType<typeof normalise>['stats'];
  /** the extra columns that were found and used */
  extras: string[];
}

export function salesFromRegister(rows: any[][], headerRow: number, map: Mapping, o: RegisterOptions): RegisterResult {
  const n = normalise(
    'sales',
    rows,
    headerRow,
    map,
    { noGstinZeroTax: 'EXEMPT', itcType: '', status: '', claimFy: '', purNoGstin: '', ...o.defaults },
    o.fy,
  );
  // find the extra columns by header text; normalise skips blank/total lines, so rebuild the same line order
  const head = (rows[headerRow] || []).map(h => String(h ?? '').trim());
  const extraCols = EXTRA.map(([re, col]) => [col, head.findIndex(h => re.test(h))] as [string, number]).filter(
    ([, j]) => j >= 0,
  );
  const base: Row[] = [];
  const hints: string[] = [];
  n.rows.forEach((x, i) => {
    // x: [date serial, no, party, gstin, pos, stype, dt, hsn, uqc, qty, rate, tx, cgst, sgst, igst, cess]
    const row: Row = {
      'Doc Date': isoDate(x[0]),
      'Doc No': String(x[1]),
      'Party Name': String(x[2] ?? ''),
      'Party GSTIN': String(x[3] ?? ''),
      POS: String(x[4] ?? ''),
      'Doc Type': DOC[String(x[6])] ?? 'Invoice',
      'HSN/SAC': String(x[7] ?? ''),
      UQC: String(x[8] ?? ''),
      Qty: num(x[9]),
      'Rate %': num(x[10]),
      'Taxable Value': num(x[11]),
      CGST: num(x[12]),
      'SGST/UTGST': num(x[13]),
      IGST: num(x[14]),
      Cess: num(x[15]),
      Source: o.source,
    };
    const src = n.src[i];
    if (src)
      for (const [col, j] of extraCols)
        if (src[j] !== undefined && src[j] !== null && String(src[j]).trim() !== '')
          row[col] = typeof src[j] === 'number' ? src[j] : String(src[j]).trim();
    if (row['Original Doc Date']) row['Original Doc Date'] = isoDate(row['Original Doc Date']) || row['Original Doc Date'];
    if (row['Shipping Bill Date']) row['Shipping Bill Date'] = isoDate(row['Shipping Bill Date']) || row['Shipping Bill Date'];
    if (row['Return Period']) row['Return Period'] = String(row['Return Period']).replace(/\D/g, '').padStart(6, '0');
    if (row['Reverse Charge']) row['Reverse Charge'] = /^(y|yes|true|1)$/i.test(String(row['Reverse Charge'])) ? 'Y' : 'N';
    base.push(row);
    hints.push(String(x[5] ?? ''));
  });
  const filled = fillRows(base, o, hints);
  // credit/debit notes keep the typed doc type; everything else a plain invoice
  return { rows: filled, stats: n.stats, extras: extraCols.map(([c]) => c) };
}
