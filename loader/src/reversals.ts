// Reversals of ITC that are not tied to one invoice (Dec 2026): the lines typed on the ITC workpaper's Reversals sheet and the
// monthly rule 42 reversal worked out on its Rule42 sheet. The Annual return reads them from the saved ITC workpaper and adds
// them to its Books_Purchase as lines of Supply Type REVERSAL (Table 7 / 12 only: the Map sheet gives them no Table 6 row).
import { readRows } from './integrity';
import { Reader } from './xlsx';
import { treatByLabel } from './gstr9cat';

export interface ReversalLine {
  /** MM/YYYY */
  period: string;
  /** treatment label of the reversed group ("Reversed - rule 43", ...) */
  rule: string;
  narration: string;
  /** CGST, SGST, IGST, cess */
  amt: number[];
  source: 'Reversals' | 'Rule42';
}
const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : +v || 0);

/** the reversal lines of a saved ITC workpaper (B2 layout); [] when it has none (or is an older workbook without the sheets) */
export async function readReversals(rd: Reader): Promise<{ lines: ReversalLine[]; warns: string[] }> {
  const lines: ReversalLine[] = [],
    warns: string[] = [];
  if (rd.has('Reversals'))
    for (const r of await readRows(rd, 'Reversals', 8, 1)) {
      // B month, C rule, D narration, E-H CGST..cess
      const amt = [3, 4, 5, 6].map(i => num(r[i]));
      if (!amt.some(x => x !== 0)) continue;
      const period = String(r[0] ?? '').trim(),
        rule = String(r[1] ?? '').trim();
      if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(period) || !treatByLabel(rule)?.rev) {
        warns.push(
          `Reversals sheet: a line of ${amt.reduce((a, b) => a + b, 0)} has no month or no rule and is not carried to the annual return`,
        );
        continue;
      }
      lines.push({ period, rule, narration: String(r[2] ?? '').trim(), amt, source: 'Reversals' });
    }
  if (rd.has('Rule42')) {
    // monthly block: B month, C period, D head ... O reversal (D1 + D2); one row per month and head
    const byPeriod = new Map<string, number[]>();
    let unsaved = false;
    for (const r of await readRows(rd, 'Rule42', 25, 1)) {
      const period = String(r[1] ?? '').trim(),
        head = ['CGST', 'SGST', 'IGST', 'Cess'].indexOf(String(r[2] ?? '').trim());
      if (head < 0 || !/^(0[1-9]|1[0-2])\/\d{4}$/.test(period)) continue;
      if ([4, 5, 7].some(i => num(r[i]) !== 0) && (r[13] === null || r[13] === undefined)) unsaved = true;
      const v = num(r[13]);
      if (!v) continue;
      const a = byPeriod.get(period) ?? [0, 0, 0, 0];
      a[head] += v;
      byPeriod.set(period, a);
    }
    if (unsaved)
      warns.push(
        'Rule42 sheet has figures but no calculated reversal stored: open the ITC workpaper in Excel, save it, and drop it in again',
      );
    for (const [period, amt] of byPeriod)
      lines.push({
        period,
        rule: 'Reversed - rule 42',
        narration: 'Rule 42 monthly reversal (calculated)',
        amt,
        source: 'Rule42',
      });
  }
  return { lines, warns };
}

/** Books_Purchase rows ([date, no, supplier, GSTIN, type, ITC type, status, claimed FY, HSN, UQC, qty, rate, taxable, C, S, I, cess, remarks]) of the lines */
export function reversalBooksRows(lines: ReversalLine[]): any[][] {
  return lines.map((l, i) => {
    const [m, y] = l.period.split('/').map(Number);
    const serial = Date.UTC(y, m - 1, 28) / 86400000 + 25569;
    const t = treatByLabel(l.rule)!;
    return [
      serial,
      `REV-${l.period.replace('/', '')}-${i + 1}`,
      `Reversal: ${l.narration || l.rule}`,
      '',
      'REVERSAL',
      'Inputs',
      t.status,
      '',
      '',
      '',
      null,
      null,
      0,
      ...l.amt.map(x => Math.round(x * 100) / 100),
      `From the ITC workpaper (${l.source})`,
    ];
  });
}
