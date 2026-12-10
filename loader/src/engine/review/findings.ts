// Reviewer summary, step 1: one shared shape for everything a reviewer should see (Tobin, 10 Dec 2026, plan "Reviewer summary
// for GSTR-9 and 9C"). A finding has a stable id (its code, never a row number), a severity, the form it belongs to (GSTR-9 or
// 9C), the tables it touches, an amount and where it lives. Findings are derived from what the workbooks already hold, so old
// workpapers need nothing new; only the reviewer's own answers (see Disposition) are extra state, and they are optional.
import type { D9Issue } from '../annual/dash9';

export type Severity = 'must' | 'explain' | 'info';
export type Form = '9' | '9C';
export type Source = 'Revenue' | 'ITC' | 'Flow' | 'Annual' | '9C';
export const SEVERITY_LABEL: Record<Severity, string> = { must: 'Must fix', explain: 'To explain', info: 'For information' };
export const SOURCE_LABEL: Record<Source, string> = {
  Revenue: 'Revenue',
  ITC: 'ITC',
  Flow: 'GST ledger flow',
  Annual: 'Annual tables',
  '9C': 'GSTR-9C',
};

/** where a finding lives: a sheet of the annual workbook and a row of it (rows are looked up by key when written to Excel) */
export interface Target {
  sheet: string;
  row?: number;
}
export interface Finding {
  /** stable: the same check gives the same id on every build, so a reviewer's answer survives a rebuild */
  id: string;
  code: string;
  form: Form;
  severity: Severity;
  source: Source;
  /** GSTR-9 / 9C tables the finding touches (4N, 6J, Table 13 ...) */
  tables: string[];
  title: string;
  /** rupees, signed; 0 when the finding is a count or a note */
  amount: number;
  action: string;
  target: Target;
}
export type Answer = 'Open' | 'Explained' | 'Accepted';
/** the reviewer's answer to one finding; absent = Open */
export interface Disposition {
  s: Answer;
  r: string;
}
export type Dispositions = Record<string, Disposition>;

/** small stable hash of a check's wording */
export function hashOf(s: string): string {
  let h = 5381;
  for (const ch of s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim())
    h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** the GSTR-9 / 9C tables a check's wording names */
export function tablesOf(label: string): string[] {
  const t = label.replace(/^9C\s+/i, '');
  const out = new Set<string>();
  for (const m of t.matchAll(/\bTables?\s+(\d{1,2})\b/gi)) out.add('Table ' + m[1]);
  for (const m of t.matchAll(/\b(\d{1,2}[A-Z]\d?)\b/g)) if (m[1] !== '3B' && m[1] !== '2B' && m[1] !== '9C') out.add(m[1]);
  return [...out].slice(0, 4);
}

/** Checks-sheet lines (read by dash9) as findings: Check = must fix, Review = to explain */
export function findingsFromIssues(issues: D9Issue[]): Finding[] {
  return issues.map(i => {
    const is9c = /^9C\b/i.test(i.text);
    const code = (is9c ? 'C9-' : 'A-') + hashOf(i.text);
    return {
      id: code,
      code,
      form: is9c ? '9C' : '9',
      severity: i.level === 'Check' ? 'must' : 'explain',
      source: is9c ? '9C' : i.area === 'Revenue' ? 'Revenue' : i.area === 'ITC' ? 'ITC' : 'Annual',
      tables: tablesOf(i.text),
      title: i.text,
      amount: i.value,
      action: i.todo,
      target: { sheet: 'Checks', row: i.row },
    };
  });
}

const RANK: Record<Severity, number> = { must: 0, explain: 1, info: 2 };
/** most serious first, then the biggest amount */
export function sortFindings(fs: Finding[]): Finding[] {
  return [...fs].sort((a, b) => RANK[a.severity] - RANK[b.severity] || Math.abs(b.amount) - Math.abs(a.amount));
}
/** an answer counts as signed off when it is Explained or Accepted */
export const signedOff = (d: Dispositions, id: string) => d[id]?.s === 'Explained' || d[id]?.s === 'Accepted';

export interface Tally {
  must: number;
  explain: number;
  info: number;
  signed: number;
}
export function tally(fs: Finding[], d: Dispositions, form?: Form): Tally {
  const t: Tally = { must: 0, explain: 0, info: 0, signed: 0 };
  for (const f of fs) {
    if (form && f.form !== form) continue;
    if (signedOff(d, f.id)) t.signed++;
    else t[f.severity]++;
  }
  return t;
}
