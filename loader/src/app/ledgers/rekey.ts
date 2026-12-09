// Changes made to ledger lines by an older version were keyed by row position (`B:<file>#<row>`). Once the books ledgers are
// loaded, each is moved to the line's stable key (see engine/ledgers/linekey.ts): the old decision is undone and a new one
// made, so the history shows it. A change is only moved when the line at that position still looks like the one changed
// (same signature) or, failing that, one line in the books has that signature; otherwise it stays and is reported as
// "no longer applies".
import { decide, undo } from '../../case/commands';
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import { lineSig } from '../../engine/ledgers/engine';
import { isLegacyLineKey, lineKeyBase, lineKeys } from '../../engine/ledgers/linekey';
import type { BookFile } from '../../engine/ledgers/types';

export function rekeyLineChanges(c: Case, books: BookFile[], by: string, at: string): Case {
  const old = decisionsOf(c, 'ledgers', 'line-change').filter(d => isLegacyLineKey(d.key));
  if (!old.length) return c;
  const keys = lineKeys(books);
  const bySig = new Map<string, string[]>();
  for (const [id, l] of keys.lines) bySig.set(lineSig(l), [...(bySig.get(lineSig(l)) ?? []), id]);
  let out = c;
  for (const d of old) {
    const sig = (d.value as { sig?: string } | null)?.sig;
    const at0 = keys.lines.get(d.key);
    let id: string | undefined;
    if (at0 && (!sig || lineSig(at0) === sig)) id = d.key;
    else if (sig && bySig.get(sig)?.length === 1) id = bySig.get(sig)![0];
    const k = id && keys.keyOf.get(id);
    if (!k) continue;
    out = decide(
      undo(out, d.id, by, at),
      { section: 'ledgers', kind: 'line-change', key: k, value: d.value, remark: d.remark },
      by,
      at,
    );
  }
  return out;
}
export { lineKeyBase };
