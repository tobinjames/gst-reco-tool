// Sales / purchase register import: read any .xlsx / .csv export, map its columns, normalise to Books_Sales / Books_Purchase rows
import { Reader, rc } from '../../io/xlsx';
import { toDate } from '../purchases/recon';
import { clean, fyOfDate, serial, MON3_LOWER, GSTIN_RE } from '../../lib/util';

/** a cell of a register: what the Excel / CSV reader gives (formulas and rich objects are read as empty) */
export type Cell = string | number | boolean | null | undefined;
export type RegKind = 'sales' | 'purchases';
export interface RegSheet {
  name: string;
  rows: Cell[][];
}
export interface FieldDef {
  id: string;
  label: string;
  required?: boolean;
  multi?: boolean;
  syn: string[];
}
/** column mapping: field id → column index, or several column indexes that are summed (Tally columnar registers) */
export type Mapping = Record<string, number | number[]>;
/** the columns a mapping entry points to (always an array; empty when not mapped) */
export const colsOf = (v: number | number[] | undefined | null): number[] =>
  Array.isArray(v) ? v.filter(x => x >= 0) : typeof v === 'number' && v >= 0 ? [v] : [];
export const isMapped = (v: number | number[] | undefined | null) => colsOf(v).length > 0;

export const SALES_FIELDS: FieldDef[] = [
  {
    id: 'date',
    label: 'Invoice date',
    required: true,
    syn: ['invoice date', 'inv date', 'date', 'posting date', 'bill date', 'voucher date', 'document date'],
  },
  {
    id: 'no',
    label: 'Invoice / document no.',
    required: true,
    syn: [
      'invoice number',
      'invoice no',
      'inv no',
      'voucher no',
      'bill no',
      'document no',
      'invoice',
      'voucher number',
      'doc no',
      'number',
    ],
  },
  {
    id: 'party',
    label: 'Customer name',
    syn: ['customer name', 'customer', 'party name', 'party', 'particulars', 'buyer', 'name', 'billing name'],
  },
  {
    id: 'gstin',
    label: 'Customer GSTIN',
    syn: [
      'gstin/uin',
      'customer gstin',
      'gst identification number (gstin)',
      'gstin',
      'gst no',
      'gst number',
      'billing gstin',
      'buyer gstin',
    ],
  },
  { id: 'pos', label: 'Place of supply', syn: ['place of supply', 'pos', 'state'] },
  {
    id: 'stype',
    label: 'Supply type',
    syn: ['supply type', 'gst treatment', 'invoice type', 'gst category', 'type of supply', 'nature'],
  },
  {
    id: 'dtype',
    label: 'Document type (invoice / credit note / debit note)',
    syn: ['document type', 'voucher type', 'doc type', 'transaction type', 'type'],
  },
  { id: 'hsn', label: 'HSN / SAC', syn: ['hsn/sac', 'hsn', 'sac', 'hsn code', 'hsn/sac code'] },
  { id: 'uqc', label: 'UQC / unit', syn: ['uqc', 'unit', 'uom', 'usage unit'] },
  { id: 'qty', label: 'Quantity', syn: ['quantity', 'qty'] },
  { id: 'rate', label: 'GST rate %', syn: ['gst rate', 'tax rate', 'rate', 'item tax %', 'gst %', 'tax %', 'rate of tax'] },
  {
    id: 'taxable',
    multi: true,
    label: 'Taxable value',
    required: true,
    syn: [
      'taxable value',
      'taxable amount',
      'assessable value',
      'item total',
      'subtotal',
      'sub total',
      'net amount',
      'amount before tax',
      'value',
    ],
  },
  { id: 'cgst', multi: true, label: 'CGST', syn: ['cgst', 'central tax', 'central tax amount', 'cgst amount'] },
  {
    id: 'sgst',
    multi: true,
    label: 'SGST / UTGST',
    syn: ['sgst', 'state tax', 'state tax amount', 'sgst amount', 'utgst', 'state/ut tax'],
  },
  { id: 'igst', multi: true, label: 'IGST', syn: ['igst', 'integrated tax', 'integrated tax amount', 'igst amount'] },
  { id: 'cess', multi: true, label: 'Cess', syn: ['cess', 'cess amount', 'compensation cess'] },
  {
    id: 'gross',
    label: 'Gross / invoice total (check only)',
    syn: ['gross total', 'invoice value', 'invoice amount', 'bill amount'],
  },
];
export const PURCHASE_FIELDS: FieldDef[] = [
  {
    id: 'date',
    label: 'Invoice date (supplier)',
    required: true,
    syn: [
      'supplier invoice date',
      'bill date',
      'expense date',
      'invoice date',
      'date',
      'posting date',
      'voucher date',
      'document date',
    ],
  },
  {
    id: 'no',
    label: 'Supplier invoice no.',
    required: true,
    syn: [
      'supplier invoice no',
      'supplier invoice number',
      'bill number',
      'bill no',
      'bill#',
      'invoice number',
      'invoice no',
      'reference no',
      'ref no',
      'supplier ref',
      'voucher no',
    ],
  },
  {
    id: 'party',
    label: 'Supplier name',
    syn: ['supplier name', 'vendor name', 'supplier', 'vendor', 'party name', 'party', 'particulars', 'name'],
  },
  {
    id: 'gstin',
    label: 'Supplier GSTIN',
    syn: ['supplier gstin', 'vendor gstin', 'gstin/uin', 'gst identification number (gstin)', 'gstin', 'gst no', 'gst number'],
  },
  {
    id: 'stype',
    label: 'Supply type (B2B / RCM / import / ISD)',
    syn: ['supply type', 'gst treatment', 'gst category', 'purchase type', 'reverse charge', 'type of supply'],
  },
  {
    id: 'dtype',
    label: 'Document type (purchase / debit note / return)',
    syn: ['document type', 'voucher type', 'vch type', 'doc type', 'transaction type', 'type'],
  },
  {
    id: 'itctype',
    label: 'ITC type (inputs / capital goods / services)',
    syn: ['itc type', 'eligibility for itc', 'itc eligibility', 'input type', 'nature of expense'],
  },
  {
    id: 'status',
    label: 'ITC status (availed / not availed / ineligible)',
    syn: ['itc status', 'itc availed', 'itc claimed', 'eligible'],
  },
  {
    id: 'claimfy',
    label: 'ITC claimed in (FY / period / date)',
    syn: ['itc claimed in', 'claimed in', 'itc period', 'claim period', 'gstr-3b period', 'return period'],
  },
  { id: 'hsn', label: 'HSN / SAC', syn: ['hsn/sac', 'hsn', 'sac', 'hsn code'] },
  { id: 'uqc', label: 'UQC / unit', syn: ['uqc', 'unit', 'uom', 'usage unit'] },
  { id: 'qty', label: 'Quantity', syn: ['quantity', 'qty'] },
  { id: 'rate', label: 'GST rate %', syn: ['gst rate', 'tax rate', 'rate', 'item tax %', 'gst %', 'tax %'] },
  {
    id: 'taxable',
    multi: true,
    label: 'Taxable value',
    required: true,
    syn: ['taxable value', 'taxable amount', 'assessable value', 'item total', 'subtotal', 'sub total', 'net amount', 'value'],
  },
  { id: 'cgst', multi: true, label: 'CGST', syn: ['cgst', 'central tax', 'central tax amount', 'cgst amount'] },
  {
    id: 'sgst',
    multi: true,
    label: 'SGST / UTGST',
    syn: ['sgst', 'state tax', 'state tax amount', 'sgst amount', 'utgst', 'state/ut tax'],
  },
  { id: 'igst', multi: true, label: 'IGST', syn: ['igst', 'integrated tax', 'integrated tax amount', 'igst amount'] },
  { id: 'cess', multi: true, label: 'Cess', syn: ['cess', 'cess amount', 'compensation cess'] },
  {
    id: 'gross',
    label: 'Gross / invoice total (check only)',
    syn: ['gross total', 'invoice value', 'invoice amount', 'bill amount'],
  },
];

