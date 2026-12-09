// A draft of the open case in the browser (IndexedDB), written on a timer and offered again on reopen. Every function fails soft:
// a browser that blocks IndexedDB (private window, some file pages) just has no drafts.
import type { Case } from '../case/types';

const DB = 'jjcase';
const open = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T | undefined>((res, rej) => {
      const t = db.transaction('kv', mode);
      const q = fn(t.objectStore('kv'));
      t.oncomplete = () => res(q ? q.result : undefined);
      t.onerror = () => rej(t.error);
    });
  } catch {
    return undefined;
  }
}
export const caseId = (c: Case) => `${c.client.gstin}|${c.client.fy}`;
export interface Draft {
  case: Case;
  savedAt: string;
}
export const writeDraft = (c: Case, at: string) =>
  run('readwrite', s => s.put({ case: c, savedAt: at } satisfies Draft, 'draft:' + caseId(c)));
export const readDraft = (id: string) => run<Draft>('readonly', s => s.get('draft:' + id) as IDBRequest<Draft>);
export const clearDraft = (id: string) => run('readwrite', s => s.delete('draft:' + id));
/** every case that has a draft, newest first */
export async function listDrafts(): Promise<Draft[]> {
  const all = await run<Draft[]>('readonly', s => s.getAll() as IDBRequest<Draft[]>);
  return (all ?? []).filter(d => d && d.case).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
