// Client pack: one zip holding the saved workpaper of every tab for a client and year. Each workpaper carries its own settings,
// choices and source files (state.ts), so dropping the zip into the Loader restores every tab at once; nothing new is stored.
import JSZip from 'jszip';
import type { InFile } from '../types/files';
import type { TabId } from '../app/tabs';

export interface PackEntry {
  tab: TabId;
  name: string;
  bytes: Uint8Array;
  /** built in this session, or a saved workpaper that was dropped in */
  from: 'built' | 'loaded';
}
const built = new Map<string, PackEntry>();
const keyOf = (tab: TabId, gstin: string, fy: string) => `${tab}|${gstin}|${fy}`;
/** called whenever a tab downloads its workpaper */
export function rememberWorkbook(tab: TabId, gstin: string, fy: string, name: string, bytes: Uint8Array) {
  built.set(keyOf(tab, gstin, fy), { tab, name, bytes, from: 'built' });
}
/** the workpaper of each tab for this client and year: built in this session wins over one dropped in earlier */
export function packEntries(files: InFile[], gstin: string, fy: string): PackEntry[] {
  const out = new Map<TabId, PackEntry>();
  for (const f of files) {
    const t = f.saved?.tab as TabId | undefined;
    if (!t || !f.bytes) continue;
    if (f.saved?.gstin && gstin && f.saved.gstin !== gstin) continue;
    if (f.saved?.fy && fy && f.saved.fy !== fy) continue;
    out.set(t, { tab: t, name: f.name, bytes: f.bytes, from: 'loaded' });
  }
  for (const t of ['itc', 'flow', 'revenue', 'annual'] as TabId[]) {
    const b = built.get(keyOf(t, gstin, fy));
    if (b) out.set(t, b);
  }
  return [...out.values()];
}
export async function packZip(entries: PackEntry[]): Promise<Uint8Array> {
  const z = new JSZip();
  for (const e of entries) z.file(e.name, e.bytes);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
export const packName = (gstin: string, fy: string) => `Client_Pack_${gstin || 'client'}_${fy}.zip`;
