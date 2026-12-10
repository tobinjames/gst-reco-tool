// A chart of accounts (or ledger master) file read with the person's column choices: which column holds the account, which the
// category it belongs to (group / type), and optionally the GSTIN. The categories become the ledger "group" the purchase-from-ledger
// route reads (a category is mapped once to a role, then any account can still be changed).
import type { LedgerInfo } from '../books/glpurchases';
import { GSTIN_RE } from '../../lib/util';
import { columnLetter, type RegPreview, type RegSetup } from './regrows';
import { colsOf, detectHeader, guessMapping, isMapped, readTable, type FieldDef, type Mapping } from './register';

export const CHART_FIELDS: FieldDef[] = [
  {
    id: 'account',
    label: 'Account (ledger name)',
    required: true,
    syn: [
      'ledger',
      'ledger name',
      'account',
      'account name',
      'name',
      'particulars',
      'party name',
      'contact name',
      'display name',
    ],
  },
  {
    id: 'category',
    label: 'Category (group / type)',
    required: true,
    syn: [
      'parent',
      'under',
      'group',
      'ledger group',
      'parent group',
      'primary group',
      'account type',
      'category',
      'type',
      'account group',
    ],
  },
  {
    id: 'gstin',
    label: 'GSTIN (if the file has it)',
    syn: ['gstin', 'gstin/uin', 'gstin uin', 'gst no', 'gst number', 'gst identification number gstin'],
  },
];
export const chartSig = (header: string[]) =>
  `chart:${header
    .map(h => h.trim().toLowerCase())
    .filter(Boolean)
    .join('|')}`;
const text = (v: unknown) => String(v ?? '').trim();

async function resolve(name: string, bytes: Uint8Array, over?: RegSetup) {
  const sheets = await readTable(name, bytes);
  let sheet = over?.sheet != null && sheets[over.sheet] ? over.sheet : 0;
  if (over?.sheet == null) {
    // the sheet with most chart-like headings
    let best = -1;
    sheets.forEach((s, i) => {
      const h = detectHeader(s.rows, CHART_FIELDS);
      const hit = (s.rows[h] || []).filter(c => CHART_FIELDS.some(f => f.syn.includes(text(c).toLowerCase()))).length;
      if (hit > best) (best = hit), (sheet = i);
    });
  }
  const rows = sheets[sheet].rows;
  const header = over?.header ?? detectHeader(rows, CHART_FIELDS);
  const map: Mapping = { ...guessMapping(rows[header] || [], CHART_FIELDS), ...(over?.map ?? {}) };
  return { sheets, sheet, rows, header, map };
}
export interface ChartRead {
  ledgers: LedgerInfo[];
  problem?: string;
}
export async function chartLedgers(name: string, bytes: Uint8Array, over?: RegSetup): Promise<ChartRead> {
  const r = await resolve(name, bytes, over);
  const missing = CHART_FIELDS.filter(f => f.required && !isMapped(r.map[f.id])).map(f => f.label);
  if (missing.length) return { ledgers: [], problem: 'Columns not recognised: ' + missing.join(', ') };
  const [a] = colsOf(r.map.account);
  const [g] = colsOf(r.map.category);
  const [s] = colsOf(r.map.gstin);
  const ledgers: LedgerInfo[] = [];
  for (const row of r.rows.slice(r.header + 1)) {
    const nm = text(row?.[a]);
    if (!nm) continue;
    const gs = s != null ? text(row?.[s]).toUpperCase() : '';
    ledgers.push({ name: nm, group: text(row?.[g]), gstin: GSTIN_RE.test(gs) ? gs : '' });
  }
  return { ledgers };
}
export async function chartPreview(name: string, bytes: Uint8Array, over?: RegSetup): Promise<RegPreview> {
  const r = await resolve(name, bytes, over);
  const hdr = r.rows[r.header] || [];
  const width = Math.max(hdr.length, ...r.rows.slice(r.header + 1, r.header + 6).map(x => x?.length ?? 0));
  return {
    name,
    kind: 'chart',
    sig: chartSig(hdr.map(text)),
    sheets: r.sheets.map(x => x.name),
    sheet: r.sheet,
    header: r.header,
    fields: CHART_FIELDS.map(f => ({ id: f.id, label: f.label, required: !!f.required, multi: false })),
    map: r.map,
    columns: Array.from({ length: width }, (_, j) => ({
      head: text(hdr[j]) || `(column ${columnLetter(j)})`,
      samples: r.rows
        .slice(r.header + 1, r.header + 6)
        .map(x => text(x?.[j]))
        .filter(Boolean)
        .slice(0, 3),
    })),
    missing: CHART_FIELDS.filter(f => f.required && !isMapped(r.map[f.id])).map(f => f.label),
    unused: [],
    defaults: { itcType: '', status: '', purNoGstin: '' },
    changed: !!over && Object.keys(over).length > 0,
  };
}
