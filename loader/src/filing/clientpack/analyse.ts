// What the client sees before GSTR-1 is filed: the sales of the period worked out from the Sales rows (not from the JSON, so the
// pack can be made before the JSON). A test compares these totals with the JSON totals. Credit notes count negative.
import { Row, STATES, r2 } from '../common';

export type Variant = 'b2b' | 'b2c' | 'mixed';
export type Group = 'B2B' | 'B2C' | 'Exports' | 'Nil, exempt, non-GST' | 'E-commerce' | 'Advances';
export const GROUPS: Group[] = ['B2B', 'B2C', 'Exports', 'Nil, exempt, non-GST', 'E-commerce', 'Advances'];
const GROUP_OF: Record<string, Group> = {
  b2b: 'B2B',
  sez_wp: 'B2B',
  sez_wop: 'B2B',
  deemed: 'B2B',
  cdnr: 'B2B',
  b2cl: 'B2C',
  b2cs: 'B2C',
  cdnur: 'B2C',
  exp_wp: 'Exports',
  exp_wop: 'Exports',
  nil: 'Nil, exempt, non-GST',
  exempt: 'Nil, exempt, non-GST',
  nongst: 'Nil, exempt, non-GST',
  ecom_9_5: 'E-commerce',
  at: 'Advances',
  txpd: 'Advances',
};
export const groupOf = (r: Row): Group => GROUP_OF[String(r['Section Code'])] ?? (r['Party GSTIN'] ? 'B2B' : 'B2C');
const num = (v: any) => (typeof v === 'number' ? v : parseFloat(String(v ?? '')) || 0);
/** +1 for invoices, debit notes and advances received; -1 for credit notes and advance adjustments */
export const signOf = (r: Row) => (r['Doc Type'] === 'Credit note' || r['Doc Type'] === 'Advance adjustment' ? -1 : 1);
/** MMYYYY -> sortable YYYYMM */
export const sortKey = (p: string) => p.slice(2) + p.slice(0, 2);
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const periodName = (p: string, short = false) => {
  const m = MONTHS[+p.slice(0, 2) - 1] ?? p;
  return `${short ? m.slice(0, 3) : m} ${p.slice(2)}`;
};
/** "October 2026", or for a quarterly filer "July to September 2026" (the return period of a quarter is its last month) */
export const periodLabel = (p: string, quarter = false) => {
  if (!quarter) return periodName(p);
  const m = +p.slice(0, 2);
  return `${MONTHS[(m + 9) % 12]} to ${MONTHS[m - 1]} ${p.slice(2)}`;
};
export const prevPeriod = (p: string) =>
  p.slice(0, 2) === '01' ? `12${+p.slice(2) - 1}` : `${String(+p.slice(0, 2) - 1).padStart(2, '0')}${p.slice(2)}`;
export const sameLastYear = (p: string) => `${p.slice(0, 2)}${+p.slice(2) - 1}`;

export interface Money {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  /** all four taxes */
  tax: number;
}
const zero = (): Money => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, tax: 0 });
function add(m: Money, r: Row, sign: number, taxable = true) {
  if (taxable) m.taxable += sign * num(r['Taxable Value']);
  m.igst += sign * num(r['IGST']);
  m.cgst += sign * num(r['CGST']);
  m.sgst += sign * num(r['SGST/UTGST']);
  m.cess += sign * num(r['Cess']);
}
function fin(m: Money): Money {
  for (const k of ['taxable', 'igst', 'cgst', 'sgst', 'cess'] as const) m[k] = r2(m[k]);
  m.tax = r2(m.igst + m.cgst + m.sgst + m.cess);
  return m;
}
/** advances move tax only: the taxable value of an advance is not a sale (the invoice that follows carries it) */
const isSale = (r: Row) => r['Doc Type'] !== 'Advance' && r['Doc Type'] !== 'Advance adjustment';

