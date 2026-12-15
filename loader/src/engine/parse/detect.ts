// How sure the tool is about what an uploaded file is, in plain words, for the "Check what you added" panel.
// Pure: no DOM, no storage. Detection itself stays in build.ts / register.ts; this only grades it and says why.
import type { InFile } from '../../types/files';
import { fieldsOf, guessMappingFull, colsOf } from './register';
import type { RegKind } from './register';

export type Confidence = 'high' | 'medium' | 'low';
export interface Assessment {
  /** what the tool read the file as, in the user's words */
  label: string;
  confidence: Confidence;
  /** why, and anything that looks off */
  reasons: string[];
  /** low confidence: the user must confirm or change the type before the file is used */
  needsConfirm: boolean;
  /** columns the tool recognised (tables only) */
  keyCols: string[];
  /** the first rows of the table (tables only) */
  sample: any[][];
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = { high: 'High', medium: 'Medium', low: 'Low: please check' };

const cell = (v: any) => String(v ?? '').trim();
const nonEmpty = (rows: any[][]) => rows.filter(r => (r || []).some(v => cell(v)));

/** first rows of the sheet that holds the data, blanks skipped (kept on the file when it is read, so it is cheap to show) */
export function previewOf(rows: any[][], from = 0, n = 6): any[][] {
  return nonEmpty(rows.slice(from, from + 60))
    .slice(0, n)
    .map(r => r.slice(0, 14));
}

const GL_WORDS = /narration|voucher|vch|particulars|ledger name|gl account|account name|debit|credit/;

export interface RegInfo {
  kind: RegKind;
  why: string;
  header: number;
  rows: any[][];
  /** the user picked the type in the file list */
  userKind?: boolean;
}

/** grade one file. `reg` is the read state of a Register file (sales / purchases chosen, header row, rows) */
export function assess(f: InFile, reg?: RegInfo): Assessment {
  const A = (label: string, confidence: Confidence, reasons: string[], extra: Partial<Assessment> = {}): Assessment => ({
    label,
    confidence,
    reasons,
    needsConfirm: confidence === 'low',
    keyCols: [],
    sample: f.preview ?? [],
    ...extra,
  });
  const fnl = f.name.toLowerCase();
  switch (f.kind) {
    case 'GSTR-1':
      if (f.json?.gstr1a_summary)
        return A('GSTR-1A', f.json.gstr1a_summary.source === 'pdf' ? 'high' : 'medium', [
          f.json.gstr1a_summary.source === 'pdf'
            ? 'the PDF says "FORM GSTR-1A" on its first page. The portal PDF only has the total of each table (not the invoices), so the totals are added to / amend the GSTR-1 of the same month'
            : 'entered by you as table totals; they are added to / amend the GSTR-1 of the same month',
        ]);
      if (f.note === 'GSTR-1A')
        return A('GSTR-1A', 'medium', [
          'the contents are a GSTR-1 style JSON and the file name says GSTR-1A: it adds to / amends the GSTR-1 of the same month and does not replace it. Nothing inside the file tells GSTR-1A from GSTR-1, so check the name',
        ]);
      return A(f.kind, 'high', [`the contents are a ${f.kind} download (found by its fields, not by the file name)`]);
    case 'GSTR-2B':
    case 'GSTR-9 (portal)':
    case 'GSTR-9 8A (portal)':
    case 'GSTR-9C (filed)':
      return A(f.kind, 'high', [`the contents are a ${f.kind} download (found by its fields, not by the file name)`]);
    case 'GSTR-3B':
      return f.gstin && f.period
        ? A('GSTR-3B', 'high', ['the PDF text reads as a GSTR-3B with its GSTIN and period'])
        : A('GSTR-3B', 'low', ['this PDF was taken as a GSTR-3B, but the GSTIN or period could not be read from it']);
    case 'Workbook':
    case 'Revenue workbook':
    case 'Flow workbook':
      return A(f.note || f.kind, 'high', ['a workpaper made by this tool (found by its sheet names)']);
    case 'Portal ledger':
      return A('Portal ledger', 'high', ['the heading says Electronic Cash / Credit Ledger or Liability Register']);
    case 'Books ledger': {
      const fmt = f.books?.format;
      return fmt === 'ledger'
        ? A('GL dump / day book / ledger', 'medium', [
            'read as a single ledger: Date, Particulars, Debit and Credit columns found',
          ])
        : A('GL dump / day book / ledger', 'high', [
            `${fmt === 'tally-dump' ? 'Tally voucher dump' : 'Zoho / ERP general ledger'}: the column set matches`,
          ]);
    }
    case 'Customer list':
      return A('Customer list / ledger master', 'medium', [
        'a name column with a GSTIN or group column, and no dates, invoices or amounts',
      ]);
    case 'Register': {
      if (!reg) return A('Register', 'low', ['not read yet']);
      const label = reg.kind === 'sales' ? 'Sales register' : 'Purchase register';
      const hdr = (reg.rows[reg.header] || []).map((v: any) => cell(v).toLowerCase());
      const hdrTxt = hdr.join(' | ');
      const keyCols = fieldsOf(reg.kind)
        .filter(fd => colsOf(guessMappingFull(reg.rows, reg.header, fieldsOf(reg.kind))[fd.id]).length)
        .map(fd => fd.label);
      const sample = previewOf(reg.rows, reg.header);
      const reasons: string[] = [];
      let low = false;
      if (reg.userKind) return A(label, 'high', ['you chose this type'], { keyCols, sample });
      if (reg.why) reasons.push(reg.why);
      else {
        low = true;
        reasons.push('the file name and headings gave no clear sign: the tool guessed');
      }
      const nameSays = /purch|vendor|supplier|expense|inward|input/.test(fnl)
        ? 'purchases'
        : /sale|outward|revenue|customer/.test(fnl)
          ? 'sales'
          : '';
      if (nameSays && nameSays !== reg.kind) {
        low = true;
        reasons.push(`the file name suggests ${nameSays}, but the headings say ${reg.kind}`);
      }
      if (/ledger|dump|day ?book|\bgl\b|trial|journal/.test(fnl) && !/register/.test(fnl)) {
        low = true;
        reasons.push('the file name says ledger / dump / day book: this may be a GL dump, not a register');
      }
      if (
        /debit/.test(hdrTxt) &&
        /credit/.test(hdrTxt) &&
        GL_WORDS.test(hdrTxt) &&
        !/taxable|invoice (no|value)|gstin/.test(hdrTxt)
      ) {
        low = true;
        reasons.push('it has Debit and Credit columns but no invoice or taxable columns: this looks like a ledger / GL dump');
      }
      if (keyCols.length < 3) {
        low = true;
        reasons.push(`only ${keyCols.length} known column(s) recognised`);
      }
      return A(label, low ? 'low' : nameSays === reg.kind ? 'high' : 'medium', reasons, { keyCols, sample });
    }
    default:
      return A('Not recognised', 'low', [f.note || 'the tool could not tell what this file is']);
  }
}
