// Which decisions count, and how they become the inputs the engines take today.
import type { CatChoice } from '../engine/purchases/gstr9cat';
import type { Decisions } from '../types/build';
import type { Case, Decision, DecisionKind, SectionId } from './types';

/** the decisions in force: an undone decision is out, an undo of an undo brings it back, and for one item the last decision wins.
 *  Returned in the order they were made. */
export function effective(decisions: Decision[]): Decision[] {
  const undone = new Set<string>();
  const active: Decision[] = [];
  for (let i = decisions.length - 1; i >= 0; i--) {
    const d = decisions[i];
    if (undone.has(d.id)) continue;
    if (d.undoes) undone.add(d.undoes);
    else active.push(d);
  }
  active.reverse();
  const last = new Map<string, Decision>();
  for (const d of active) last.set(`${d.section}|${d.kind}|${d.key}`, d);
  return active.filter(d => last.get(`${d.section}|${d.kind}|${d.key}`) === d);
}

export const decisionsOf = (c: Case, section?: SectionId, kind?: DecisionKind) =>
  effective(c.decisions).filter(d => (!section || d.section === section) && (!kind || d.kind === kind));

/** a decision whose item is not in the current results ("no longer applies"): the caller passes the keys it can see */
export const orphans = (c: Case, section: SectionId, keysNow: Set<string>) =>
  decisionsOf(c, section).filter(d => !keysNow.has(d.key));

/** the purchases or sales decisions in the shape the matching engines take (Decisions in types/build.ts) */
export function toEngineDecisions(c: Case, section: 'purchases' | 'sales'): Decisions {
  const out: Decisions = { manual: new Map(), keepApart: new Set(), rcm: new Set(), cat: new Map() };
  for (const d of decisionsOf(c, section)) {
    const v = d.value as { b?: string[]; r?: string[] } | string | CatChoice | undefined;
    if (d.kind === 'match') {
      const m = v as { b?: string[]; r?: string[] };
      out.manual.set(d.key, { b: new Set(m?.b ?? []), r: new Set(m?.r ?? []) });
    } else if (d.kind === 'keep-apart') out.keepApart.add(d.key);
    else if (d.kind === 'rcm') out.rcm!.add(d.key);
    else if (d.kind === 'ineligible') out.rcm!.add('INELIG:' + d.key);
    else if (d.kind === 'blocked') out.rcm!.add('BLOCKED:' + d.key);
    else if (d.kind === 'urd') out.rcm!.add((v === 'URDN' ? 'URDN:' : 'URD:') + d.key);
    else if (d.kind === 'category') out.cat!.set(d.key, v as CatChoice);
  }
  return out;
}