/** read every sheet of an .xlsx, or a .csv */
export const fieldsOf = (k: RegKind): FieldDef[] => (k === 'sales' ? SALES_FIELDS : PURCHASE_FIELDS);

/** words in a file name / headings that point to a sales or a purchase register, with a plain reason for the user */
const KIND_HINTS: { kind: RegKind; re: RegExp; w: number; why: string }[] = [
  { kind: 'purchases', re: /supplier|vendor/, w: 3, why: 'headings mention Supplier / Vendor' },
  { kind: 'purchases', re: /\bbill\b|bill#|bill number/, w: 2, why: 'headings mention Bill' },
  { kind: 'purchases', re: /itc|eligib|input tax|reverse charge|rcm/, w: 2, why: 'headings mention ITC / reverse charge' },
  { kind: 'purchases', re: /purchase/, w: 2, why: 'headings mention Purchase' },
  { kind: 'sales', re: /customer|buyer|bill to|ship to/, w: 3, why: 'headings mention Customer' },
  { kind: 'sales', re: /\birn\b|e-?invoice|ack no|eway|e-way/, w: 2, why: 'headings mention IRN / e-invoice' },
  { kind: 'sales', re: /\bsales?\b|revenue|output/, w: 2, why: 'headings mention Sales' },
];
/** sales or purchases from the file name and the headings of a sheet; `why` says what decided it ('' when it is only a guess) */
export function guessRegKind(fileName: string, headerText: string): { kind: RegKind; why: string } {
  const score = { sales: 0, purchases: 0 };
  const reasons = { sales: [] as string[], purchases: [] as string[] };
  const h = headerText.toLowerCase();
  for (const x of KIND_HINTS) {
    if (x.re.test(h)) {
      score[x.kind] += x.w;
      reasons[x.kind].push(x.why);
    }
  }
  const fn = fileName.toLowerCase();
  if (/purch|bill|vendor|supplier|expense|inward|input/.test(fn)) {
    score.purchases += 2;
    reasons.purchases.push('file name suggests purchases');
  }
  if (/sale|sales|outward|revenue|customer|invoice/.test(fn)) {
    score.sales += 2;
    reasons.sales.push('file name suggests sales');
  }
  // a Customer column next to bills is a billable expense, not a sale (Zoho expenses): vendor / bill words win only when no customer column
  if (score.purchases === score.sales) return { kind: 'sales', why: '' };
  const kind: RegKind = score.purchases > score.sales ? 'purchases' : 'sales';
  return { kind, why: reasons[kind][0] };
}

/** Which sheet of a register file to use, its header row, and whether it is sales or purchases (from the file name and headers) */
export function pickRegister(
  fileName: string,
  sheets: RegSheet[],
): { sheet: number; header: number; kind: RegKind; why: string } {
  let best = 0,
    bestScore = -1;
  const first: RegKind = /purch|bill|vendor|supplier|expense|inward/i.test(fileName) ? 'purchases' : 'sales';
  sheets.forEach((sh, i) => {
    const h = detectHeader(sh.rows, fieldsOf(first));
    const sc = Object.keys(guessMappingFull(sh.rows, h, fieldsOf(first))).length;
    if (sc > bestScore) {
      bestScore = sc;
      best = i;
    }
  });
  const rows = sheets[best].rows;
  const hdr0 = detectHeader(rows, fieldsOf(first));
  const hdrTxt = (rows[hdr0] || []).join(' ').toLowerCase();
  // vendor / supplier headings mean purchases even when a Customer column is there (Zoho expenses have one for billable items)
  let { kind, why } = guessRegKind(fileName, hdrTxt);
  if (/supplier|vendor/.test(hdrTxt) || (/\bbill\b|bill#|bill number/.test(hdrTxt) && !/customer/.test(hdrTxt))) {
    kind = 'purchases';
    why = why || 'headings mention Supplier / Bill';
  }
  const header = kind === first ? hdr0 : detectHeader(rows, fieldsOf(kind));
  return { sheet: best, header, kind, why };
}

export async function readTable(name: string, bytes: Uint8Array): Promise<RegSheet[]> {
  if (name.toLowerCase().endsWith('.csv')) {
    const text = new TextDecoder().decode(bytes).replace(/^﻿/, '');
    const rows: string[][] = [];
    let row: string[] = [],
      f = '',
      q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            f += '"';
            i++;
          } else q = false;
        } else f += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') {
        row.push(f);
        f = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(f);
        rows.push(row);
        row = [];
        f = '';
      } else f += ch;
    }
    if (f || row.length) {
      row.push(f);
      rows.push(row);
    }
    return [
      {
        name: 'CSV',
        // numbers become numbers, except codes with leading zeros (invoice no. 000123 stays text)
        rows: rows.map(r =>
          r.map(v => (v !== '' && /^-?[\d,]+(\.\d+)?$/.test(v.trim()) && !/^-?0\d/.test(v.trim()) ? +v.replace(/,/g, '') : v)),
        ),
      },
    ];
  }
  const rd = await Reader.open(bytes);
  const out: RegSheet[] = [];
  for (const sn of rd.sheetNames()) {
    const map = await rd.sheet(sn);
    const rows: Cell[][] = [];
    for (const [ref, c] of map) {
      const [r, col] = rc(ref);
      (rows[r - 1] ||= [])[col - 1] = (c.v && typeof c.v === 'object' ? null : c.v) as Cell;
    }
    const dense = Array.from(rows, r => (r ? Array.from(r, v => v ?? null) : []));
    if (dense.some(r => r.some(v => v !== null && v !== ''))) out.push({ name: sn, rows: dense });
  }
  return out;
}

