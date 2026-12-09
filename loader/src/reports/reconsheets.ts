// Formulas for the summary sheets of the reconciliation workbooks, over the invoice rows of Recon_Purchases (from row 16),
// so the summaries follow any change made to the rows in Excel. Columns of Recon_Purchases (recon.ts reconPurchases):
// A status, C supplier GSTIN, E books no., F 2B no., G books date (dd-mm-yyyy), J-M books CGST/SGST/IGST/cess,
// O-R 2B CGST/SGST/IGST/cess, U 2B period (MM/YYYY), W 2B ITC available.
// Helper columns written beside every row (AD-AK, withHelpers) keep the summaries to one SUMIFS a cell (Tobin, Nov 2026:
// formulas a reader without the tool can follow): AD books tax, AE 2B tax, AF-AI claimable CGST/SGST/IGST/cess (the lower
// of books and 2B on a matched invoice whose 2B says ITC available), AJ claimable tax, AK books month (MM/YYYY).
import { Reader, V, Workbook, colLetter } from '../io/xlsx';
import type { Category } from '../engine/purchases/gstr9cat';

/** Where the sheets of a reconciliation workbook keep their tables. The Annual return workbook keeps the original layout
 *  (LEGACY, tables from column A). The ITC workbook (since Dec 2026) is B2: a margin column A and three heading rows on every
 *  sheet, like the other J&J workpapers. The column letters used in the comments and in the formulas below are the LEGACY
 *  ones; `cs` turns them into the letters of the layout in use. */
export interface Layout {
  /** columns the tables are shifted right (the margin) */
  co: number;
  /** first invoice row of Recon_Purchases, and its header row */
  p: number;
  ph: number;
  /** first rows of Recon_Suppliers, Books_Purchase, Month_wise */
  s: number;
  b: number;
  m: number;
  /** rows the Summary sheet is shifted down */
  sr: number;
  /** the note beside the invoice table's title (matching rules); the Month_wise helper header */
  note: string;
  periodHdr: string;
}
export const LEGACY: Layout = { co: 0, p: 16, ph: 15, s: 6, b: 6, m: 6, sr: 0, note: 'G3', periodHdr: 'H5' };
export const B2: Layout = { co: 1, p: 19, ph: 18, s: 8, b: 8, m: 8, sr: 1, note: 'H5', periodHdr: 'I7' };
/** letter of a LEGACY column in the layout */
export const cs = (L: Layout, c: string) => colLetter(c.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) + L.co);
/** the layout a saved reconciliation workbook uses: B2 when its invoice table header ("Status") sits at B18 */
export async function layoutOf(rd: Reader | null): Promise<Layout> {
  if (rd && rd.has('Recon_Purchases') && (await rd.get('Recon_Purchases', 'B18')).v === 'Status') return B2;
  return LEGACY;
}

const rg = (c: string, L: Layout) => `Recon_Purchases!$${cs(L, c)}$${L.p}:$${cs(L, c)}$${L.p + 19984}`;
const NC = '"<>Not compared (RCM / ISD / imports)"';
const BK = ['J', 'K', 'L', 'M'],
  TB = ['O', 'P', 'Q', 'R'];
