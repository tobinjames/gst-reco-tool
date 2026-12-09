// Orchestrates: classify input files → parse → write workbook
import { NewerWorkpaperError, SavedState, readState } from './state';
import JSZip from 'jszip';
import { step } from './progress';
import { G1File, isGstr1, processGstr1 } from './gstr1';
import { is2b, process2b } from './gstr2b';
import { ThreeB } from './gstr3b';
import { SALES_TYPE_CODES, readTable } from './register';
import { previewOf } from './detect';
import { LedgerInfo, parseLedgerMaster } from './glpurchases';
import { parsePortal, portalKindOf } from './flow/portal';
import { looksLikeBooks, parseBooks } from './flow/books';
import { parseCustomerList } from './revenue/customers';
import { BookFile, PORTAL_LABEL, PortalLedger } from './flow/types';
import { isPortal9, processPortal9 } from './portal9';
import { CHECK_8A, compare8A, isPortal8A, processPortal8A } from './check8a';
import { RawRow, Warn, fyOfDate, fyOfPeriod, fyShift, r2 } from './util';
import { Reader, V, Workbook, colLetter as colLetterOf } from './xlsx';
import { RAW_SHEETS, fingerprint, seal, sealLines, readRows } from './integrity';
import {
  B2,
  LEGACY,
  cs,
  fixReconLayout,
  helperHeaderCells,
  layoutOf,
  monthRows,
  salesMonthRows,
  summaryCells,
  supplierRows,
  withHelpers,
  reviewerCells,
  type Reviewer,
} from './reconsheets';
import { readReversals, reversalBooksRows } from './reversals';
import { Category, CatChoices, Keywords, booksColumns } from './gstr9cat';
import {
  DEFAULT_MATCH,
  KeepApart,
  eligMarkOf,
  urdKeys,
  Manual,
  MatchOptions,
  describeMatch,
  normNo,
  reconPurchases,
  reconSales,
} from './recon';

/** what the user decided in the Loader's Review step: manual matches (Match codes) and documents kept apart (code X) */
export interface Decisions {
  manual: Manual;
  keepApart: KeepApart;
  /** purchases only: books invoices marked as reverse charge (Match code "RCM") */
  rcm?: Set<string>;
  /** purchases only: the user's GSTR-9 category choices (nature / treatment) by books or 2B document id */
  cat?: CatChoices;
}
export interface ReconExtra {
  match?: MatchOptions;
  /** Annual return: differences below this many rupees are OK on the Workpapers sheet */
  wpTol?: number;
  decisions?: { purchases?: Decisions; sales?: Decisions };
  /** ITC reco: vendor-name keywords that default an item to blocked u/s 17(5) / ineligible */
  keywords?: Keywords;
  /** ITC reco: reversals not tied to an invoice, typed in the Loader; written to the Reversals sheet (undefined = leave the sheet as it is) */
  reversals?: { period: string; rule: string; narration: string; amt: number[] }[];
  /** Annual return: the sales invoice comparison from Compare sales (written to Revenue_Compare) */
  revenueCompare?: { rows: any[][]; unexplained: number } | null;
}
export { LOADER_VERSION } from './version';
import { LOADER_VERSION } from './version';
import { WORKPAPERS_SHEET, workpaperCells } from './annualwp';

export type Kind =
  | 'GSTR-1'
  | 'GSTR-2B'
  | 'GSTR-3B'
  | 'GSTR-9 (portal)'
  | 'GSTR-9 8A (portal)'
  | 'Workbook'
  | 'Register'
  | 'Portal ledger'
  | 'Books ledger'
  | 'Revenue workbook'
  | 'Flow workbook'
  | 'Customer list'
  | 'Unknown';
export interface InFile {
  name: string;
  hash?: string;
  kind: Kind;
  json?: any;
  threeB?: ThreeB;
  bytes?: Uint8Array;
  gstin?: string;
  period?: string;
  fy?: string;
  note?: string;
  portal?: PortalLedger;
  books?: BookFile;
  /** customer list (name + GSTIN), for the revenue reco */
  customers?: { name: string; gstin: string }[];
  /** ledger master (ledger, group, GSTIN): says which ledgers are suppliers and gives their GSTIN, for purchases built from a GL dump */
  master?: LedgerInfo[];
  /** first rows of a table file, for the check panel */
  preview?: any[][];
  /** the file as dropped (kept so a workbook can carry its source files; not for workbooks) */
  raw?: Uint8Array;
  /** a workbook written by the tool: the settings, choices and source files saved in it */
  saved?: SavedState;
  /** set on files that came out of a saved workpaper: its file name */
  fromWp?: string;
}