/** header row = the row (within the first 40) that matches the most field synonyms */
export function detectHeader(rows: Cell[][], fields: FieldDef[]) {
  let best = 0,
    bestScore = -1;
  for (let i = 0; i < Math.min(40, rows.length); i++) {
    const cells = (rows[i] || []).map(clean).filter(Boolean);
    const score = cells.filter(c =>
      fields.some(f => f.syn.some(s => c === s || c.startsWith(s + ' ') || c.endsWith(' ' + s))),
    ).length;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}
export function guessMapping(headers: Cell[], fields: FieldDef[]): Record<string, number> {
  const H = headers.map(clean);
  const map: Record<string, number> = {},
    used = new Set<number>();
  for (const pass of [0, 1, 2])
    for (const f of fields) {
      if (map[f.id] !== undefined) continue;
      for (const s of f.syn) {
        const i = H.findIndex(
          (h, j) => !used.has(j) && h && (pass === 0 ? h === s : pass === 1 ? h.startsWith(s) || h.endsWith(s) : h.includes(s)),
        );
        if (i >= 0) {
          map[f.id] = i;
          used.add(i);
          break;
        }
      }
    }
  return map;
}

// ---- Tally columnar registers: one column per ledger (Purchase @ 18%, Freight Inward, Input CGST @ 9%, Input SGST @ 9% ...)
const TAX_HEAD: [string, RegExp][] = [
  ['cgst', /\b(cgst|central tax)\b/],
  ['sgst', /\b(sgst|utgst|state tax|state\/ut tax)\b/],
  ['igst', /\b(igst|integrated tax)\b/],
  ['cess', /\bcess\b/],
];
/** a column that holds a rate, not an amount ("CGST %", "CGST Rate") */
const RATE_COL = /\brate\b|percent|^%|%$/;
/** ledger names that are value, not tax (purchase / sales / expense ledgers in a columnar export) */
const VALUE_LEDGER =
  /purchase|sales?\b|expense|freight|carriage|cartage|transport|packing|labour|job ?work|repair|maintenance|rent|professional|consult|service|import|material|stores|spares|consumable|fees|charges|commission|advertis|insurance|hire|works contract|interstate|inter-state|local|exempt|nil rated|zero rated/;
/** columns that must never be added to taxable or tax (totals, round-off, TDS, discounts, identifiers) */
const NOT_VALUE =
  /gross|total|round|tds|tcs|discount|balance|narration|gstin|invoice|voucher|date|\bno\b|number|particulars|party|supplier|customer|address|state|place|type|hsn|sac|qty|quantity|uqc|unit|rate|%/;
export function taxHeadOf(h: unknown): string | null {
  const c = clean(h);
  if (!c || (RATE_COL.test(c) && !/@/.test(c))) return null;
  for (const [id, re] of TAX_HEAD) if (re.test(c)) return id;
  return null;
}
/** true when a column holds amounts in the rows below the header */
function numericCol(rows: Cell[][], header: number, j: number) {
  let n = 0,
    num = 0;
  for (const r of rows.slice(header + 1, header + 200)) {
    const v = r?.[j];
    if (v === null || v === undefined || v === '') continue;
    n++;
    if (typeof v === 'number' || /^\(?-?[\d,]+(\.\d+)?\)?( ?(dr|cr))?$/i.test(String(v).trim())) num++;
  }
  return n > 0 && num / n >= 0.9;
}
/** Tally columnar register? (several ledger columns for one tax head, or tax-ledger columns but no "taxable value" column) */
export function looksColumnar(headers: Cell[]) {
  const heads = headers.map(taxHeadOf).filter(Boolean) as string[];
  const dup = new Set(heads).size < heads.length;
  const hasTaxable = headers.map(clean).some(h => /^(taxable|assessable)/.test(h));
  const ledgerish = headers.map(clean).some(h => /@ ?\d/.test(h) || /^input |^output /.test(h));
  return !hasTaxable && (dup || ledgerish);
}
/** single-column guess plus, for columnar registers, every ledger column summed into taxable and each tax head */
export function guessMappingFull(rows: Cell[][], header: number, fields: FieldDef[]): Mapping {
  const hdr = rows[header] || [];
  const map: Mapping = guessMapping(hdr, fields);
  if (!looksColumnar(hdr)) return map;
  const single = new Set(
    Object.entries(map)
      .filter(([k]) => !fields.find(f => f.id === k)?.multi)
      .map(([, v]) => v as number),
  );
  const tax: Record<string, number[]> = { cgst: [], sgst: [], igst: [], cess: [] },
    val: number[] = [];
  hdr.forEach((h, j) => {
    if (single.has(j) || !numericCol(rows, header, j)) return;
    const head = taxHeadOf(h);
    if (head) {
      tax[head].push(j);
      return;
    }
    const c = clean(h);
    if (
      c &&
      VALUE_LEDGER.test(c) &&
      !NOT_VALUE.test(c.replace(/@ ?[\d.]+ ?%?/g, '').replace(/\b(purchases?|sales?|local|interstate|inter-state)\b/g, ''))
    )
      val.push(j);
  });
  for (const id of ['cgst', 'sgst', 'igst', 'cess']) if (tax[id].length) map[id] = tax[id];
  if (val.length) map.taxable = val;
  return map;
}
/** amount columns (numeric, below the header) that no field uses: in a columnar register these are usually a missed ledger */
export function unusedAmountCols(rows: Cell[][], header: number, map: Mapping): number[] {
  const used = new Set(Object.values(map).flatMap(colsOf));
  const hdr = rows[header] || [];
  return hdr
    .map((_, j) => j)
    .filter(
      j =>
        !used.has(j) &&
        numericCol(rows, header, j) &&
        !/date|\bdt\b|\bno\b|number|voucher|gstin|hsn|sac|qty|quantity|rate|round|\btds\b|\btcs\b|gross|balance|^%|%$/.test(
          clean(hdr[j]),
        ) &&
        !rows.slice(header + 1, header + 200).every(r => r?.[j] && typeof r[j] === 'number' && r[j] > 20000 && r[j] < 80000),
    );
}

export interface RegDefaults {
  noGstinZeroTax: string;
  itcType: string;
  status: string;
  claimFy: string;
  purNoGstin: string;
}
const amt = (v: unknown) => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  let s = String(v).trim();
  const neg = /^\(.*\)$/.test(s) || /\bcr\b/i.test(s);
  s = s.replace(/[^\d.-]/g, '');
  const x = parseFloat(s) || 0;
  return neg ? -Math.abs(x) : x;
};
// GSTN REGEX_1 (normal, composition, ISD): the 14th character is usually Z, but GSTN also allows 1-9 and A-J
/** day/month order of a date column written as text: 'mdy' only when some second part is above 12 and no first part is */
export function dateOrder(values: Cell[]): 'dmy' | 'mdy' {
  let dFirst = false,
    mFirst = false;
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
    if (!m) continue;
    if (+m[1] > 12) dFirst = true;
    if (+m[2] > 12) mFirst = true;
  }
  return mFirst && !dFirst ? 'mdy' : 'dmy';
}
export function parseDate(v: unknown, order: 'dmy' | 'mdy' = 'dmy'): string {
  if (typeof v === 'string' && order === 'mdy') {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
    if (m) v = `${m[2]}-${m[1]}-${m[3]}`;
  }
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ,]*(\d{2,4})$/);
    if (m) {
      const mi = MON3_LOWER.indexOf(m[2].toLowerCase());
      const y = m[3].length === 2 ? '20' + m[3] : m[3];
      if (mi >= 0) return `${m[1].padStart(2, '0')}-${String(mi + 1).padStart(2, '0')}-${y}`;
    }
    const m2 = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
    if (m2) return `${m2[1].padStart(2, '0')}-${m2[2].padStart(2, '0')}-20${m2[3]}`;
  }
  return toDate(v);
}
/** dd-mm-yyyy → Excel serial (so Books sheets get real dates) */

