// Reviewer summary: checks the Loader works out while it builds the annual workbook (they need the returns' own rows, which the
// workbook does not keep in a form a formula can test). The figures go to the Reviewer sheet, column E (and a detail in K).
import { r2 } from '../../lib/util';

export interface Extra {
  /** count of lines or returns */
  value: number;
  detail: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** GSTR-3B returns filed after the usual due date: the 20th of the next month (the 24th for a filer who files by quarter).
 * Due dates are often extended by notification, so these are returns to confirm, not proof of a late fee. */
export function lateReturns(filings: { period: string; arnDate: string }[]): Extra {
  const quarterly = filings.length > 0 && filings.every(f => [3, 6, 9, 12].includes(+f.period.slice(0, 2)));
  const late: { label: string; days: number; filed: string }[] = [];
  for (const f of filings) {
    const m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})$/.exec(f.arnDate.trim());
    if (!m || !/^\d{6}$/.test(f.period)) continue;
    const mo = +f.period.slice(0, 2),
      yr = +f.period.slice(2);
    const due = new Date(Date.UTC(mo === 12 ? yr + 1 : yr, mo === 12 ? 0 : mo, quarterly ? 24 : 20));
    const filed = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    const days = Math.round((filed.getTime() - due.getTime()) / 86400000);
    if (days > 0) late.push({ label: `${MONTHS[mo - 1]} ${yr}`, days, filed: ymd(filed) });
  }
  late.sort((a, b) => b.days - a.days);
  return {
    value: late.length,
    detail: late
      .slice(0, 6)
      .map(l => `${l.label}: ${l.days} day${l.days === 1 ? '' : 's'} after the due date (filed ${l.filed})`)
      .join('; '),
  };
}

const RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
interface RateDoc {
  family: string;
  num: string;
  rate: number | string;
  /** taxable, cgst, sgst, igst, cess */
  amt: number[];
}
/** GSTR-1 lines whose tax is not taxable value x rate, or whose rate is not a rate that exists. Lines with several rates are
 * skipped (the rate of each item is not kept), as are nil, exempt and non-GST lines. */
export function rateIssues(docs: RateDoc[]): Extra {
  const bad: { who: string; why: string; gap: number }[] = [];
  for (const d of docs) {
    if (typeof d.rate !== 'number' || ['NIL', 'TXP'].includes(d.family)) continue;
    const tax = d.amt[1] + d.amt[2] + d.amt[3];
    if (!d.amt[0] && !tax) continue;
    const who = `${d.family} ${d.num || '(no number)'}`;
    if (!RATES.includes(d.rate)) {
      bad.push({ who, why: `rate ${d.rate}% is not a GST rate`, gap: Math.abs(tax) });
      continue;
    }
    const expect = (d.amt[0] * d.rate) / 100;
    const gap = Math.abs(tax - expect);
    if (gap > Math.max(2, Math.abs(expect) * 0.01))
      bad.push({ who, why: `tax ${r2(tax)} against ${r2(expect)} at ${d.rate}%`, gap });
  }
  bad.sort((a, b) => b.gap - a.gap);
  return {
    value: bad.length,
    detail: bad
      .slice(0, 5)
      .map(b => `${b.who}: ${b.why}`)
      .join('; '),
  };
}