/** expand zips, parse JSON, detect kind. pdfs are parsed by the caller (pdf.js differs in browser / node) */
export async function sha1(bytes: Uint8Array) {
  const h = await crypto.subtle.digest('SHA-1', bytes as any);
  return Array.from(new Uint8Array(h))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** workbooks written by the tool (never saved inside another workpaper) */
/** what the user can say a table file is (file list): kinds that are read from the same Excel / CSV file */
export type FileType = 'sales' | 'purchases' | 'books' | 'customers' | 'portal';
export const FILE_TYPE_LABEL: Record<FileType, string> = {
  sales: 'Sales register',
  purchases: 'Purchase register',
  books: 'GL dump / day book / ledger',
  customers: 'Customer list',
  portal: 'Portal ledger (cash / credit / liability)',
};
const listNote = (cl: { name: string; gstin: string }[] | null, ms: LedgerInfo[] | null) =>
  [
    cl ? `${cl.length} parties with GSTIN (names customers in the revenue reco)` : '',
    ms
      ? `ledger master: ${ms.length} ledgers, ${ms.filter(x => x.gstin).length} with GSTIN (supplier groups and GSTIN for purchases built from a GL dump)`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
const bytesOf = (f: InFile) => f.raw || f.bytes;
/** can the user choose the type of this file? (Excel / CSV tables the tool read, not returns or workbooks) */
export const typeChoosable = (f: InFile) =>
  ['Register', 'Books ledger', 'Customer list', 'Portal ledger'].includes(f.kind) &&
  !!bytesOf(f) &&
  /\.(xlsx|csv)$/i.test(f.name);
/** read a table file as the type the user chose, changing the file in place; returns a plain message when it does not fit */
export async function convertFile(f: InFile, to: FileType): Promise<string | null> {
  const bytes = bytesOf(f);
  if (!bytes) return 'The file is not available any more: add it again';
  const sheets = await readTable(f.name, bytes);
  const reset = () => {
    delete f.portal;
    delete f.books;
    delete f.customers;
    delete f.master;
    f.fy = undefined;
    f.gstin = undefined;
  };
  if (to === 'sales' || to === 'purchases') {
    reset();
    f.kind = 'Register';
    f.bytes = bytes;
    f.note = 'map columns below';
    return null;
  }
  try {
    if (to === 'books') {
      for (const sh of sheets) {
        let b;
        try {
          b = parseBooks(f.name, sh.rows);
        } catch {
          continue;
        }
        if (!b.lines.length) continue;
        const ds = b.lines.map(l => l.date.slice(6) + l.date.slice(3, 5) + l.date.slice(0, 2)).sort();
        reset();
        f.kind = 'Books ledger';
        f.bytes = bytes;
        f.books = b;
        f.fy = ds.length ? fyOfDate(`${ds[0].slice(6)}-${ds[0].slice(4, 6)}-${ds[0].slice(0, 4)}`) : undefined;
        f.note = `${b.format === 'tally-dump' ? 'Tally voucher dump' : b.format === 'zoho-gl' ? 'Zoho detailed GL' : `Ledger: ${b.ledger}`} · ${b.lines.length} lines (chosen by you)`;
        return null;
      }
      return 'No ledger lines (Date, Particulars, Debit, Credit) could be read from this file. Check the export, or choose another type';
    }
    if (to === 'customers') {
      for (const sh of sheets) {
        const cl = parseCustomerList(sh.rows),
          ms = parseLedgerMaster(sh.rows);
        if (cl || ms) {
          reset();
          f.kind = 'Customer list';
          f.bytes = bytes;
          f.customers = cl ?? [];
          f.master = ms ?? undefined;
          f.note = listNote(cl, ms) + ' (chosen by you)';
          return null;
        }
      }
      return 'No customer name + GSTIN columns could be found in this file';
    }
    for (const sh of sheets)
      if (portalKindOf(sh.rows)) {
        const p = parsePortal(sh.rows);
        reset();
        f.kind = 'Portal ledger';
        f.bytes = bytes;
        f.portal = p;
        f.gstin = p.gstin;
        f.fy = fyOfDate(p.from);
        f.note = `${PORTAL_LABEL[p.kind]} · ${p.from || '?'} to ${p.to || '?'} (chosen by you)`;
        return null;
      }
    return 'This does not look like a ledger downloaded from the GST portal';
  } catch (e: any) {
    return e.message;
  }
}

export const WORKBOOK_KINDS: Kind[] = ['Workbook', 'Revenue workbook', 'Flow workbook'];

export async function classify(
  name: string,
  bytes: Uint8Array,
  parsePdf: (b: Uint8Array, name: string) => Promise<ThreeB>,
): Promise<InFile[]> {
  // hash and copy first: pdf.js may take over (detach) the buffer it is given, and every PDF would then hash as empty
  const isZip = realName(name).toLowerCase().endsWith('.zip');
  const h = isZip ? '' : await sha1(bytes);
  const out = await classifyInner(name, isZip ? bytes : bytes.slice(), parsePdf);
  if (!isZip) {
    out.forEach(f => (f.hash = h));
    if (/\.(xlsx|csv)$/i.test(realName(name)))
      try {
        const sh = (await readTable(name, bytes)).find(x => x.rows.some(r => (r || []).some(v => String(v ?? '').trim())));
        if (sh) for (const f of out) f.preview = previewOf(sh.rows);
      } catch {
        /* no preview */
      }
    for (const f of out) if (!WORKBOOK_KINDS.includes(f.kind) && f.kind !== 'Unknown') f.raw = bytes;
  }
  return out;
}

/** the tool renames a file whose name is already taken to "name.json (GSTR-1 06/2025)" and saves that name in the workpaper:
 * the type of a file comes from the real name, without that tag, so a restored file is not "an unsupported file type" */
export const realName = (name: string) => (/\.[a-z0-9]{2,5}\s\([^()]*\)$/i.test(name) ? name.replace(/\s\([^()]*\)$/, '') : name);

async function classifyInner(
  name: string,
  bytes: Uint8Array,
  parsePdf: (b: Uint8Array, name: string) => Promise<ThreeB>,
): Promise<InFile[]> {
  const lower = realName(name).toLowerCase();
  if (lower.endsWith('.zip')) {
    const z = await JSZip.loadAsync(bytes);
    const out: InFile[] = [];
    for (const f of Object.values(z.files))
      if (!f.dir) out.push(...(await classify(f.name.split('/').pop()!, await f.async('uint8array'), parsePdf)));
    return out;
  }
  if (lower.endsWith('.pdf')) {
    try {
      const t = await parsePdf(bytes, name);
      return [
        {
          name,
          kind: 'GSTR-3B',
          threeB: t,
          gstin: t.gstin,
          period: t.period,
          fy: fyOfPeriod(t.period),
          note: t.problems.length ? `${t.problems.length} issue(s)` : '',
        },
      ];
    } catch (e: any) {
      return [
        {
          name,
          kind: 'Unknown',
          note:
            'This PDF could not be read. Download the GSTR-3B again from the GST portal (do not scan or print-to-PDF it). Detail: ' +
            e.message,
        },
      ];
    }
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.csv')) {
    if (lower.endsWith('.xlsx')) {
      try {
        const rd = await Reader.open(bytes);
        const saved = (await readState(rd)) ?? undefined;
        const wbk = (kind: Kind, note: string): InFile[] => [
          { name, kind, bytes, note, saved, gstin: saved?.gstin || undefined, fy: saved?.fy || undefined },
        ];
        if (rd.has('RAW_GSTR1') && rd.has('Basic')) return wbk('Workbook', 'Annual return workbook');
        if (rd.has('Rev_Items') && rd.has('Books_to_GSTR1'))
          return wbk('Revenue workbook', 'Revenue reconciliation workbook: your reasons are read back');
        if (rd.has('_ITC') && rd.has('Recon_Purchases')) return wbk('Workbook', 'ITC reconciliation workbook');
        if (rd.has('Year_Compare') && rd.has('Flow_Books'))
          return wbk(
            'Flow workbook',
            saved ? 'GST ledger flow workbook' : 'GST ledger flow workbook from an older version: nothing to read back',
          );
      } catch (e) {
        if (e instanceof NewerWorkpaperError) return [{ name, kind: 'Unknown', note: e.message }];
        return [
          {
            name,
            kind: 'Unknown',
            note: 'This Excel file could not be opened. Open it in Excel, save it as .xlsx and add it again (password-protected files are not supported)',
          },
        ];
      }
    }
    // GST portal ledgers and books ledgers / GL dumps (for the GST ledger flow tab); anything else is a register to map
    try {
      const sheets = await readTable(name, bytes);
      for (const sh of sheets) {
        if (portalKindOf(sh.rows)) {
          const p = parsePortal(sh.rows);
          return [
            {
              name,
              kind: 'Portal ledger',
              bytes,
              portal: p,
              gstin: p.gstin,
              fy: fyOfDate(p.from),
              note: `${PORTAL_LABEL[p.kind]} · ${p.from || '?'} to ${p.to || '?'}${p.problems.length ? ` · ${p.problems.length} issue(s)` : ''}`,
            },
          ];
        }
      }
      for (const sh of sheets) {
        const cl = parseCustomerList(sh.rows),
          ms = parseLedgerMaster(sh.rows);
        if (cl || ms)
          return [{ name, kind: 'Customer list', bytes, customers: cl ?? [], master: ms ?? undefined, note: listNote(cl, ms) }];
      }
      for (const sh of sheets)
        if (looksLikeBooks(sh.rows)) {
          const b = parseBooks(name, sh.rows);
          const ds = b.lines.map(l => l.date.slice(6) + l.date.slice(3, 5) + l.date.slice(0, 2)).sort();
          const span = ds.length
            ? `${ds[0].slice(6)}-${ds[0].slice(4, 6)}-${ds[0].slice(0, 4)} to ${ds[ds.length - 1].slice(6)}-${ds[ds.length - 1].slice(4, 6)}-${ds[ds.length - 1].slice(0, 4)}`
            : '';
          return [
            {
              name,
              kind: 'Books ledger',
              bytes,
              books: b,
              fy: ds.length ? fyOfDate(`${ds[0].slice(6)}-${ds[0].slice(4, 6)}-${ds[0].slice(0, 4)}`) : undefined,
              note: `${b.format === 'tally-dump' ? 'Tally voucher dump' : b.format === 'zoho-gl' ? 'Zoho detailed GL' : `Ledger: ${b.ledger}`} · ${b.lines.length} lines${span ? ' · ' + span : ''}`,
            },
          ];
        }
    } catch {
      /* fall through: treat as a register */
    }
    return [{ name, kind: 'Register', bytes, note: 'map columns below' }];
  }
  if (lower.endsWith('.xls'))
    return [
      {
        name,
        kind: 'Unknown',
        note: 'Old .xls format. Open it in Excel, choose Save As, Excel Workbook (.xlsx), then add the new file',
      },
    ];
  if (lower.endsWith('.json')) {
    let j: any;
    try {
      j = JSON.parse(new TextDecoder().decode(bytes).replace(/^﻿/, ''));
    } catch {
      return [
        {
          name,
          kind: 'Unknown',
          note: 'This is not a valid JSON file. Download it again from the GST portal and do not edit it',
        },
      ];
    }
    if (is2b(j)) {
      const d = j.data ?? j;
      return [{ name, kind: 'GSTR-2B', json: j, gstin: d.gstin, period: d.rtnprd, fy: fyOfPeriod(d.rtnprd) }];
    }
    if (isPortal9(j)) {
      const p = processPortal9(j);
      return [{ name, kind: 'GSTR-9 (portal)', json: j, gstin: p.gstin, fy: p.fy }];
    }
    if (isPortal8A(j)) {
      const p = processPortal8A(j);
      return [{ name, kind: 'GSTR-9 8A (portal)', json: j, gstin: p.gstin, fy: p.fy }];
    }
    if (isGstr1(j))
      return [{ name, kind: 'GSTR-1', json: j, gstin: j.gstin, period: String(j.fp), fy: fyOfPeriod(String(j.fp)) }];
    return [
      {
        name,
        kind: 'Unknown',
        note: 'This JSON is not GSTR-1, GSTR-2B, GSTR-9 or the GSTR-9 Table 8A download. Check that you downloaded the right return from the GST portal',
      },
    ];
  }
  return [
    { name, kind: 'Unknown', note: 'This file type is not supported. Use GST portal JSON, GSTR-3B PDF, Excel (.xlsx) or CSV' },
  ];
}

const p9Present = (fs: InFile[]) => fs.some(f => f.kind === 'GSTR-9 (portal)');
/** Books_Sales is rebuilt from the register saved in the workpaper, which would undo a Supply Type the user changed by hand in
 * the workbook (exempt to export, B2B to B2C ...). A type in the workbook that differs from the register's reading is kept. */
export async function keepEditedTypes(sales: any[][], baseRd: Reader | null, warns: Warn[]): Promise<any[][]> {
  if (!baseRd || !baseRd.has('Books_Sales')) return sales;
  let old: any[][];
  try {
    old = await readRows(baseRd, 'Books_Sales', 6);
  } catch {
    return sales;
  }
  const key = (r: any[]) =>
    [String(r[1] ?? '').trim(), String(r[6] ?? ''), ...[11, 12, 13, 14, 15].map(i => Math.round((Number(r[i]) || 0) * 100))].join(
      '|',
    );
  const byKey = new Map<string, string[]>();
  for (const r of old) {
    const t = String(r?.[5] ?? '')
      .trim()
      .toUpperCase();
    if (!r || !t || !SALES_TYPE_CODES.includes(t) || !String(r[1] ?? '').trim()) continue;
    const k = key(r);
    byKey.set(k, [...(byKey.get(k) ?? []), t]);
  }
  const changed = new Set<string>();
  const out = sales.map(r => {
    const q = byKey.get(key(r));
    const t = q?.shift();
    if (!t || t === String(r[5] ?? '').toUpperCase()) return r;
    changed.add(String(r[1]));
    const n = r.slice();
    n[5] = t;
    return n;
  });
  if (changed.size)
    warns.push({
      level: 'warn',
      file: '',
      msg: `Books_Sales: ${changed.size} invoice(s) have a Supply Type you changed in the workbook, which is kept instead of the register's reading (${[...changed].slice(0, 5).join(', ')}${changed.size > 5 ? ', ...' : ''})`,
    });
  return out;
}

const row = (r: RawRow) => [r.key || null, ...r.amt, ...r.info];

export interface BuildResult {
  bytes: Uint8Array;
  warns: Warn[];
  summary: Record<string, number>;
  counts: Record<string, number>;
  recon?: any;
}

export async function buildWorkbook(
  template: Uint8Array,
  files: InFile[],
  fy: string,
  extra: { legalName?: string; gstin?: string; sales?: any[][]; purchases?: any[][] } & ReconExtra,
): Promise<BuildResult> {
  const warns: Warn[] = [];
  const py = fyShift(fy, -1),
    ny = fyShift(fy, 1);
  const base = files.find(f => f.kind === 'Workbook' && f.note !== 'ITC reconciliation workbook');
  const wb = await Workbook.open(base?.bytes ?? template);
  const written: Record<string, any[][]> = {};
  const origWrite = wb.writeRows.bind(wb);
  wb.writeRows = async (name: string, start: number, data: any[][]) => {
    if (RAW_SHEETS.includes(name)) written[name] = data;
    return origWrite(name, start, data);
  };
  // previous fingerprints (refreshing an existing workbook keeps those of sheets not reloaded)
  const prevFp: Record<string, [string, number]> = {};
  if (base) {
    const rd = await Reader.open(base.bytes!);
    if (rd.has('_Integrity'))
      for (const [ref, c] of await rd.sheet('_Integrity')) {
        if (!ref.startsWith('A') || +ref.slice(1) < 4) continue;
        const r = ref.slice(1);
        prevFp[String(c.v)] = [
          String((await rd.get('_Integrity', 'B' + r)).v ?? ''),
          Number((await rd.get('_Integrity', 'C' + r)).v ?? 0),
        ];
      }
  }
  if (!wb.has('RAW_GSTR1'))
    throw new Error(
      `${base?.name} is not the GSTR-9 workbook made by this tool. Drop the workbook you downloaded from the Annual return tab`,
    );

  // GSTIN consistency
  const gstins = new Set(files.filter(f => f.gstin).map(f => f.gstin));
  if (gstins.size > 1)
    warns.push({ level: 'error', file: '', msg: `Files belong to different GSTINs: ${[...gstins].join(', ')}` });
  const gstin = extra.gstin || [...gstins][0] || '';

  // ---- GSTR-1
  const g1 = files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json }) as G1File);
  await step('Reading GSTR-1…', 0.1);
  const { rows: g1rows, hsn } = processGstr1(g1, fy, ny, warns);
  const keep = (n: number) => !!base && n === 0; // refreshing an existing workbook: leave sheets alone when no new files of that type
  if (!keep(g1.length)) await wb.writeRows('RAW_GSTR1', 6, g1rows.map(row));
  // HSN raw + aggregated Table 17
  if (!keep(g1.length))
    await wb.writeRows(
      'RAW_GSTR1_HSN',
      6,
      hsn.map(h => [
        String(h.hsn_sc ?? ''),
        h.desc ?? '',
        h.uqc ?? '',
        r2(+h.qty || 0),
        r2(+h.txval || 0),
        +h.rt || 0,
        r2(+h.iamt || 0),
        r2(+h.camt || 0),
        r2(+h.samt || 0),
        r2(+h.csamt || 0),
        h.period,
        h.tag,
      ]),
    );
  const agg = new Map<string, any>();
  for (const h of hsn) {
    const k = `${h.hsn_sc}|${(h.uqc || '').toUpperCase()}|${+h.rt || 0}`;
    const a = agg.get(k) || {
      hsn: String(h.hsn_sc),
      desc: h.desc || '',
      uqc: (h.uqc || '').toUpperCase(),
      qty: 0,
      tx: 0,
      rt: +h.rt || 0,
      i: 0,
      c: 0,
      s: 0,
      cs: 0,
    };
    a.qty += +h.qty || 0;
    a.tx += +h.txval || 0;
    a.i += +h.iamt || 0;
    a.c += +h.camt || 0;
    a.s += +h.samt || 0;
    a.cs += +h.csamt || 0;
    agg.set(k, a);
  }
  const hsnCells: Record<string, any> = {};
  [...agg.values()]
    .sort((a, b) => a.hsn.localeCompare(b.hsn))
    .forEach((a, i) => {
      const r = 7 + i;
      if (r > 1506) return;
      Object.assign(hsnCells, {
        [`A${r}`]: a.hsn,
        [`B${r}`]: a.desc,
        [`C${r}`]: a.uqc,
        [`D${r}`]: r2(a.qty),
        [`E${r}`]: r2(a.tx),
        [`F${r}`]: 'No',
        [`G${r}`]: a.rt,
        [`H${r}`]: r2(a.i),
        [`I${r}`]: r2(a.c),
        [`J${r}`]: r2(a.s),
        [`K${r}`]: r2(a.cs),
        [`L${r}`]: 'Add',
        [`M${r}`]: 'GSTR-1',
      });
    });
  if (agg.size > 1500)
    warns.push({ level: 'warn', file: '', msg: `Table 17 has ${agg.size} HSN lines; only the first 1500 were written` });
  if (Object.keys(hsnCells).length) await wb.setCells('17 HSN Outward', hsnCells);

  // ---- GSTR-3B
  const tb = files.filter(f => f.kind === 'GSTR-3B' && f.threeB);
  const seen3b = new Map<string, string>();
  const rows3b: any[] = [],
    pay: any[] = [];
  for (const f of tb) {
    const t = f.threeB!;
    for (const p of t.problems) warns.push({ level: 'warn', file: f.name, msg: p });
    // next FY April-October: Table 4 only, as NY4A1..NY4B2, for the checks on Tables 12 / 13 (ICAI TG on GSTR-9, Nov 2026,
    // pp.92-94: 4A of those returns for Table 13, 4B for Table 12; returns filed up to 30 November)
    if (fyOfPeriod(t.period) === ny && +t.period.slice(0, 2) >= 4 && +t.period.slice(0, 2) <= 10) {
      if (seen3b.has(t.period)) continue;
      seen3b.set(t.period, f.name);
      const m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})$/.exec(t.arnDate.trim());
      if (m && `${m[3]}${m[2]}${m[1]}` > `${ny.slice(0, 4)}1130`)
        warns.push({
          level: 'warn',
          file: f.name,
          msg: `3B ${t.period} was filed on ${t.arnDate}, after 30 November ${ny.slice(0, 4)}: credit of ${fy} taken in it is time-barred (section 16(4)); it is still counted in the Table 12 / 13 checks`,
        });
      rows3b.push(...t.rows.filter(r => /^4[ABD]/.test(r.key)).map(r => row({ ...r, key: 'NY' + r.key })));
      continue;
    }
    if (fyOfPeriod(t.period) !== fy) {
      warns.push({ level: 'info', file: f.name, msg: `3B ${t.period} is not in FY ${fy} or April-October ${ny}; skipped` });
      continue;
    }
    if (seen3b.has(t.period)) {
      warns.push({ level: 'warn', file: f.name, msg: `3B for ${t.period} already loaded from ${seen3b.get(t.period)}; skipped` });
      continue;
    }
    seen3b.set(t.period, f.name);
    rows3b.push(...t.rows.map(row));
    pay.push(...t.pay.map(p => [p.key, p.amount, t.period, f.name]));
  }
  const months = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => String(m).padStart(2, '0') + (m >= 4 ? fy.slice(0, 4) : +fy.slice(0, 4) + 1),
  );
  const missing3b = months.filter(m => !seen3b.has(m));
  if (missing3b.length)
    warns.push({
      level: 'error',
      file: '',
      msg: `GSTR-3B ${fy} missing for: ${missing3b.map(m => m.slice(0, 2) + '/' + m.slice(2)).join(', ')} (QRMP filers: only quarter-end months are expected)`,
    });
  const nyLoaded3b = [...seen3b.keys()].filter(p => fyOfPeriod(p) === ny);
  if (tb.length && nyLoaded3b.length < 7)
    warns.push({
      level: 'info',
      file: '',
      msg: nyLoaded3b.length
        ? `GSTR-3B ${ny} (Apr–Oct, for the Table 12 / 13 checks) missing for: ${[4, 5, 6, 7, 8, 9, 10]
            .map(m => String(m).padStart(2, '0') + ny.slice(0, 4))
            .filter(m => !seen3b.has(m))
            .map(m => m.slice(0, 2) + '/' + m.slice(2))
            .join(', ')} (QRMP filers: only quarter-end months are expected)`
        : `No GSTR-3B of ${ny} (April–October) loaded: the checks of Tables 12 and 13 against the next year's GSTR-3B stay empty`,
    });
  if (!keep(tb.length)) {
    await wb.writeRows('RAW_3B', 6, rows3b);
    await wb.writeRows('RAW_3B_PAY', 6, pay);
  }

  // ---- GSTR-2B
  const b2 = files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json }));
  await step('Reading GSTR-2B…', 0.3);
  const { rows: r2b, periods } = process2b(b2, fy, py, ny, warns);
  if (!keep(b2.length)) await wb.writeRows('RAW_2B', 6, r2b.map(row));
  const fmtM = (l: string[]) => l.map(m => m.slice(0, 2) + '/' + m.slice(2)).join(', ');
  const nyMonths = [4, 5, 6, 7, 8, 9, 10].map(m => String(m).padStart(2, '0') + ny.slice(0, 4));
  const missing2b = months.filter(m => !periods.includes(m));
  if (missing2b.length) warns.push({ level: 'error', file: '', msg: `GSTR-2B ${fy} missing for: ${fmtM(missing2b)}` });
  const missing2bNy = nyMonths.filter(m => !periods.includes(m));
  if (missing2bNy.length)
    warns.push({ level: 'warn', file: '', msg: `GSTR-2B ${ny} (Apr–Oct, for 8A/8C/13) missing for: ${fmtM(missing2bNy)}` });
  // GSTR-1: quarterly returns cover their whole quarter
  const g1cov = new Set<string>();
  for (const f of files.filter(x => x.kind === 'GSTR-1')) {
    const p = String(f.json.fp);
    if (f.json.filing_typ === 'Q') {
      const m = +p.slice(0, 2);
      [m - 2, m - 1, m].forEach(x => g1cov.add(String(x).padStart(2, '0') + p.slice(2)));
    } else g1cov.add(p);
  }
  const missing1 = months.filter(m => !g1cov.has(m));
  if (missing1.length) warns.push({ level: 'error', file: '', msg: `GSTR-1 ${fy} missing for: ${fmtM(missing1)}` });
  const missing1Ny = nyMonths.filter(m => !g1cov.has(m));
  if (missing1Ny.length)
    warns.push({ level: 'warn', file: '', msg: `GSTR-1 ${ny} (Apr–Oct, for Tables 10/11) missing for: ${fmtM(missing1Ny)}` });
  if (!p9Present(files))
    warns.push({ level: 'warn', file: '', msg: 'Portal GSTR-9 JSON not loaded - Pre-filled (Portal) columns will be blank' });

  // ---- Portal GSTR-9
  const p9 = files.filter(f => f.kind === 'GSTR-9 (portal)');
  if (p9.length > 1) warns.push({ level: 'warn', file: '', msg: 'More than one portal GSTR-9 JSON; using the first' });
  if (p9.length) {
    const p = processPortal9(p9[0].json);
    if (p.fy && p.fy !== fy)
      warns.push({ level: 'error', file: p9[0].name, msg: `Portal GSTR-9 is for FY ${p.fy}, workbook FY is ${fy}` });
    await wb.writeRows('RAW_Portal9', 6, p.rows.map(row));
  }

  // ---- Basic
  const legal = extra.legalName || tb.find(f => f.threeB?.legalName)?.threeB?.legalName || '';
  const basic: Record<string, any> = { C6: gstin, C7: fy };
  if (legal) basic.C4 = legal;
  await wb.setCells('Basic', basic);

  // ---- registers (mapped in the Loader) → Books sheets
  if (extra.sales)
    extra = { ...extra, sales: await keepEditedTypes(extra.sales, base ? await Reader.open(base.bytes!) : null, warns) };
  if (extra.sales) await wb.fillTable('Books_Sales', 6, extra.sales, 16);
  if (extra.purchases) await wb.fillTable('Books_Purchase', 6, extra.purchases, 18);

  // ---- reconciliation (needs books + returns; books come from the mapped registers or from the dropped workbook)
  const baseRd = base ? await Reader.open(base.bytes!) : null;
  await fixReconLayout(wb, baseRd);
  const rawOf = async (sh: string) => written[sh] ?? (baseRd && baseRd.has(sh) ? await readRows(baseRd, sh, 6) : []);
  const booksOf = async (sh: string, given?: any[][]) => given ?? (baseRd && baseRd.has(sh) ? await readRows(baseRd, sh, 6) : []);
  const { remarks, manual, keepApart, rcm, reviewer, cat } = await reconStateFor(baseRd, files, 'annual');
  const mo = extra.match ?? DEFAULT_MATCH;
  const recon: any = {};
  const bp = (await booksOf('Books_Purchase', extra.purchases)).filter(
    r => r && r[4] !== 'REVERSAL' && [12, 13, 14, 15, 16].some(i => typeof r[i] === 'number' && r[i] !== 0),
  );
  const bs = (await booksOf('Books_Sales', extra.sales)).filter(
    r => r && [11, 12, 13, 14, 15].some(i => typeof r[i] === 'number' && r[i] !== 0),
  );
  const raw2b = await rawOf('RAW_2B'),
    raw1 = await rawOf('RAW_GSTR1');
  // Table 8A download from the portal: document-by-document check against what this tool counts in 8A
  const f8a = files.filter(f => f.kind === 'GSTR-9 8A (portal)');
  if (f8a.length && wb.has(CHECK_8A)) {
    if (f8a.length > 1) warns.push({ level: 'warn', file: '', msg: 'More than one Table 8A download; using the first' });
    const p8 = processPortal8A(f8a[0].json);
    if (p8.fy && p8.fy !== fy)
      warns.push({ level: 'error', file: f8a[0].name, msg: `Table 8A download is for FY ${p8.fy}, workbook FY is ${fy}` });
    if (!raw2b.length)
      warns.push({
        level: 'warn',
        file: f8a[0].name,
        msg: 'No GSTR-2B loaded, so nothing to compare the Table 8A download with',
      });
    const c = compare8A(p8.docs, raw2b);
    await wb.writeRows(CHECK_8A, 6, c.rows);
    const bad = c.counts['Differs'] + c.counts['Only in portal 8A'] + c.counts['Only in tool 8A'];
    if (bad)
      warns.push({
        level: 'warn',
        file: f8a[0].name,
        msg: `Table 8A: ${bad} document(s) differ between the portal and this tool (portal ${c.portalTot.toLocaleString('en-IN')}, tool ${c.toolTot.toLocaleString('en-IN')}). See sheet ${CHECK_8A}`,
      });
  }
  if (extra.revenueCompare && wb.has('Revenue_Compare')) {
    await wb.writeRows('Revenue_Compare', 6, extra.revenueCompare.rows);
    if (extra.revenueCompare.unexplained)
      warns.push({
        level: 'warn',
        file: 'Revenue_Compare',
        msg: `Compare sales: ${extra.revenueCompare.unexplained} statement(s) (books to GSTR-1, GSTR-1 to GSTR-3B) still have a difference that is not explained. See sheet Revenue_Compare`,
      });
  }
  if (wb.has('Recon_Purchases')) {
    if (bp.length && raw2b.length) {
      const notes: string[] = [];
      const dp = extra.decisions?.purchases;
      await step('Matching purchases with GSTR-2B…', 0.5, `${bp.length} books lines`);
      const pr = reconPurchases(
        bp,
        raw2b,
        fy,
        ny,
        remarks,
        dp?.manual ?? manual.Recon_Purchases,
        notes,
        mo,
        dp?.keepApart ?? keepApart.Recon_Purchases,
        dp?.rcm ?? rcm,
        dp?.cat ?? cat,
        extra.keywords,
      );
      // GSTR-9 category (Input Reco): the nature and treatment of each document become the Supply Type / ITC Type / ITC Status
      // of its Books_Purchase lines, which the annual workbook turns into the Table 6 / 7 / 8 keys
      const catOf = new Map<string, Category>();
      for (const r of pr.rows as any[]) {
        const c = r.cat as Category | undefined,
          id = String(r[28] ?? '').split('~')[0];
        if (c && id.startsWith('B|')) catOf.set(id, c);
      }
      // reversals not tied to an invoice (Input Reco workpaper: Reversals and Rule42 sheets) become REVERSAL lines
      const itcWp = files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook' && f.bytes);
      const rv = itcWp ? await readReversals(await Reader.open(itcWp.bytes!)) : { lines: [], warns: [] };
      rv.warns.forEach(m => warns.push({ level: 'warn', file: 'Reversals', msg: m }));
      const allBooks = await booksOf('Books_Purchase', extra.purchases);
      const oldRev = allBooks.filter(r => r && r[4] === 'REVERSAL');
      if (catOf.size || rv.lines.length || oldRev.length || (!itcWp && extra.reversals?.length)) {
        const all = allBooks.filter(r => !(r && r[4] === 'REVERSAL'));
        let n = 0;
        const out = all.map(r => {
          if (!r) return r;
          const neg = [12, 13, 14, 15, 16].reduce((a, i) => a + (+r[i] || 0), 0) < 0;
          const c = catOf.get(
            `B|${String(r[3] ?? '')
              .trim()
              .toUpperCase()}|${normNo(r[1])}${neg ? '|CN' : ''}`,
          );
          if (!c) return r;
          const k = booksColumns(c, ny),
            o = [...r];
          [o[4], o[5], o[6]] = [k.supply, k.itcType, k.status];
          if (k.claimFy) o[7] = k.claimFy;
          n++;
          return o;
        });
        // the Input Reco workpaper's reversals win; else the lines typed in the Loader; else those already in the workbook
        const typed =
          !itcWp && extra.reversals
            ? reversalBooksRows(extra.reversals.map(l => ({ ...l, source: 'Reversals' as const })))
            : null;
        const revRows = itcWp ? reversalBooksRows(rv.lines) : (typed ?? oldRev);
        if (n || revRows.length || oldRev.length || typed) await wb.fillTable('Books_Purchase', 6, [...out, ...revRows], 18);
      }
      notes.forEach(m => warns.push({ level: 'warn', file: 'Recon_Purchases', msg: m }));
      await wb.writeRows('Recon_Purchases', 16, withHelpers(pr.rows, LEGACY, reviewer.Recon_Purchases), true);
      await wb.setCells('Recon_Purchases', helperHeaderCells(LEGACY));
      await wb.writeRows('Recon_Suppliers', 6, supplierRows(pr.supRows, mo.tol), true);
      await wb.setCells('Recon_Purchases', { G3: `Tax = CGST + SGST + IGST + cess. ${describeMatch(mo)}` });
      recon.purchases = pr.stats;
    } else if (bp.length || raw2b.length)
      warns.push({
        level: 'info',
        file: '',
        msg: `Purchase reconciliation skipped: ${bp.length ? 'no GSTR-2B data' : 'no purchase register'} yet`,
      });
    if (bs.length && raw1.length) {
      const notes: string[] = [];
      const ds = extra.decisions?.sales;
      await step('Matching sales with GSTR-1…', 0.65, `${bs.length} books lines`);
      const sr = reconSales(
        bs,
        raw1,
        fy,
        ny,
        remarks,
        ds?.manual ?? manual.Recon_Sales,
        notes,
        mo,
        ds?.keepApart ?? keepApart.Recon_Sales,
      );
      await wb.setCells('Recon_Sales', { G3: describeMatch(mo) });
      notes.forEach(m => warns.push({ level: 'warn', file: 'Recon_Sales', msg: m }));
      await wb.writeRows(
        'Recon_Sales',
        16,
        sr.rows.map(x => [...x, ...reviewerCells(reviewer.Recon_Sales, x[22])]),
        true,
      );
      await wb.writeRows('Recon_Sales_Monthly', 6, salesMonthRows(sr.monthly), true);
      recon.sales = sr.stats;
    } else if (bs.length || raw1.length)
      warns.push({
        level: 'info',
        file: '',
        msg: `Sales reconciliation skipped: ${bs.length ? 'no GSTR-1 data' : 'no sales register'} yet`,
      });
  }

  // figures of the Input Reco, Revenue reco and GST ledger flow workpapers dropped with the files
  if (wb.has(WORKPAPERS_SHEET)) {
    const wp = await workpaperCells(files, warns);
    if (wp.loaded.length) await wb.setCells(WORKPAPERS_SHEET, { ...wp.cells, B4: extra.wpTol ?? 1 });
    recon.workpapers = wp.loaded;
  }

  // fingerprints of the imported data, checked again when the JSON is generated
  const fpRows: any[][] = [
    ['built_at', new Date().toISOString().slice(0, 16).replace('T', ' '), null],
    ['loader_version', LOADER_VERSION, null],
  ];
  for (const sh of RAW_SHEETS) {
    if (written[sh]) {
      const f = await fingerprint(written[sh]);
      fpRows.push([sh, f.hash, f.count]);
    } else if (prevFp[sh]) fpRows.push([sh, ...prevFp[sh]]);
    else {
      const f = await fingerprint([]);
      fpRows.push([sh, f.hash, 0]);
    }
  }
  fpRows.push(['signature', await seal(sealLines(fpRows, gstin, fy)), null]);
  if (wb.has('_Integrity')) await wb.writeRows('_Integrity', 4, fpRows);
  else
    warns.push({
      level: 'warn',
      file: base?.name ?? '',
      msg: 'Workbook has no fingerprint sheet (older version) - edit checks will be limited. Rebuild from the Loader template to enable them.',
    });

  const summary: Record<string, number> = {};
  for (const r of g1rows) if (r.key) summary['GSTR-1 ' + r.key] = r2((summary['GSTR-1 ' + r.key] || 0) + r.amt[0]);
  for (const r of r2b)
    if (r.key)
      summary['2B ' + r.key + ' (tax)'] = r2(
        (summary['2B ' + r.key + ' (tax)'] || 0) + r.amt[1] + r.amt[2] + r.amt[3] + r.amt[4],
      );
  const counts = {
    'GSTR-1 documents': g1rows.length,
    'HSN lines': agg.size,
    'GSTR-3B months': seen3b.size,
    'GSTR-2B documents': r2b.length,
    'Portal GSTR-9': p9.length ? 1 : 0,
  };
  await step('Writing the Excel file…', 0.85);
  return { bytes: await wb.save(), warns, summary, counts, recon };
}

