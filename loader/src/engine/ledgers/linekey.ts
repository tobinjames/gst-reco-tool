// A books ledger line by what it is, not where it sits in the file: date, voucher type and number, account, party and amounts.
// Two lines that are identical in all of these (a voucher entered twice) are told apart by their order: "#1", "#2".
// A corrected or re-exported ledger therefore keeps the changes made to its lines, however the rows move.
import { lineId, lineSig } from './engine';
import type { BookFile, BookLine } from './types';

export const lineKeyBase = (l: BookLine) => `${lineSig(l)}|${l.party.trim().toLowerCase()}`;
export const isLegacyLineKey = (k: string) => /^B:.+#\d+$/.test(k);

export interface LineKeys {
  /** the stable key of a line, by its engine id (lineId) */
  keyOf: Map<string, string>;
  /** the engine id of the line a stable key names */
  idOf: Map<string, string>;
  /** the engine ids of the lines whose old row-position key `B:file#row` was this */
  lines: Map<string, BookLine>;
}
export function lineKeys(books: BookFile[]): LineKeys {
  const keyOf = new Map<string, string>();
  const idOf = new Map<string, string>();
  const lines = new Map<string, BookLine>();
  const seen = new Map<string, number>();
  for (const b of books)
    for (const l of b.lines) {
      const base = lineKeyBase(l);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const id = lineId(l);
      const k = `${base}#${n}`;
      keyOf.set(id, k);
      idOf.set(k, id);
      lines.set(id, l);
    }
  return { keyOf, idOf, lines };
}