const f = (s: string): V => ({ f: s });
const sum4 = (cols: string[], L: Layout) => `(${cols.map(c => rg(c, L)).join('+')})`;
const CL = ['AF', 'AG', 'AH', 'AI'];
export const HELPER_HEADERS = [
  'Books tax',
  '2B tax',
  'Claimable CGST',
  'Claimable SGST',
  'Claimable IGST',
  'Claimable cess',
  'Claimable tax',
  'Books month',
  'Reviewer note',
  'Reviewed by / date',
  'GSTR-9 nature',
  'GSTR-9 treatment',
  'Suggested nature',
  'Suggested treatment',
  'Why suggested',
  'GSTR-9 key (Table 6/8/13)',
  'Table 7 key',
  'Claim month (3B)',
  'Net ITC CGST',
  'Net ITC SGST',
  'Net ITC IGST',
  'Net ITC cess',
  'Correct position',
  'Suggested position',
  'Taken in 3B 4A (1/0)',
  'Reversed as classified (3B 4B line)',
  'Short reversal (3B 4B line)',
  'Interest u/s 50 (estimate)',
];
/** ITC_Summary (B2 layout): interest rate and the date interest runs up to, read by the interest column of Recon_Purchases */
export const SUMMARY_RATE = 'ITC_Summary!$C$7';
export const SUMMARY_ASOF = 'ITC_Summary!$C$8';
/** the cell of each helper header (AD-AK in LEGACY) */
export const helperHeaderCells = (L: Layout): Record<string, string> =>
  Object.fromEntries(HELPER_HEADERS.map((h, i) => [`${cs(L, colLetter(30 + i))}${L.ph}`, h]));
/** the reviewer's note and sign-off typed in the workbook (the last two columns), by row ID */
export type Reviewer = Map<string, [string, string]>;
export const reviewerCells = (rev: Reviewer, id: any): [string | null, string | null] => {
  const x = rev.get(String(id ?? ''));
  return [x?.[0] || null, x?.[1] || null];
};
/** the helper formulas AD-AK for the Recon_Purchases rows written from the first invoice row */
export function withHelpers(rows: any[][], L: Layout = LEGACY, rev: Reviewer = new Map()): V[][] {
  const c = (x: string, r: number, abs = false) => `${abs ? '$' : ''}${cs(L, x)}${r}`;
  return rows.map((row, i) => {
    const r = L.p + i,
      ok = `AND(LEFT(${c('A', r, true)},7)="Matched",${c('W', r, true)}<>"N",LEFT(${c('X', r, true)},10)<>"Ineligible",LEFT(${c('X', r, true)},7)<>"Blocked")`;
    const cat: Category | undefined = L === B2 ? (row as any).cat : undefined;
    const out: V[] = [...row];
    while (out.length < 29) out.push(null);
    out.length = 29;
    out.push(
      f(`${c('J', r)}+${c('K', r)}+${c('L', r)}+${c('M', r)}`),
      f(`${c('O', r)}+${c('P', r)}+${c('Q', r)}+${c('R', r)}`),
      ...BK.map((b, j) => f(`IF(${ok},MIN(${c(b, r)},${c(TB[j], r)}),0)`)),
      f(`SUM(${c('AF', r)}:${c('AI', r)})`),
      f(`IF(LEN(${c('G', r, true)})=10,MID(${c('G', r, true)},4,2)&"/"&RIGHT(${c('G', r, true)},4),"")`),
      ...reviewerCells(rev, row[28]),
    );
    // GSTR-9 category (AN-AY): nature and treatment (yours to change), what the Loader suggested and why, then the keys and
    // the net credit as formulas over the Lists sheet. The annual workbook's Recon_Purchases has no such columns (yet).
    if (L !== B2) return out;
    const cx = (x: string) => c(x, r),
      LT = (col: string) => `Lists!$${col}$2:$${col}$40`,
      hit = (col: string) => `INDEX(${LT(col)},MATCH(${cx('AO')},${LT('A')},0))`;
    out.push(
      cat?.nature ?? null,
      cat?.treatment ?? null,
      cat?.nature ?? null,
      cat?.treatment ?? null,
      cat ? catWhy(cat) : null,
      f(
        `IF(OR(${cx('AN')}="",${cx('AO')}=""),"",IFERROR(IF(${hit('B')}="*",LEFT(${cx('AN')},FIND(" ",${cx('AN')})-1),IF(${hit('B')}="-","",IF(${hit('B')}="13*",IF(LEFT(${cx('AN')},3)="6B-","8C",IF(LEFT(${cx('AN')},3)="6E-","8H1","13")),${hit('B')}))),"?"))`,
      ),
      f(`IF(${cx('AO')}="","",IFERROR(${hit('C')}&"",""))`),
      f(`IF(${cx('U')}<>"",${cx('U')},${cx('AK')})`),
      ...BK.map(b => f(`IF(${cx('AO')}="",0,IFERROR(${hit('D')},0)*${c(b, r)})`)),
      // correct position (AZ yours, BA suggested), then the helpers of ITC_Summary: credit taken in 3B 4A, the 3B 4B line of a
      // reversal made as classified, the 3B 4B line of a reversal that should have been made (position not allowable, credit
      // taken, no reversal) and the interest u/s 50 estimate on it (claim month to the 'interest up to' date)
      cat?.pos || null,
      cat?.pos || null,
      f(`IF(${cx('AO')}="",0,IFERROR(${hit('I')},0))`),
      f(`IF(${cx('AO')}="","",IFERROR(${hit('G')}&"",""))`),
      f(
        `IF(OR(${cx('AZ')}="",${cx('BB')}<>1,${cx('BC')}<>""),"",IFERROR(IF(INDEX(Lists!$L$2:$L$12,MATCH(${cx('AZ')},Lists!$K$2:$K$12,0))=1,"4B"&INDEX(Lists!$M$2:$M$12,MATCH(${cx('AZ')},Lists!$K$2:$K$12,0)),""),""))`,
      ),
      f(
        `IF(OR(${cx('BD')}="",${cx('AU')}=""),0,ROUND(SUM(${c('J', r)}:${c('M', r)})*${SUMMARY_RATE}*MAX(0,(YEAR(${SUMMARY_ASOF})-VALUE(RIGHT(${cx('AU')},4)))*12+MONTH(${SUMMARY_ASOF})-VALUE(LEFT(${cx('AU')},2)))/12,0))`,
      ),
    );
    return out;
  });
}

