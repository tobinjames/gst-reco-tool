// GST ledgers bound to the section contract. The calculation is engine/ledgers/section.ts (the flow engine, unchanged).
import { lineSig } from '../../engine/ledgers/engine';
import { isLegacyLineKey, lineKeys } from '../../engine/ledgers/linekey';
import { isReviewed } from '../../case/commands';
import { decisionsOf } from '../../case/decisions';
import type { Section } from '../../case/section';
import type { Case } from '../../case/types';
import type { AccMapEntry, LineOverride } from '../../engine/ledgers/engine';
import {
  deriveLedgers,
  ledgersExceptions,
  ledgersItems,
  ledgersSummary,
  type LedgersInputs,
  type LedgersResult,
} from '../../engine/ledgers/section';
import { monthsOf, type BookFile, type PortalLedger } from '../../engine/ledgers/types';
import type { ThreeB } from '../../engine/parse/gstr3b';
import { accountsOf, guessAccount, isGstName } from '../../engine/parse/flowbooks';
import type { Need } from '../../types/section';

export interface LedgersParsed {
  books: BookFile[];
  portal: { file: string; ledger: PortalLedger }[];
  threeB: ThreeB[];
}
export const BOOKS_SLOT = 'gl-dump';
type Saved = { from?: string; to?: string; bal?: LedgersInputs['bal'] };
/** what the old page kept for this client and year (months, entered balances), carried in the case until this section owns it */
const savedOf = (c: Case): Saved => {
  const v = c.setup.legacy[`jjflow:${c.client.gstin || '-'}:${c.client.fy}`];
  return v && typeof v === 'object' ? (v as Saved) : {};
};

export const ledgersSection: Section<LedgersInputs, LedgersResult> = {
  id: 'ledgers',
  title: 'GST ledgers',
  needs(c) {
    const kinds = new Set(c.files.filter(f => f.source === 'portal' && f.status === 'confirmed').map(f => f.kind));
    const out: Need[] = [];
    if (!kinds.has('Portal ledger'))
      out.push({
        what: 'Portal ledgers',
        where: 'GST portal: Ledgers > Electronic Credit, Cash and Liability ledgers, for the whole year',
      });
    if (!c.files.some(f => f.source === BOOKS_SLOT && f.status === 'confirmed'))
      out.push({
        what: 'GST ledgers from the books',
        where: 'Your accounts software: the GST ledgers or a GL dump for the year',
      });
    return out;
  },
  inputs(c, parsed) {
    const p = parsed as LedgersParsed;
    const months = monthsOf(c.client.fy);
    const saved = savedOf(c);
    const accMap: Record<string, AccMapEntry> = {};
    for (const a of accountsOf(p.books)) {
      if (!a.gst) continue;
      const g = guessAccount(a.name);
      const isLedger = p.books.some(b => b.format === 'ledger' && b.ledger === a.name);
      if (isGstName(a.name) || isLedger) accMap[a.name] = { type: g.type, head: g.head } as AccMapEntry;
    }
    for (const d of decisionsOf(c, 'ledgers', 'books-account')) {
      const v = d.value as AccMapEntry & { type: string };
      if (v && v.type === 'ignore') delete accMap[d.key];
      else if (v) accMap[d.key] = v;
    }
    const overrides: Record<string, LineOverride> = {};
    const keys = lineKeys(p.books);
    for (const d of decisionsOf(c, 'ledgers', 'line-change')) {
      const o = d.value as LineOverride;
      const id = keys.idOf.get(d.key);
      if (id) overrides[id] = o;
      else if (isLegacyLineKey(d.key)) {
        // not yet moved to a stable key: only trusted when the line at that position is still the one changed
        const l = keys.lines.get(d.key);
        if (l && (!o.sig || lineSig(l) === o.sig)) overrides[d.key] = o;
      }
    }
    const from = saved.from && months.includes(saved.from) ? saved.from : months[0];
    const to = saved.to && months.includes(saved.to) && saved.to >= from ? saved.to : months[11];
    return {
      fy: c.client.fy,
      from,
      to,
      books: p.books,
      portal: p.portal,
      accMap,
      overrides,
      bal: saved.bal ?? { books: {}, portal: {} },
      threeB: p.threeB,
    };
  },
  derive: deriveLedgers,
  status(r, c, stale, month) {
    const needs = ledgersSection.needs(c);
    if (needs.length) return { state: 'missing-files', text: `Missing: ${needs.map(n => n.what).join(', ')}` };
    if (!r) return { state: 'not-run', text: 'Not run yet' };
    if (stale) return { state: 'out-of-date', text: 'Out of date: files or decisions changed since the last run' };
    const open = ledgersExceptions(r, month).reduce((a, e) => a + e.count, 0);
    if (isReviewed(c, 'ledgers', month)) return { state: 'reviewed', text: 'Reviewed' };
    return open
      ? { state: 'has-exceptions', text: `${open} item(s) need a look` }
      : { state: 'ready-for-review', text: 'Every difference is explained and all cross-checks pass' };
  },
  summary: ledgersSummary,
  exceptions: ledgersExceptions,
  items: ledgersItems,
  reports: [{ id: 'flow-workbook', label: 'GST ledger flow workbook', format: 'xlsx' }],
};