/** the Supply Type codes of Books_Sales */
export const SALES_TYPE_CODES = [
  'B2B',
  'B2C',
  'EXP-WP',
  'EXP-WOP',
  'SEZ-WP',
  'SEZ-WOP',
  'DEEMED',
  'ADVANCE',
  'RCM-SUPPLY',
  'ECO-9(5)',
  'EXEMPT',
  'NIL',
  'NON-GST',
];
function salesType(raw: string, gstin: string, pos: string, tax: number, dflt: string) {
  const s = raw.toLowerCase();
  const codes = SALES_TYPE_CODES;
  if (codes.includes(raw.toUpperCase())) return raw.toUpperCase();
  if (s) {
    if (s.includes('export') || s.includes('overseas')) return tax ? 'EXP-WP' : 'EXP-WOP';
    if (s.includes('sez')) return tax ? 'SEZ-WP' : 'SEZ-WOP';
    if (s.includes('deemed')) return 'DEEMED';
    if (s.includes('exempt')) return 'EXEMPT';
    if (s.includes('nil')) return 'NIL';
    if (s.includes('non') && s.includes('gst')) return 'NON-GST';
    if (s.includes('reverse')) return 'RCM-SUPPLY';
    if (s.includes('unreg') || s.includes('consumer') || s.includes('b2c')) return 'B2C';
    if (s.includes('regist') || s.includes('b2b') || s.includes('business')) return 'B2B';
  }
  if (GSTIN_RE.test(gstin)) return 'B2B';
  if (/^(96|97)\b|other country|foreign/i.test(pos)) return tax ? 'EXP-WP' : 'EXP-WOP';
  return tax ? 'B2C' : dflt;
}
function purchaseType(raw: string, gstin: string, tax: number, dflt: string) {
  const s = raw.toLowerCase();
  const codes = ['B2B', 'RCM-REG', 'RCM-UNREG', 'IMPG', 'IMPG-SEZ', 'IMPS', 'SEZ-SERVICES', 'ISD'];
  if (codes.includes(raw.toUpperCase())) return raw.toUpperCase();
  const reg = GSTIN_RE.test(gstin);
  if (s) {
    if (s.includes('import') && (s.includes('service') || s.includes('overseas'))) return 'IMPS';
    if (s.includes('import') || s.includes('boe')) return s.includes('sez') ? 'IMPG-SEZ' : 'IMPG';
    if (s.includes('isd')) return 'ISD';
    if (s.includes('sez')) return 'SEZ-SERVICES';
    if (s.includes('reverse') || s.includes('rcm') || s === 'yes' || s === 'y') return reg ? 'RCM-REG' : 'RCM-UNREG';
  }
  return reg ? 'B2B' : tax ? dflt : dflt;
}