/** why the category was suggested, in words (the source of each part when it is not a plain default) */
export const catWhy = (c: Category) => {
  const shown = (x: string) => x === 'Assumed' || x === 'You';
  const bits = [shown(c.nsrc) ? `Nature: ${c.nsrc}` : '', shown(c.tsrc) ? `Treatment: ${c.tsrc}` : ''].filter(Boolean);
  return [...bits, c.why || ''].filter(Boolean).join('; ');
};

/** ITC position on Summary (C12:F17, one column per head; one row lower in B2) */
export function summaryCells(L: Layout = LEGACY): Record<string, V> {
  const out: Record<string, V> = {};
  const R = (n: number) => 12 + n + L.sr;
  'CDEF'.split('').forEach((c, i) => {
    const b = rg(BK[i], L),
      t = rg(TB[i], L);
    out[`${c}${R(0)}`] = f(`SUMIFS(${t},${rg('F', L)},"<>",${rg('W', L)},"<>N")`);
    out[`${c}${R(1)}`] = f(`SUMIFS(${b},${rg('E', L)},"<>",${rg('A', L)},${NC})`);
    out[`${c}${R(2)}`] = f(`SUM(${rg(CL[i], L)})`);
    out[`${c}${R(3)}`] = f(`SUMIFS(${b},${rg('A', L)},"In books, not in 2B")`);
    out[`${c}${R(4)}`] = f(`SUMIFS(${t},${rg('A', L)},"In 2B, not in books")`);
    out[`${c}${R(5)}`] = f(
      `SUMIFS(${b},${rg('A', L)},"Matched - value difference")-SUMIFS(${t},${rg('A', L)},"Matched - value difference")`,
    );
  });
  return out;
}

