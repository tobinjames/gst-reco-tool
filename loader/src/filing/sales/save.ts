// Saving sales rows into the workbook. Never silent: a plan says what is new, changed, unchanged and missing, rows of a
// filed period are refused, and applying the plan is written to the sign-off log. Rows are never deleted: "missing" rows are
// voided only when the user asks.
import { ClientStore, Row } from '../common';

export interface SalesPlan {
  /** rows not in the workbook yet */
  added: Row[];
  /** rows with the same document and rate line but other values: [saved row, new row] */
  changed: [Row, Row][];
  unchanged: number;
  /** saved rows of the same source and periods that the new file no longer has */
  missing: Row[];
  /** new rows whose period is filed: they cannot be saved */
  locked: Row[];
}

const key = (r: Row) => `${r['Doc Type']}|${r['Doc No']}|${r['Rate %']}|${r['Section Code']}`;
const COMPARE = [
  'Return Period',
  'Doc Date',
  'Party GSTIN',
  'POS',
  'Taxable Value',
  'IGST',
  'CGST',
  'SGST/UTGST',
  'Cess',
  'Invoice Value',
  'HSN/SAC',
  'Reverse Charge',
] as const;
const same = (a: Row, b: Row) => COMPARE.every(c => String(a[c] ?? '') === String(b[c] ?? ''));

/** what saving these rows would do */
export async function planSales(store: ClientStore, rows: Row[]): Promise<SalesPlan> {
  const saved = (await store.readRows('Sales')).filter(r => r['Status'] !== 'Void');
  const byKey = new Map(saved.map(r => [key(r), r]));
  const plan: SalesPlan = { added: [], changed: [], unchanged: 0, missing: [], locked: [] };
  const seen = new Set<string>();
  for (const r of rows) {
    seen.add(key(r));
    const old = byKey.get(key(r));
    if (!old) {
      if (await store.isLocked(String(r['Return Period']), 'gstr1')) plan.locked.push(r);
      else plan.added.push(r);
    } else if (same(old, r)) plan.unchanged++;
    else if (old['Locked'] === 'Y' || (await store.isLocked(String(old['Return Period']), 'gstr1'))) plan.locked.push(r);
    else plan.changed.push([old, r]);
  }
  const periods = new Set(rows.map(r => String(r['Return Period'])));
  const sources = new Set(rows.map(r => String(r['Source'] ?? '')));
  for (const old of saved)
    if (
      !seen.has(key(old)) &&
      periods.has(String(old['Return Period'])) &&
      sources.has(String(old['Source'] ?? '')) &&
      old['Locked'] !== 'Y'
    )
      plan.missing.push(old);
  return plan;
}

export interface ApplyOptions {
  who: string;
  /** replace saved rows that differ (default: leave them) */
  applyChanges?: boolean;
  /** void saved rows the new file no longer has (default: leave them) */
  voidMissing?: boolean;
  /** shown in the sign-off log */
  source?: string;
}
export interface ApplyResult {
  added: number;
  changed: number;
  voided: number;
}

/** do the plan; every row gets Entered By / Entered At; one entry goes to the sign-off log per period touched */
export async function applySales(
  store: ClientStore,
  plan: SalesPlan,
  o: ApplyOptions,
  at = new Date().toISOString(),
): Promise<ApplyResult> {
  const res: ApplyResult = { added: 0, changed: 0, voided: 0 };
  const stamp = (r: Row): Row => ({ ...r, 'Entered By': o.who, 'Entered At': at });
  if (plan.added.length) res.added = (await store.appendRows('Sales', plan.added.map(stamp))).length;
  if (o.applyChanges)
    for (const [old, now] of plan.changed) {
      const { 'Row Id': _id, Status: _s, Locked: _l, ...rest } = stamp(now);
      void _id, _s, _l;
      await store.updateRow('Sales', old['Row Id'], rest);
      res.changed++;
    }
  if (o.voidMissing)
    for (const m of plan.missing) {
      await store.voidRow('Sales', m['Row Id']);
      res.voided++;
    }
  const periods = new Set([...plan.added, ...plan.changed.map(c => c[1])].map(r => String(r['Return Period'])));
  for (const p of periods)
    await store.appendSignOff({
      Person: o.who,
      Role: 'Preparer',
      Action: 'Sales loaded',
      Period: p,
      Object: o.source ?? 'Sales',
      Remark: `${res.added} added, ${res.changed} changed, ${res.voided} voided`,
    });
  return res;
}
