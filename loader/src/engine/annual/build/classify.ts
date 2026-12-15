// Reading what the user added: unzip, parse, detect what each file is, and convert a table file to the type the user chose.
// (Moved out of build.ts, which re-exports everything here.)
import { NewerWorkpaperError, readState } from '../../../case/state';
import type { PdfParsed } from '../../../engine/parse/gstr1a';
import JSZip from 'jszip';
import { is1AName, isGstr1 } from '../../parse/gstr1';
import { checkSummary, isOneAPdf, toJson } from '../../parse/gstr1a';
import { is2b } from '../../parse/gstr2b';
import { readTable } from '../../parse/register';
import { previewOf } from '../../parse/detect';
import { LedgerInfo, parseLedgerMaster } from '../../books/glpurchases';
import { parsePortal, portalKindOf } from '../../parse/portalledgers';
import { looksLikeBooks, parseBooks } from '../../parse/flowbooks';
import { parseCustomerList } from '../../sales/customers';
import { PORTAL_LABEL } from '../../ledgers/types';
import { isPortal9, processPortal9 } from '../../parse/portal9';
import { isPortal8A, processPortal8A } from '../../parse/check8a';
import { isGstr9c, processGstr9c } from '../../parse/portal9c';
import { fyOfDate, fyOfPeriod, sha1 } from '../../../lib/util';
import { Reader } from '../../../io/xlsx';
import type { InFile, Kind } from '../../../types/files';

/** expand zips, parse JSON, detect kind. pdfs are parsed by the caller (pdf.js differs in browser / node) */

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
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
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
  parsePdf: (b: Uint8Array, name: string) => Promise<PdfParsed>,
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
      if (isOneAPdf(t)) {
        const sm = t.oneA;
        const bad = checkSummary(sm).filter(c => c.level === 'bad');
        return [
          {
            name,
            kind: 'GSTR-1',
            json: toJson(sm),
            gstin: sm.gstin,
            period: sm.fp,
            fy: fyOfPeriod(sm.fp),
            note: `GSTR-1A${sm.quarterly ? ' (quarter)' : ''}: ${sm.lines.length} line(s) of table totals read from the PDF${bad.length ? ' · ' + bad.length + ' problem(s)' : ''}`,
          },
        ];
      }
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
    if (isGstr9c(j)) {
      const p = processGstr9c(j);
      return [{ name, kind: 'GSTR-9C (filed)', json: j as Record<string, unknown>, gstin: p.gstin, fy: p.fy }];
    }
    if (isPortal8A(j)) {
      const p = processPortal8A(j);
      return [{ name, kind: 'GSTR-9 8A (portal)', json: j, gstin: p.gstin, fy: p.fy }];
    }
    if (isGstr1(j))
      return [
        {
          name,
          kind: 'GSTR-1',
          json: j,
          gstin: j.gstin,
          period: String(j.fp),
          fy: fyOfPeriod(String(j.fp)),
          ...(is1AName(name) || j.gstr1a_summary ? { note: 'GSTR-1A' } : {}),
        },
      ];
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