/** Month_wise rows from the first month row: keys are MMYYYY; the helper column (H, I in B2) carries the period (MM/YYYY) the formulas look up */
export function monthRows(keys: string[], label: (k: string) => string, L: Layout = LEGACY): V[][] {
  const rows: V[][] = keys.map((k, i) => {
    const r = L.m + i,
      per = `$${cs(L, 'H')}${r}`;
    return [
      label(k),
      f(`SUMIFS(${rg('AE', L)},${rg('U', L)},${per},${rg('F', L)},"<>",${rg('W', L)},"<>N")`),
      f(`SUMIFS(${rg('AJ', L)},${rg('U', L)},${per})`),
      f(`SUMIFS(${rg('AE', L)},${rg('U', L)},${per},${rg('A', L)},"In 2B, not in books")`),
      f(`SUMIFS(${rg('AD', L)},${rg('AK', L)},${per},${rg('E', L)},"<>",${rg('A', L)},${NC})`),
      f(`SUMIFS(${rg('AD', L)},${rg('AK', L)},${per},${rg('A', L)},"In books, not in 2B")`),
      null,
      `${k.slice(0, 2)}/${k.slice(2)}`,
    ];
  });
  if (rows.length > 1) {
    const n = L.m - 1 + rows.length;
    rows.push(['Total', ...'BCDEF'.split('').map(c => f(`SUM(${cs(L, c)}${L.m}:${cs(L, c)}${n})`)), null, null]);
  }
  return rows;
}

/** Recon_Suppliers rows from the first supplier row (order and remarks as computed; amounts and counts as formulas) */
export function supplierRows(sup: any[][], tol: number, L: Layout = LEGACY): V[][] {
  const g = (x: string, r: number) => `${cs(L, x)}${r}`;
  return sup.map((s, i) => {
    const r = L.s + i,
      k = s[0] === '(no GSTIN)' ? '"="' : `$${g('A', r)}`,
      c = rg('C', L);
    const cnt = (st: string) => f(`COUNTIFS(${c},${k},${rg('A', L)},"${st}")`);
    if (s[0] === '(no GSTIN)') {
      // rows without a GSTIN: an empty-cell criterion behaves differently across Excel and LibreOffice, so test the cells directly
      const gg = `(${c}="")*(${rg('A', L)}<>"Not compared (RCM / ISD / imports)")`,
        sp = (x: string) => f(`SUMPRODUCT(${x})`);
      const st = (x: string) => sp(`(${c}="")*(${rg('A', L)}="${x}")`);
      return [
        s[0],
        s[1],
        sp(`${gg}*(${rg('E', L)}<>"")`),
        sp(`${gg}*(${rg('F', L)}<>"")`),
        sp(`${gg}*${sum4(BK, L)}`),
        sp(`${gg}*${sum4(TB, L)}`),
        f(`${g('E', r)}-${g('F', r)}`),
        st('In books, not in 2B'),
        st('In 2B, not in books'),
        st('Matched - value difference'),
        f(`IF(ABS(${g('G', r)})<=${tol},"Yes","No")`),
        s[11],
      ];
    }
    return [
      s[0],
      s[1],
      f(`COUNTIFS(${c},${k},${rg('E', L)},"<>",${rg('A', L)},${NC})`),
      f(`COUNTIFS(${c},${k},${rg('F', L)},"<>",${rg('A', L)},${NC})`),
      f(`SUMIFS(${rg('AD', L)},${c},${k},${rg('A', L)},${NC})`),
      f(`SUMIFS(${rg('AE', L)},${c},${k},${rg('A', L)},${NC})`),
      f(`${g('E', r)}-${g('F', r)}`),
      cnt('In books, not in 2B'),
      cnt('In 2B, not in books'),
      cnt('Matched - value difference'),
      f(`IF(ABS(${g('G', r)})<=${tol},"Yes","No")`),
      s[11],
    ];
  });
}

