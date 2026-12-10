// A books file's column mapping, kept with a saved workpaper: stored under its own key, and read back when the file is classified again.
import type { InFile } from '../engine/annual/build';
import { parseBooks, type ManualLayout } from '../engine/parse/flowbooks';
import { readTable } from '../engine/parse/register';

export const bookLayoutKey = (name: string) => `jjbook:${name}`;

/** re-read a books file with the person's columns, and keep the mapping on the file */
export async function applyBookLayout(f: InFile, layout: ManualLayout, bytes: Uint8Array): Promise<void> {
  const rows = (await readTable(f.name, bytes))[0]?.rows ?? [];
  f.books = parseBooks(f.name, rows, f.books?.format === 'ledger' ? f.books.ledger : undefined, layout);
  f.bookLayout = layout;
}