export interface Party {
  key: string;
  name: string;
  gstin: string;
  docs: number;
  taxable: number;
  tax: number;
  share: number;
}
export interface SalesAnalysis {
  period: string;
  /** the words for the period: the month, or the three months of a quarter */
  label: string;
  variant: Variant;
  /** B2B share of the taxable sales, 0..1 */
  b2bShare: number;
  total: Money;
  documents: number;
  byGroup: { group: Group; docs: number; money: Money }[];
  /** invoices, debit notes and credit notes separately */
  notes: { credit: { docs: number; money: Money }; debit: { docs: number; money: Money } };
  topParties: Party[];
  otherParties: { count: number; taxable: number; tax: number; share: number };
  byRate: { rate: number; taxable: number; tax: number; share: number }[];
  byState: { code: string; state: string; taxable: number; tax: number; share: number }[];
  topDays: { date: string; taxable: number; docs: number }[];
  /** last periods up to this one, oldest first */
  trend: { period: string; taxable: number; tax: number; docs: number; here: boolean }[];
  previous: { period: string; taxable: number; tax: number } | null;
  lastYear: { period: string; taxable: number; tax: number } | null;
  newParties: number;
  /** things to confirm with the client, in plain words */
  confirm: string[];
  changes: string[];
  rows: number;
}

export interface AnalyseOptions {
  /** force a variant (the user may override the choice) */
  variant?: Variant;
  /** a quarterly filer: the period is a quarter */
  quarter?: boolean;
  /** how many periods in the trend chart */
  trendLength?: number;
  /** a single invoice at or above this share of the period's taxable sales is listed to confirm */
  largeShare?: number;
}
/** Indian grouping for the words of the pack: 1234567 -> 12,34,567 */
const ind = (v: number) => {
  const [i, d] = Math.abs(Math.round(v * 100) / 100)
    .toFixed(v % 1 ? 2 : 0)
    .split('.');
  const rest = i.slice(0, -3);
  return (v < 0 ? '-' : '') + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + i.slice(-3) + (d ? '.' + d : '');
};
const pct = (a: number, b: number) => (b ? a / b : 0);
const fmtPct = (x: number) => {
  const a = Math.abs(x) * 100;
  return `${a < 10 ? a.toFixed(1) : Math.round(a)}%`;
};