/** Recon_Sales_Monthly: the difference columns and the total row as formulas (books and GSTR-1 columns are the month totals) */
export function salesMonthRows(monthly: any[][]): V[][] {
  const n = monthly.length - 1; // last row is the total
  return monthly.map((m, i) => {
    const r = 6 + i;
    if (i === n) return ['Total', ...'BCDEFGHIJKLM'.split('').map(c => f(`SUM(${c}6:${c}${5 + n})`)), ''];
    return [
      m[0],
      m[1],
      m[2],
      f(`B${r}-C${r}`),
      m[4],
      m[5],
      f(`E${r}-F${r}`),
      m[7],
      m[8],
      f(`H${r}-I${r}`),
      m[10],
      m[11],
      f(`K${r}-L${r}`),
      m[13],
    ];
  });
}

/** Workbooks built before Nov 2026 had the status summary of Recon_Purchases on rows 4-15, so its Total row sat on the
 *  table's header row and columns A-F had no headings. When such a workbook is refreshed, move the summary to rows 3-14,
 *  put the headings back, and point Summary / Checks at the moved cells. */
export async function fixReconLayout(wb: Workbook, rd: Reader | null) {
  if (!rd || !wb.has('Recon_Purchases') || (await rd.get('Recon_Purchases', 'A15')).v !== 'Total') return; // (B2 layout: B18 holds the header)
  const S = 'Recon_Purchases',
    cols = 'ABCDEF'.split('');
  const refs = ['A3', 'G15', ...[4, 5, 6, 14, 15].flatMap(r => cols.map(c => c + r))];
  const st = await wb.styles(S, refs);
  const cells: Record<string, V> = {},
    sty: Record<string, string | undefined> = {};
  const put = (ref: string, v: V, from: string) => {
    cells[ref] = v;
    sty[ref] = st[from];
  };
  put('C2', (await rd.get(S, 'A3')).v, 'A3');
  put('A3', null, 'A3');
  for (const c of cols) put(`${c}3`, (await rd.get(S, `${c}4`)).v, `${c}4`);
  for (let r = 4; r <= 13; r++) {
    const from = r === 4 ? 5 : 6; // first status bold, the rest plain
    put(`A${r}`, (await rd.get(S, `A${r + 1}`)).v, `A${from}`);
    put(`B${r}`, f(`COUNTIF($A$16:$A$20000,A${r})`), `B${from}`);
    ['I', 'N', 'S', 'T'].forEach((sc, j) =>
      put(`${cols[2 + j]}${r}`, f(`SUMIF($A$16:$A$20000,$A${r},$${sc}$16:$${sc}$20000)`), `${cols[2 + j]}${from}`),
    );
  }
  put('A14', 'Total', 'A15');
  for (const c of cols.slice(1)) put(`${c}14`, f(`SUM(${c}4:${c}13)`), `${c}15`);
  ['Status', 'Match basis', 'Supplier GSTIN', 'Supplier name', 'Invoice no. (books)', 'Invoice no. (2B)'].forEach((h, j) =>
    put(`${cols[j]}15`, h, 'G15'),
  );
  await wb.setCells(S, cells, sty);
  if (wb.has('Summary') && rd.has('Summary') && (await rd.get('Summary', 'B21')).ftext === 'Recon_Purchases!A5') {
    const sm: Record<string, V> = {};
    for (let i = 0; i < 10; i++) {
      sm[`B${21 + i}`] = f(`Recon_Purchases!A${4 + i}`);
      sm[`C${21 + i}`] = f(`Recon_Purchases!B${4 + i}`);
      sm[`D${21 + i}`] = f(`Recon_Purchases!F${4 + i}`);
    }
    await wb.setCells('Summary', sm);
  }
  if (wb.has('Checks') && rd.has('Checks')) {
    const ck: Record<string, V> = {};
    for (const ref of ['C32', 'C33']) {
      const t = (await rd.get('Checks', ref)).ftext;
      if (t === 'Recon_Purchases!F12') ck[ref] = f('Recon_Purchases!F11');
      if (t === '-Recon_Purchases!F13') ck[ref] = f('-Recon_Purchases!F12');
    }
    if (Object.keys(ck).length) await wb.setCells('Checks', ck);
  }
}