/** annual return: match codes and remarks of the workbook being refreshed, else of the Input Reco workpaper (its purchase
 *  reconciliation is the same register against the same 2B, so the codes carry over) */
async function reconStateFor(baseRd: Reader | null, files: InFile[], mode: 'itc' | 'annual') {
  const st = await readReconState(baseRd);
  if (mode !== 'annual') return st;
  const itc = files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook' && f.bytes);
  if (!itc) return st;
  const o = await readReconState(await Reader.open(itc.bytes!));
  for (const [k, v] of o.remarks) if (!st.remarks.has(k)) st.remarks.set(k, v);
  if (!st.manual.Recon_Purchases.size && !st.keepApart.Recon_Purchases.size) {
    st.manual.Recon_Purchases = o.manual.Recon_Purchases;
    st.keepApart.Recon_Purchases = o.keepApart.Recon_Purchases;
  }
  if (!st.rcm.size) st.rcm = o.rcm;
  if (!st.cat.size) st.cat = o.cat;
  for (const sh of Object.keys(o.reviewer)) if (!st.reviewer[sh].size) st.reviewer[sh] = o.reviewer[sh];
  return st;
}

/** remarks and manual Match codes from an earlier workbook (annual or ITC) */
export async function readReconState(baseRd: Reader | null) {
  const remarks = new Map<string, string>();
  const manual: Record<string, Manual> = { Recon_Purchases: new Map(), Recon_Sales: new Map() };
  const keepApart: Record<string, KeepApart> = { Recon_Purchases: new Set(), Recon_Sales: new Set() };
  const rcm = new Set<string>();
  const cat: CatChoices = new Map();
  const reviewer: Record<string, Reviewer> = { Recon_Purchases: new Map(), Recon_Sales: new Map() };
  const L = await layoutOf(baseRd);
  if (baseRd)
    for (const [sh, start, codeCol, remCol, idCol] of [
      ['Recon_Purchases', L.p, 27, 28, 29],
      ['Recon_Sales', 16, 21, 22, 23],
    ] as const) {
      if (!baseRd.has(sh)) continue;
      const co = sh === 'Recon_Purchases' ? L.co : 0;
      const hdrCode = String((await baseRd.get(sh, colLetterOf(codeCol + co) + (sh === 'Recon_Purchases' ? L.ph : 15))).v ?? '');
      if (hdrCode !== 'Match code') continue; // workbook from an older template: no manual matching columns
      const hasCat =
        sh === 'Recon_Purchases' && String((await baseRd.get(sh, colLetterOf(40 + co) + L.ph)).v ?? '') === 'GSTR-9 nature';
      const hasPos = hasCat && String((await baseRd.get(sh, colLetterOf(52 + co) + L.ph)).v ?? '') === 'Correct position';
      for (const r of await readRows(baseRd, sh, start, co)) {
        const id = String(r[idCol - 1] ?? ''),
          code = String(r[codeCol - 1] ?? '')
            .trim()
            .toUpperCase(),
          rem = r[remCol - 1];
        if (!id) continue;
        if (rem) {
          remarks.set(id, String(rem));
          for (const part of id.split(/[~,]/)) if (part) remarks.set(part, String(rem));
        }
        // reviewer note and sign-off: the last two columns of the sheet (added Dec 2026; absent in older workbooks)
        const rc = sh === 'Recon_Purchases' ? 37 : 23;
        if (String(r[rc] ?? '').trim() || String(r[rc + 1] ?? '').trim())
          reviewer[sh].set(id, [String(r[rc] ?? '').trim(), String(r[rc + 1] ?? '').trim()]);
        if (sh === 'Recon_Purchases' && hasCat) {
          // GSTR-9 category: a value that differs from what the Loader suggested (columns AP, AQ) is the user's choice
          const first = id.split('~').find(Boolean) ?? '';
          const t = (i: number) => String(r[i] ?? '').trim();
          const ch: { nature?: string; treatment?: string; position?: string } = {};
          if (t(39) && t(39) !== t(41)) ch.nature = t(39);
          if (t(40) && t(40) !== t(42)) ch.treatment = t(40);
          // correct position (AZ, added Dec 2026; absent in older workpapers): yours when it differs from the suggestion in BA
          if (hasPos && t(51) && t(51) !== t(52)) ch.position = t(51);
          if (first && (ch.nature || ch.treatment || ch.position)) cat.set(first, ch);
        }
        if (sh === 'Recon_Purchases') {
          const em = code === 'URD' || code === 'URDN' ? '' : eligMarkOf(String(r[23] ?? '').trim());
          if (em) for (const part of id.split(/[~,]/)) if (part.startsWith('B|')) rcm.add(`${em}:${part}`);
        }
        if (code === 'X') {
          for (const part of id.split(/[~,]/)) if (part) keepApart[sh].add(part);
        } else if ((code === 'URD' || code === 'URDN') && sh === 'Recon_Purchases') {
          // supplier tagged as unregistered (Dec 2026): the tag is read back from every row of the supplier
          for (const k of urdKeys(String(r[2] ?? ''), String(r[3] ?? ''))) rcm.add(`${code}:${k}`);
        } else if (code === 'RCM' && sh === 'Recon_Purchases') {
          for (const part of id.split(/[~,]/)) if (part.startsWith('B|')) rcm.add(part);
        } else if (code) {
          const g = manual[sh].get(code) ?? { b: new Set<string>(), r: new Set<string>() };
          for (const part of id.split(/[~,]/)) {
            if (part.startsWith('B|')) g.b.add(part);
            else if (part.startsWith('R|')) g.r.add(part);
          }
          manual[sh].set(code, g);
        }
      }
    }
  if (baseRd?.has('Recon_Suppliers')) {
    const rc = String((await baseRd.get('Recon_Suppliers', cs(L, 'K') + (L.s - 1))).v ?? '') === 'Remarks' ? 10 : 11;
    for (const r of await readRows(baseRd, 'Recon_Suppliers', L.s, L.co))
      if (r[0] && r[rc]) remarks.set('S|' + r[0], String(r[rc]));
  }
  return { remarks, manual, keepApart, rcm, reviewer, cat };
}

