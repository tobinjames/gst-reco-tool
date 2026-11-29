// Completes a partly filled Sales row: supply type, tax split, invoice value, section code and return period.
import { Row } from '../common';
import { TAX_COLS, deriveSection, invoiceValue, isoDate, num, proposePeriod, r2, splitTax, supplyType } from './derive';

export interface FillContext {
  /** the client's GSTIN: the supplier state comes from it */
  gstin: string;
  frequency: 'Monthly' | 'QRMP';
}

/**
 * Fills what is missing in a row (a register row or a manual line). Values given are kept; the section code and the return
 * period are proposed only when empty. `hint` is the register's own supply type, if it has one.
 */
export function fillRow(input: Row, ctx: FillContext, hint = ''): Row {
  const r: Row = { ...input };
  r['Doc Type'] = r['Doc Type'] || 'Invoice';
  r['Doc Date'] = isoDate(r['Doc Date']) || String(r['Doc Date'] ?? '');
  const pos = String(r['POS'] ?? '').slice(0, 2) || ctx.gstin.slice(0, 2);
  r['POS'] = pos;
  const given = String(r['Section Code'] ?? '');
  const proposed = given || deriveSection({ ...r, 'Supply Type': supplyType(ctx.gstin, pos) }, hint).code;
  r['Supply Type'] = supplyType(ctx.gstin, pos, proposed as any);
  const taxable = num(r['Taxable Value']),
    rate = num(r['Rate %']);
  // register rows carry the tax amounts; a manual line may carry only the rate, then the tax is worked out
  if (!TAX_COLS.some(c => num(r[c]) !== 0) && taxable && rate)
    Object.assign(r, splitTax(taxable, rate, r['Supply Type'] as any, num(r['Cess'])));
  for (const c of TAX_COLS) r[c] = r2(num(r[c]));
  r['Taxable Value'] = r2(taxable);
  if (!num(r['Invoice Value'])) r['Invoice Value'] = invoiceValue(r);
  r['Reverse Charge'] = r['Reverse Charge'] || 'N';
  r['Section Code'] = given || deriveSection(r, hint).code;
  if (!r['Return Period']) r['Return Period'] = proposePeriod(String(r['Doc Date']), ctx.frequency);
  return r;
}

const docKey = (r: Row) => `${r['Doc Type']}|${r['Party GSTIN'] ?? ''}|${r['Doc No']}`;

/**
 * fillRow for every row of a batch, then the invoice value is made the value of the WHOLE invoice (all its rate lines),
 * as the portal wants it, and the section code is proposed again where it depended on that value (B2CL).
 * `hints[i]` is the register's own supply type of row i.
 */
export function fillRows(rows: Row[], ctx: FillContext, hints: string[] = []): Row[] {
  const hadValue = rows.map(r => num(r['Invoice Value']) !== 0);
  const hadSection = rows.map(r => !!r['Section Code']);
  const out = rows.map((r, i) => fillRow(r, ctx, hints[i] ?? ''));
  const total = new Map<string, number>();
  out.forEach((r, i) => {
    if (!hadValue[i]) total.set(docKey(r), r2((total.get(docKey(r)) ?? 0) + invoiceValue({ ...r, 'Invoice Value': 0 })));
  });
  out.forEach((r, i) => {
    if (hadValue[i]) return;
    r['Invoice Value'] = total.get(docKey(r)) ?? r['Invoice Value'];
    if (!hadSection[i]) r['Section Code'] = deriveSection(r, hints[i] ?? '').code;
  });
  return out;
}