export interface Normalised {
  rows: Cell[][];
  stats: {
    lines: number;
    docs: number;
    skipped: number;
    /** rows kept with a made-up invoice no. because the register had none */
    noNumber?: number;
    badDates: number;
    outsideFy: number;
    credit: number;
    grossOff: number;
    grossOffEg: string[];
    /** how text dates were read */
    dateFmt?: 'dmy' | 'mdy';
  };
}
export function normalise(
  kind: RegKind,
  rows: Cell[][],
  headerRow: number,
  map: Mapping,
  d: RegDefaults,
  fy: string,
): Normalised {
  const get = (r: Cell[], id: string) => {
    const c = colsOf(map[id]);
    return c.length ? r[c[0]] : null;
  };
  /** amount field: sum of every mapped column (one column for ordinary registers, several ledger columns for Tally columnar) */
  const sum = (r: Cell[], id: string) => colsOf(map[id]).reduce((a, j) => a + amt(r[j]), 0);
  // round-off (signed), TDS (deducted from the party) and TCS (added) columns are allowed for in the gross-total check
  const adjCol = (re: RegExp) =>
    (rows[headerRow] || []).map((h, j) => (re.test(clean(h)) ? j : -1)).filter(j => j >= 0 && !colsOf(map.gross).includes(j));
  const roundCols = adjCol(/round/),
    tdsCols = adjCol(/\btds\b/),
    tcsCols = adjCol(/\btcs\b/);
  const out: Cell[][] = [];
  const docs = new Set<string>();
  const st: Normalised['stats'] = {
    lines: 0,
    docs: 0,
    skipped: 0,
    badDates: 0,
    outsideFy: 0,
    credit: 0,
    grossOff: 0,
    grossOffEg: [] as string[],
  };
  const dateCol = colsOf(map.date)[0];
  st.dateFmt = dateCol === undefined ? 'dmy' : dateOrder(rows.slice(headerRow + 1).map(r => r?.[dateCol]));
  for (const r of rows.slice(headerRow + 1)) {
    if (!r) continue;
    let no = String(get(r, 'no') ?? '').trim();
    let tx = sum(r, 'taxable'),
      c = sum(r, 'cgst'),
      s = sum(r, 'sgst'),
      i = sum(r, 'igst'),
      cs = sum(r, 'cess');
    [tx, c, s, i, cs] = [tx, c, s, i, cs].map(x => Math.round(x * 100) / 100);
    // a row with amounts, a date and a party but no invoice no. is still a document (suppliers and ERPs let it be left blank):
    // it gets a made-up number from its date and party (the lines of one such bill share it), and is counted so it can be flagged
    if (!no && (tx || c || s || i || cs)) {
      const d0 = String(get(r, 'date') ?? '').trim(),
        p0 = String(get(r, 'party') ?? '').trim();
      if (d0 && p0) {
        no = `NO-NUMBER ${parseDate(d0, st.dateFmt)} ${p0}`.slice(0, 60);
        st.noNumber = (st.noNumber ?? 0) + 1;
      }
    }
    if (!no || (!tx && !c && !s && !i && !cs)) {
      if (no || tx) st.skipped++;
      continue;
    }
    if (/^(total|grand total|sub ?total)/i.test(no)) {
      st.skipped++;
      continue;
    }
    if (isMapped(map.gross)) {
      const g = amt(get(r, 'gross')),
        ro =
          roundCols.reduce((a, j) => a + amt(r[j]), 0) -
          tdsCols.reduce((a, j) => a + Math.abs(amt(r[j])), 0) +
          tcsCols.reduce((a, j) => a + Math.abs(amt(r[j])), 0);
      if (g && Math.abs(Math.abs(g) - Math.abs(tx + c + s + i + cs + ro)) > 1) {
        st.grossOff++;
        if (st.grossOffEg.length < 3) st.grossOffEg.push(no);
      }
    }
    const date = parseDate(get(r, 'date'), st.dateFmt);
    if (!/^\d{2}-\d{2}-\d{4}$/.test(date)) st.badDates++;
    else if (fyOfDate(date) !== fy) st.outsideFy++;
    const rawDt = String(get(r, 'dtype') ?? '').toLowerCase();
    let dt =
      rawDt.includes('credit') || rawDt === 'cn' || rawDt.includes('return')
        ? 'CN'
        : rawDt.includes('debit') || rawDt === 'dn'
          ? 'DN'
          : 'INV';
    if (dt === 'INV' && tx < 0) dt = 'CN';
    // purchases: a debit note / purchase return / vendor credit in the buyer's books reduces ITC (supplier's credit
    // note in 2B), so it is kept negative; Books_Purchase has no document-type column, the sign carries it
    const purNote =
      kind === 'purchases' && (dt !== 'INV' || /vendor credit|purchase return|rejection/.test(rawDt) || tx + c + s + i + cs < 0);
    if (dt === 'CN' || purNote) st.credit++;
    [tx, c, s, i, cs] = [tx, c, s, i, cs].map(Math.abs);
    if (purNote) [tx, c, s, i, cs] = [tx, c, s, i, cs].map(x => (x ? -x : 0));
    const gstin = String(get(r, 'gstin') ?? '')
      .trim()
      .toUpperCase();
    const tax = c + s + i + cs;
    const rate = get(r, 'rate');
    const rateN =
      rate === null || rate === ''
        ? tx
          ? Math.round((tax / tx) * 1000) / 10
          : null
        : amt(rate) < 1 && amt(rate) > 0
          ? amt(rate) * 100
          : amt(rate);
    const ds = serial(date) ?? date;
    if (kind === 'sales') {
      const stype = salesType(String(get(r, 'stype') ?? ''), gstin, String(get(r, 'pos') ?? ''), tax, d.noGstinZeroTax);
      out.push([
        ds,
        no,
        get(r, 'party') ?? '',
        gstin,
        String(get(r, 'pos') ?? '').slice(0, 2),
        stype,
        dt,
        String(get(r, 'hsn') ?? ''),
        get(r, 'uqc') ?? '',
        amt(get(r, 'qty')) || null,
        rateN,
        tx,
        c,
        s,
        i,
        cs,
      ]);
    } else {
      const ptype = purchaseType(String(get(r, 'stype') ?? ''), gstin, tax, d.purNoGstin);
      const it = String(get(r, 'itctype') ?? '').toLowerCase();
      const itc = it.includes('capital')
        ? 'Capital Goods'
        : it.includes('service')
          ? 'Input Services'
          : it.includes('input') || it.includes('goods')
            ? 'Inputs'
            : d.itcType;
      const sraw = String(get(r, 'status') ?? '').toLowerCase();
      const status = /ineligible|blocked|17\(5\)|17 5/.test(sraw)
        ? 'Ineligible'
        : /not|^no$|^n$/.test(sraw)
          ? 'Not availed'
          : d.status;
      const craw = get(r, 'claimfy');
      let cfy = d.claimFy;
      if (craw !== null && craw !== '') {
        const s2 = String(craw).trim();
        cfy = /^\d{4}-\d{2}$/.test(s2)
          ? s2
          : /^\d{6}$/.test(s2)
            ? fyOfDate(`01-${s2.slice(0, 2)}-${s2.slice(2)}`)
            : fyOfDate(parseDate(craw)) || d.claimFy;
      }
      out.push([
        ds,
        no,
        get(r, 'party') ?? '',
        gstin,
        ptype,
        itc,
        status,
        cfy,
        String(get(r, 'hsn') ?? ''),
        get(r, 'uqc') ?? '',
        amt(get(r, 'qty')) || null,
        rateN,
        tx,
        c,
        s,
        i,
        cs,
        '',
      ]);
    }
    st.lines++;
    docs.add(`${gstin}|${no}|${dt}`);
  }
  st.docs = docs.size;
  return { rows: out, stats: st };
}
