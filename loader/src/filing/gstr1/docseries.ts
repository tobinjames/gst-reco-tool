// Table 13: documents issued during the period, by series. Derived from the document numbers of the Sales rows of the
// period (plus voided rows, which count as cancelled); gaps in a series are reported as cancelled and as a warning.
import { Row } from '../common';

export interface SeriesLine {
  /** nature of document code of the portal: 1 invoices for outward supply, 4 debit note, 5 credit note */
  nature: '1' | '4' | '5';
  from: string;
  to: string;
  totnum: number;
  cancel: number;
  net_issue: number;
  /** document numbers inside the range that were never issued (shown to the user, counted as cancelled) */
  gaps: string[];
}

const NATURE: Record<string, SeriesLine['nature']> = { Invoice: '1', 'Credit note': '5', 'Debit note': '4' };
/** "INV-0012" -> prefix "INV-", number 12, width 4 */
const split = (no: string) => {
  const m = /^(.*?)(\d+)$/.exec(no);
  return m ? { prefix: m[1], n: parseInt(m[2], 10), width: m[2].length } : null;
};

/** series of the given rows (all statuses): an invoice counted once even when it has several rate lines */
export function documentSeries(rows: Row[]): SeriesLine[] {
  const by = new Map<
    string,
    { nature: SeriesLine['nature']; prefix: string; width: number; live: Set<number>; void: Set<number> }
  >();
  const loose: SeriesLine[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const nature = NATURE[String(r['Doc Type'])];
    if (!nature) continue; // advances are not numbered documents in Table 13
    if (nature === '1' && r['Original Doc No']) continue; // an amended invoice was issued (and counted) in its own period
    const no = String(r['Doc No'] ?? '').trim();
    const id = `${nature}|${no}`;
    const voided = r['Status'] === 'Void';
    if (seen.has(id) && !voided) continue;
    const p = split(no);
    if (!p) {
      if (!seen.has(id) && !voided) loose.push({ nature, from: no, to: no, totnum: 1, cancel: 0, net_issue: 1, gaps: [] });
      seen.add(id);
      continue;
    }
    seen.add(id);
    const k = `${nature}|${p.prefix}|${p.width}`;
    const s = by.get(k) ?? { nature, prefix: p.prefix, width: p.width, live: new Set<number>(), void: new Set<number>() };
    by.set(k, s);
    (voided ? s.void : s.live).add(p.n);
  }
  const out: SeriesLine[] = [];
  for (const s of by.values()) {
    const all = [...s.live, ...s.void].sort((a, b) => a - b);
    const lo = all[0],
      hi = all[all.length - 1];
    const pad = (x: number) => s.prefix + String(x).padStart(s.width, '0');
    const gaps: string[] = [];
    for (let x = lo; x <= hi; x++) if (!s.live.has(x) && !s.void.has(x)) gaps.push(pad(x));
    const totnum = hi - lo + 1;
    const cancel = totnum - s.live.size;
    out.push({ nature: s.nature, from: pad(lo), to: pad(hi), totnum, cancel, net_issue: s.live.size, gaps });
  }
  return [...out, ...loose].sort((a, b) => a.nature.localeCompare(b.nature) || a.from.localeCompare(b.from));
}

/** the doc_issue part of the GSTR-1 JSON */
export function docIssueJson(series: SeriesLine[]) {
  const natures = [...new Set(series.map(s => s.nature))].sort();
  return {
    doc_det_new: natures.map(nature => ({
      doc_num: nature,
      docs: series
        .filter(s => s.nature === nature)
        .map((s, i) => ({ num: i + 1, from: s.from, to: s.to, totnum: s.totnum, cancel: s.cancel, net_issue: s.net_issue })),
    })),
  };
}
