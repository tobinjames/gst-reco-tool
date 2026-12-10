// The only ways a Case changes. Each takes the case and returns a new one (the old one is not touched), records history, and
// is deterministic: the caller supplies who and when.
import { effective } from './decisions';
import type { Case, CaseEvent, Decision, DecisionKind, FileRef, FileStatus, SectionId } from './types';
import { CASE_FORMAT } from './format';

export type Client = Case['client'];

export function newCase(client: Partial<Client> & { gstin: string; fy: string }, app: string, by: string, at: string): Case {
  return {
    format: CASE_FORMAT,
    app,
    client: { name: '', frequency: 'monthly', ...client },
    files: [],
    setup: { matching: {}, ignored: {}, legacy: {} },
    decisions: [],
    reviews: [],
    notes: [],
    history: [{ at, by, what: 'case created', detail: `${client.gstin} ${client.fy}` }],
  };
}
const log = (c: Case, e: CaseEvent): Case => ({ ...c, history: [...c.history, e] });

export function addFiles(
  c: Case,
  refs: (Omit<FileRef, 'id' | 'status'> & { status?: FileStatus })[],
  by: string,
  at: string,
): Case {
  let n = c.files.length;
  const added = refs.map(r => ({ ...r, id: `f${++n}`, status: r.status ?? ('confirmed' as FileStatus) }));
  // the same content already in the case is not added twice
  const fresh = added.filter(a => !c.files.some(f => f.hash === a.hash && f.status !== 'replaced'));
  return log({ ...c, files: [...c.files, ...fresh] }, { at, by, what: 'files added', detail: fresh.map(f => f.name).join(', ') });
}
export function setFileStatus(c: Case, fileId: string, status: FileStatus, by: string, at: string): Case {
  const f = c.files.find(x => x.id === fileId);
  if (!f) throw new Error(`No file ${fileId} in the case`);
  return log(
    { ...c, files: c.files.map(x => (x.id === fileId ? { ...x, status } : x)) },
    { at, by, what: `file ${status}`, detail: f.name },
  );
}
/** the person chose the books slot a file belongs to (or sets it right): the file becomes confirmed */
export function setFileSource(c: Case, fileId: string, source: string, by: string, at: string): Case {
  const f = c.files.find(x => x.id === fileId);
  if (!f) throw new Error(`No file ${fileId} in the case`);
  return log(
    { ...c, files: c.files.map(x => (x.id === fileId ? { ...x, source, status: 'confirmed' as FileStatus } : x)) },
    { at, by, what: 'file slot set', detail: `${f.name} → ${source}` },
  );
}
/** a new copy of a file takes the place of an old one: the old stays in the list as 'replaced' */
export function replaceFile(c: Case, fileId: string, next: Omit<FileRef, 'id' | 'status'>, by: string, at: string): Case {
  const old = setFileStatus(c, fileId, 'replaced', by, at);
  return addFiles(old, [next], by, at);
}

export function setSetup(
  c: Case,
  part: Partial<Pick<Case['setup'], 'matching' | 'ignored' | 'mapping' | 'purchases'>>,
  by: string,
  at: string,
): Case {
  return log({ ...c, setup: { ...c.setup, ...part } }, { at, by, what: 'set-up changed', detail: Object.keys(part).join(', ') });
}

export interface NewDecision {
  section: SectionId;
  kind: DecisionKind;
  key: string;
  value?: unknown;
  remark?: string;
}
export function decide(c: Case, d: NewDecision, by: string, at: string): Case {
  const dec: Decision = { id: `d${c.decisions.length + 1}`, by, at, value: null, ...d };
  return { ...c, decisions: [...c.decisions, dec] };
}
/** set what a screen control chose for one item: a value records a decision (the last one for the item wins); `null` takes the
 *  decision in force back (an undo line), or does nothing when there is none. The same value again changes nothing. */
export function setDecision(c: Case, d: Omit<NewDecision, 'value'>, value: unknown, by: string, at: string): Case {
  const cur = effective(c.decisions).find(x => x.section === d.section && x.kind === d.kind && x.key === d.key);
  if (value === null) return cur ? undo(c, cur.id, by, at) : c;
  if (cur && JSON.stringify(cur.value) === JSON.stringify(value)) return c;
  return decide(c, { ...d, value }, by, at);
}
/** the same decision for many items at once (a bulk action): one setDecision per item, so each keeps its own undo line and an item that
 *  already has the value is left alone. `value` null takes the decisions of that kind back. */
export function bulkDecide(
  c: Case,
  items: { section: SectionId; kind: DecisionKind; key: string }[],
  value: unknown,
  by: string,
  at: string,
): Case {
  return items.reduce((x, d) => setDecision(x, d, value, by, at), c);
}
/** reverse a decision (or an earlier undo, which brings the decision back) */
export function undo(c: Case, decisionId: string, by: string, at: string): Case {
  const t = c.decisions.find(d => d.id === decisionId);
  if (!t) throw new Error(`No decision ${decisionId} in the case`);
  const dec: Decision = {
    id: `d${c.decisions.length + 1}`,
    section: t.section,
    kind: t.kind,
    key: t.key,
    value: null,
    by,
    at,
    undoes: t.id,
  };
  return { ...c, decisions: [...c.decisions, dec] };
}
export function markReviewed(
  c: Case,
  section: SectionId,
  month: string | undefined,
  reviewed: boolean,
  by: string,
  at: string,
): Case {
  return log(
    { ...c, reviews: [...c.reviews, { section, month, reviewed, by, at }] },
    { at, by, what: reviewed ? 'marked reviewed' : 'review withdrawn', detail: `${section}${month ? ' ' + month : ''}` },
  );
}
/** whether a section (and month) stands reviewed: the last entry for it wins */
export function isReviewed(c: Case, section: SectionId, month?: string): boolean {
  for (let i = c.reviews.length - 1; i >= 0; i--) {
    const r = c.reviews[i];
    if (r.section === section && r.month === month) return r.reviewed;
  }
  return false;
}
export function addNote(c: Case, scope: string, text: string, by: string, at: string): Case {
  return { ...c, notes: [...c.notes, { id: `n${c.notes.length + 1}`, scope, text, by, at }] };
}

/** the next free match code (M001, M002...) in a section: after every code ever used there, undone ones included, so a code is never reused */
export function nextMatchCode(c: Case, section: SectionId): string {
  let max = 0;
  for (const d of c.decisions) {
    const m = d.section === section && d.kind === 'match' ? /^M(\d+)$/.exec(d.key) : null;
    if (m) max = Math.max(max, +m[1]);
  }
  return `M${String(max + 1).padStart(3, '0')}`;
}
/** pair books documents with documents of the other side by hand (the ids are item keys); returns the case and the code used */
export function matchByHand(c: Case, section: SectionId, books: string[], other: string[], by: string, at: string): Case {
  if (!books.length || !other.length) throw new Error('Pick at least one document on each side to match.');
  return decide(c, { section, kind: 'match', key: nextMatchCode(c, section), value: { b: books, r: other } }, by, at);
}

/** the next free id for a reversal line (V001, V002...) */
export function nextReversalKey(c: Case): string {
  let max = 0;
  for (const d of c.decisions) {
    const m = d.section === 'purchases' && d.kind === 'reversal' ? /^V(\d+)$/.exec(d.key) : null;
    if (m) max = Math.max(max, +m[1]);
  }
  return `V${String(max + 1).padStart(3, '0')}`;
}