export function analyseSales(all: Row[], period: string, opts: AnalyseOptions = {}): SalesAnalysis {
  const live = all.filter(r => r['Status'] !== 'Void');
  const rows = live.filter(r => String(r['Return Period']) === period);
  const total = zero();
  const byGroup = new Map<Group, { docs: Set<string>; money: Money }>(GROUPS.map(g => [g, { docs: new Set(), money: zero() }]));
  const credit = { docs: new Set<string>(), money: zero() },
    debit = { docs: new Set<string>(), money: zero() };
  const docKey = (r: Row) => `${r['Doc Type']}|${r['Party GSTIN']}|${r['Doc No']}`;
  const docs = new Set<string>();
  const parties = new Map<string, Party & { set: Set<string> }>();
  const rate = new Map<number, { taxable: number; tax: number }>();
  const state = new Map<string, { taxable: number; tax: number }>();
  const days = new Map<string, { taxable: number; docs: Set<string> }>();
  for (const r of rows) {
    const s = signOf(r),
      sale = isSale(r),
      g = byGroup.get(groupOf(r))!;
    add(total, r, s, sale);
    add(g.money, r, s, sale);
    g.docs.add(docKey(r));
    docs.add(docKey(r));
    if (r['Doc Type'] === 'Credit note') add(credit.money, r, 1), credit.docs.add(docKey(r));
    if (r['Doc Type'] === 'Debit note') add(debit.money, r, 1), debit.docs.add(docKey(r));
    const tx = s * (sale ? num(r['Taxable Value']) : 0);
    const tax = s * (num(r['IGST']) + num(r['CGST']) + num(r['SGST/UTGST']) + num(r['Cess']));
    if (groupOf(r) === 'B2B') {
      const key = String(r['Party GSTIN'] || r['Party Name']);
      const p = parties.get(key) ?? {
        key,
        name: String(r['Party Name'] || key),
        gstin: String(r['Party GSTIN'] || ''),
        docs: 0,
        taxable: 0,
        tax: 0,
        share: 0,
        set: new Set(),
      };
      p.taxable += tx;
      p.tax += tax;
      p.set.add(docKey(r));
      parties.set(key, p);
    }
    if (sale) {
      const rt = num(r['Rate %']);
      const a = rate.get(rt) ?? { taxable: 0, tax: 0 };
      a.taxable += tx;
      a.tax += tax;
      rate.set(rt, a);
      const pos = String(r['POS'] || '');
      const st = state.get(pos) ?? { taxable: 0, tax: 0 };
      st.taxable += tx;
      st.tax += tax;
      state.set(pos, st);
      const d = String(r['Doc Date'] || '').slice(0, 10);
      const dd = days.get(d) ?? { taxable: 0, docs: new Set() };
      dd.taxable += tx;
      dd.docs.add(docKey(r));
      days.set(d, dd);
    }
  }
  fin(total);
  const salesTaxable = total.taxable || 0;
  const b2bT = byGroup.get('B2B')!.money.taxable,
    b2cT = byGroup.get('B2C')!.money.taxable;
  const b2bShare = pct(b2bT, b2bT + b2cT);
  const variant: Variant =
    opts.variant ?? (b2bT + b2cT === 0 ? 'b2b' : b2bShare >= 0.95 ? 'b2b' : b2bShare <= 0.05 ? 'b2c' : 'mixed');
  const plist = [...parties.values()]
    .map(p => ({
      key: p.key,
      name: p.name,
      gstin: p.gstin,
      docs: p.set.size,
      taxable: r2(p.taxable),
      tax: r2(p.tax),
      share: pct(p.taxable, b2bT),
    }))
    .sort((a, b) => b.taxable - a.taxable);
  const topParties = plist.slice(0, 10);
  const rest = plist.slice(10);
  const otherParties = {
    count: rest.length,
    taxable: r2(rest.reduce((a, p) => a + p.taxable, 0)),
    tax: r2(rest.reduce((a, p) => a + p.tax, 0)),
    share: pct(
      rest.reduce((a, p) => a + p.taxable, 0),
      b2bT,
    ),
  };
  const byRate = [...rate.entries()]
    .map(([rt, v]) => ({ rate: rt, taxable: r2(v.taxable), tax: r2(v.tax), share: pct(v.taxable, salesTaxable) }))
    .sort((a, b) => a.rate - b.rate);
  const byState = [...state.entries()]
    .map(([code, v]) => ({
      code,
      state: STATES[code] ?? (code ? code : 'Not stated'),
      taxable: r2(v.taxable),
      tax: r2(v.tax),
      share: pct(v.taxable, salesTaxable),
    }))
    .sort((a, b) => b.taxable - a.taxable);
  const topDays = [...days.entries()]
    .map(([date, v]) => ({ date, taxable: r2(v.taxable), docs: v.docs.size }))
    .sort((a, b) => b.taxable - a.taxable)
    .slice(0, 5);

  // all periods in the workbook, for the trend and the comparisons
  const per = new Map<string, { taxable: number; tax: number; docs: Set<string>; parties: Set<string> }>();
  for (const r of live) {
    const p = String(r['Return Period']);
    const a = per.get(p) ?? { taxable: 0, tax: 0, docs: new Set(), parties: new Set() };
    const s = signOf(r);
    a.taxable += isSale(r) ? s * num(r['Taxable Value']) : 0;
    a.tax += s * (num(r['IGST']) + num(r['CGST']) + num(r['SGST/UTGST']) + num(r['Cess']));
    a.docs.add(docKey(r));
    if (groupOf(r) === 'B2B' && r['Party GSTIN']) a.parties.add(String(r['Party GSTIN']));
    per.set(p, a);
  }
  const keys = [...per.keys()].filter(p => sortKey(p) <= sortKey(period)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const trend = keys.slice(-(opts.trendLength ?? 6)).map(p => ({
    period: p,
    taxable: r2(per.get(p)!.taxable),
    tax: r2(per.get(p)!.tax),
    docs: per.get(p)!.docs.size,
    here: p === period,
  }));
  const cmp = (p: string) => (per.has(p) ? { period: p, taxable: r2(per.get(p)!.taxable), tax: r2(per.get(p)!.tax) } : null);
  const previous = cmp(prevPeriod(period)),
    lastYear = cmp(sameLastYear(period));
  const earlier = new Set<string>();
  for (const [p, a] of per) if (sortKey(p) < sortKey(period)) a.parties.forEach(x => earlier.add(x));
  const nowParties = per.get(period)?.parties ?? new Set<string>();
  const newParties = earlier.size ? [...nowParties].filter(x => !earlier.has(x)).length : 0;

  // to confirm
  const confirm: string[] = [];
  const cn = credit.docs.size;
  if (cn)
    confirm.push(
      `${cn} credit note${cn > 1 ? 's take' : ' takes'} Rs ${ind(credit.money.taxable)} off your sales (Rs ${ind(credit.money.igst + credit.money.cgst + credit.money.sgst + credit.money.cess)} of GST). Please confirm ${cn > 1 ? 'they were' : 'it was'} really issued.`,
    );
  if (debit.docs.size) confirm.push(`${debit.docs.size} debit note${debit.docs.size > 1 ? 's' : ''} add to the sales.`);
  const amended = rows.filter(r => r['Original Doc No']);
  if (amended.length)
    confirm.push(
      `${new Set(amended.map(docKey)).size} document${amended.length > 1 ? 's are' : ' is'} amendments of earlier ones.`,
    );
  const largeShare = opts.largeShare ?? 0.2;
  const byDoc = new Map<string, { no: string; party: string; v: number }>();
  for (const r of rows) {
    if (!isSale(r) || r['Doc Type'] !== 'Invoice') continue;
    const k = docKey(r);
    const a = byDoc.get(k) ?? { no: String(r['Doc No']), party: String(r['Party Name'] || 'cash sale'), v: 0 };
    a.v += num(r['Taxable Value']);
    byDoc.set(k, a);
  }
  for (const d of [...byDoc.values()].sort((a, b) => b.v - a.v).slice(0, 3))
    if (salesTaxable > 0 && d.v / salesTaxable >= largeShare && byDoc.size > 3)
      confirm.push(
        `Invoice ${d.no} (${d.party}) is Rs ${ind(d.v)}, ${fmtPct(d.v / salesTaxable)} of the month's sales. Please confirm it.`,
      );
  const earlierDated = rows.filter(r => {
    const d = String(r['Doc Date'] || '');
    return d.length >= 7 && `${d.slice(5, 7)}${d.slice(0, 4)}` !== period && r['Doc Type'] === 'Invoice';
  });
  if (earlierDated.length)
    confirm.push(
      `${new Set(earlierDated.map(docKey)).size} invoice${earlierDated.length > 1 ? 's are' : ' is'} dated in another month but reported in this return.`,
    );
  const rowCount = rows.length;
  // what changed, in words
  const changes: string[] = [];
  if (previous) {
    const d = salesTaxable - previous.taxable;
    changes.push(
      previous.taxable
        ? `Sales are ${d >= 0 ? 'up' : 'down'} ${fmtPct(d / previous.taxable)} on ${periodName(previous.period)}.`
        : `There were no sales in ${periodName(previous.period)}.`,
    );
    const dt = total.tax - previous.tax;
    if (previous.tax)
      changes.push(`GST is ${dt >= 0 ? 'up' : 'down'} ${fmtPct(dt / previous.tax)} on ${periodName(previous.period)}.`);
  }
  if (lastYear?.taxable)
    changes.push(
      `Against ${periodName(lastYear.period)}, sales are ${salesTaxable >= lastYear.taxable ? 'up' : 'down'} ${fmtPct((salesTaxable - lastYear.taxable) / lastYear.taxable)}.`,
    );
  if (newParties) changes.push(`${newParties} new customer${newParties > 1 ? 's' : ''} this month.`);
  return {
    period,
    label: periodLabel(period, opts.quarter),
    variant,
    b2bShare,
    total,
    documents: docs.size,
    byGroup: GROUPS.map(g => ({ group: g, docs: byGroup.get(g)!.docs.size, money: fin(byGroup.get(g)!.money) })).filter(
      g => g.docs > 0,
    ),
    notes: {
      credit: { docs: credit.docs.size, money: fin(credit.money) },
      debit: { docs: debit.docs.size, money: fin(debit.money) },
    },
    topParties,
    otherParties,
    byRate,
    byState,
    topDays,
    trend,
    previous,
    lastYear,
    newParties,
    confirm,
    changes,
    rows: rowCount,
  };
}