// ================================================================ monthly mode: ITC reconciliation workbook
/** GSTR9_Bridge (B2 layout): row of the first of the twelve month rows */
export const BRIDGE_MONTH_ROW = 52;
/** Rule42 (B2 layout): row of the first of the twelve month rows of section A */
export const RULE42_MONTH_ROW = 9;
/** ITC_Summary (B2 layout): row of the first of the twelve month rows; C6 head shown, C7 interest rate, C8 interest runs up to */
export const SUMMARY_MONTH_ROW = 42;
/** the twelve months of an FY as MM/YYYY, April first */
export const bridgeMonths = (fy: string) =>
  [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => `${String(m).padStart(2, '0')}/${m >= 4 ? fy.slice(0, 4) : +fy.slice(0, 4) + 1}`,
  );
export interface ItcResult {
  bytes: Uint8Array;
  warns: Warn[];
  recon?: any;
  periods: string[];
  position: Record<string, number[]>;
}
export async function buildItc(
  template: Uint8Array,
  files: InFile[],
  fy: string,
  extra: { legalName?: string; gstin?: string; purchases?: any[][] } & ReconExtra,
): Promise<ItcResult> {
  const warns: Warn[] = [];
  const py = fyShift(fy, -1),
    ny = fyShift(fy, 1);
  const base = files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook');
  const baseRd = base ? await Reader.open(base.bytes!) : null;
  // the workbook is written in the B2 layout; a base saved in the original layout is only read (its figures, codes and
  // remarks come across) and the sheets are written afresh on the template
  const baseL = await layoutOf(baseRd);
  const L = B2;
  const wb = await Workbook.open(baseL === B2 && base ? base.bytes! : template);
  const gstins = new Set(files.filter(f => f.gstin).map(f => f.gstin));
  if (gstins.size > 1)
    warns.push({ level: 'error', file: '', msg: `Files belong to different GSTINs: ${[...gstins].join(', ')}` });
  // 2B
  const b2 = files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json }));
  let raw2b: any[][];
  let periods: string[];
  if (b2.length) {
    await step('Reading GSTR-2B…', 0.2);
    const r = process2b(b2, fy, py, ny, warns);
    raw2b = r.rows.map(row);
    periods = [...r.periods].sort((a, b) => (a.slice(2) + a.slice(0, 2)).localeCompare(b.slice(2) + b.slice(0, 2)));
    await wb.writeRows('RAW_2B', 6, raw2b);
  } else {
    raw2b = baseRd ? await readRows(baseRd, 'RAW_2B', 6) : [];
    periods = [...new Set(raw2b.map(r => String(r[8] ?? '')).filter(Boolean))].sort((a, b) =>
      (a.slice(2) + a.slice(0, 2)).localeCompare(b.slice(2) + b.slice(0, 2)),
    );
    if (baseL !== B2 && raw2b.length) await wb.writeRows('RAW_2B', 6, raw2b, true); // the base is only read: carry its 2B across
  }
  // GSTR-3B (Table 4, for the GSTR-9 category check on GSTR9_Bridge) and the months of the year on that sheet
  const tb = files.filter(f => f.kind === 'GSTR-3B' && f.threeB);
  if (wb.has('RAW_3B') && tb.length) {
    const seen = new Set<string>(),
      rows3b: any[][] = [];
    for (const f of tb) {
      const t = f.threeB!;
      for (const p of t.problems) warns.push({ level: 'warn', file: f.name, msg: p });
      if (fyOfPeriod(t.period) !== fy || seen.has(t.period)) continue;
      seen.add(t.period);
      rows3b.push(...t.rows.map(row));
    }
    await wb.writeRows('RAW_3B', 6, rows3b, true);
    const miss = bridgeMonths(fy).filter(m => !seen.has(m.slice(0, 2) + m.slice(3)));
    if (miss.length)
      warns.push({
        level: 'info',
        file: '',
        msg: `GSTR-3B not loaded for ${miss.join(', ')}: the GSTR-3B check on GSTR9_Bridge is incomplete for those months`,
      });
  } else if (wb.has('RAW_3B') && !baseRd?.has('RAW_3B'))
    warns.push({
      level: 'info',
      file: '',
      msg: 'No GSTR-3B loaded: the GSTR-3B check on GSTR9_Bridge stays empty (drop the GSTR-3B PDFs of the year to fill it)',
    });
  if (wb.has('GSTR9_Bridge')) {
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cells: Record<string, V> = {};
    bridgeMonths(fy).forEach((m, i) => {
      cells[`B${BRIDGE_MONTH_ROW + i}`] = `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
      cells[`C${BRIDGE_MONTH_ROW + i}`] = m;
    });
    await wb.setCells('GSTR9_Bridge', cells);
  }
  if (wb.has('ITC_Summary')) {
    // month labels; the head, interest rate and date you set carry over from the saved workpaper (default: 18% to 31 March after the year)
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cells: Record<string, V> = {};
    bridgeMonths(fy).forEach((m, i) => {
      cells[`B${SUMMARY_MONTH_ROW + i}`] = `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
      cells[`C${SUMMARY_MONTH_ROW + i}`] = m;
    });
    const old = async (ref: string) =>
      baseRd?.has('ITC_Summary') && (await layoutOf(baseRd)) === B2 ? (await baseRd.get('ITC_Summary', ref)).v : undefined;
    const head = await old('C6'),
      rate = await old('C7'),
      asof = await old('C8');
    cells.C6 = typeof head === 'string' && head ? head : 'All';
    cells.C7 = typeof rate === 'number' && rate > 0 ? rate : 0.18;
    // Excel date serial of 31 March after the year (days since 1899-12-30)
    cells.C8 =
      typeof asof === 'number' && asof > 40000
        ? asof
        : Math.round((Date.UTC(+fy.slice(0, 4) + 1, 2, 31) - Date.UTC(1899, 11, 30)) / 86400000);
    await wb.setCells('ITC_Summary', cells);
  }
  if (wb.has('Rule42')) {
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cells: Record<string, V> = {};
    bridgeMonths(fy).forEach((m, i) => {
      cells[`B${RULE42_MONTH_ROW + i}`] = `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
      cells[`C${RULE42_MONTH_ROW + i}`] = m;
    });
    await wb.setCells('Rule42', cells);
  }
  if (wb.has('Reversals') && extra.reversals) {
    // Reversals sheet (B2 layout): rows 8..107, B month, C rule, D narration, E..H CGST, SGST, IGST, cess
    const cells: Record<string, V> = {};
    for (let i = 0; i < 100; i++) {
      const l = extra.reversals[i],
        r = 8 + i;
      cells[`B${r}`] = l?.period ?? null;
      cells[`C${r}`] = l?.rule ?? null;
      cells[`D${r}`] = l?.narration || null;
      ['E', 'F', 'G', 'H'].forEach((c, k) => (cells[`${c}${r}`] = l && l.amt[k] ? l.amt[k] : null));
    }
    if (extra.reversals.length > 100)
      warns.push({ level: 'warn', file: 'Reversals', msg: 'More than 100 reversal lines: only the first 100 were written' });
    await wb.setCells('Reversals', cells);
  }
  // books
  const bookRows = extra.purchases ?? (baseRd ? await readRows(baseRd, 'Books_Purchase', baseL.b, baseL.co) : []);
  if (extra.purchases || (baseL !== B2 && bookRows.length)) await wb.fillTable('Books_Purchase', L.b, bookRows, 18, L.co);
  const bp = bookRows.filter(r => r && [12, 13, 14, 15, 16].some(i => typeof r[i] === 'number' && r[i] !== 0));
  if (!raw2b.length) warns.push({ level: 'error', file: '', msg: 'No GSTR-2B loaded' });
  if (!bp.length) warns.push({ level: 'error', file: '', msg: 'No purchase register loaded' });
  const position: Record<string, number[]> = {};
  let recon: any;
  if (raw2b.length && bp.length) {
    const { remarks, manual, keepApart, rcm, reviewer, cat } = await readReconState(baseRd);
    const notes: string[] = [];
    const mo = extra.match ?? DEFAULT_MATCH,
      dp = extra.decisions?.purchases;
    await step('Matching purchases with GSTR-2B…', 0.45);
    const pr = reconPurchases(
      bp,
      raw2b,
      fy,
      ny,
      remarks,
      dp?.manual ?? manual.Recon_Purchases,
      notes,
      mo,
      dp?.keepApart ?? keepApart.Recon_Purchases,
      dp?.rcm ?? rcm,
      dp?.cat ?? cat,
      extra.keywords,
    );
    await wb.setCells('Recon_Purchases', { [L.note]: `Tax = CGST + SGST + IGST + cess. ${describeMatch(mo)}` });
    notes.forEach(m => warns.push({ level: 'warn', file: 'Recon_Purchases', msg: m }));
    await wb.writeRows('Recon_Purchases', L.p, withHelpers(pr.rows, L, reviewer.Recon_Purchases), true, L.co);
    await wb.setCells('Recon_Purchases', helperHeaderCells(L));
    await wb.writeRows('Recon_Suppliers', L.s, supplierRows(pr.supRows, mo.tol, L), true, L.co);
    recon = pr.stats;
    // ITC position by head (CGST, SGST, IGST, Cess)
    const H = [0, 1, 2, 3],
      B = (r: any[], i: number) => +r[9 + i] || 0,
      R = (r: any[], i: number) => +r[14 + i] || 0;
    const sum = (f: (r: any[]) => boolean, v: (r: any[], i: number) => number) =>
      H.map(i => r2(pr.rows.filter(f).reduce((a, r) => a + v(r, i), 0)));
    const has2b = (r: any[]) => r[5] !== '' && r[5] !== null && r[22] !== 'N';
    position.available = sum(has2b, R);
    position.books = sum(r => r[4] !== '' && r[4] !== null && !String(r[0]).startsWith('Not compared'), B);
    position.claimable = sum(
      r => String(r[0]).startsWith('Matched') && r[22] !== 'N',
      (r, i) => Math.min(B(r, i), R(r, i)),
    );
    position.booksOnly = sum(r => r[0] === 'In books, not in 2B', B);
    position.twoBOnly = sum(r => r[0] === 'In 2B, not in books', R);
    position.valueDiff = sum(
      r => r[0] === 'Matched - value difference',
      (r, i) => B(r, i) - R(r, i),
    );
    // the Summary amounts are formulas over Recon_Purchases (position[] is the same figure, for the Loader's own display)
    await wb.setCells('Summary', summaryCells(L));
    // month-wise: 2B side by 2B period, books side by invoice date
    const tx = (r: any[], o: number) => [0, 1, 2, 3].reduce((a, i) => a + (+r[o + i] || 0), 0);
    const per = (p: string) => p.replace('/', '');
    const mm = new Map<string, number[]>();
    const bump = (k: string, j: number, v: number) => {
      if (!k) return;
      const a = mm.get(k) ?? [0, 0, 0, 0, 0];
      a[j] += v;
      mm.set(k, a);
    };
    for (const r of pr.rows) {
      const st = String(r[0]);
      if (st.startsWith('Not compared')) continue;
      const p2 = per(String(r[20] ?? ''));
      const dB = String(r[6] ?? ''),
        mB = /^\d{2}-\d{2}-\d{4}$/.test(dB) ? dB.slice(3, 5) + dB.slice(6) : '';
      if (r[5] && r[22] !== 'N') bump(p2, 0, tx(r, 14));
      if (st.startsWith('Matched') && r[22] !== 'N')
        bump(
          p2,
          1,
          [0, 1, 2, 3].reduce((a, i) => a + Math.min(+r[9 + i] || 0, +r[14 + i] || 0), 0),
        );
      if (st === 'In 2B, not in books') bump(p2, 2, tx(r, 14));
      if (r[4]) bump(mB, 3, tx(r, 9));
      if (st === 'In books, not in 2B') bump(mB, 4, tx(r, 9));
    }
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const keys = [...mm.keys()].sort((a, b) => (a.slice(2) + a.slice(0, 2)).localeCompare(b.slice(2) + b.slice(0, 2)));
    if (wb.has('Month_wise')) {
      await wb.writeRows(
        'Month_wise',
        L.m,
        monthRows(keys, k => `${MN[+k.slice(0, 2) - 1]} ${k.slice(2)}`, L),
        true,
        L.co,
      );
      await wb.setCells('Month_wise', { [L.periodHdr]: 'Period (used by the formulas)' });
    }
  }
  const fmtP = (p: string) => `${p.slice(0, 2)}/${p.slice(2)}`;
  const legal = extra.legalName || (baseRd ? String((await baseRd.get('Summary', `C${4 + baseL.sr}`)).v ?? '') : '');
  const S = (n: number) => `C${n + L.sr}`;
  await wb.setCells('Summary', {
    [S(4)]: legal || null,
    [S(5)]: extra.gstin || [...gstins][0] || (baseRd ? String((await baseRd.get('Summary', `C${5 + baseL.sr}`)).v ?? '') : ''),
    [S(6)]: periods.length
      ? periods.length > 3
        ? `${fmtP(periods[0])} to ${fmtP(periods[periods.length - 1])} (${periods.length} months)`
        : periods.map(fmtP).join(', ')
      : '',
    [S(7)]: fy,
    [S(9)]: new Date().toISOString().slice(0, 16).replace('T', ' '),
  });
  await step('Writing the Excel file…', 0.85);
  return { bytes: await wb.save(), warns, recon, periods, position };
}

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
