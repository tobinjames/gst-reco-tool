// The new shell, opened with ?ui=case: start screen, menu, top bar with save state, Overview, Files, Set-up.
// The old four-tab page stays the default until this one covers the same work (docs/architecture/target-structure.md, section 8).
import { addFiles, newCase, setFileSource, setFileStatus, setSetup } from '../../case/commands';
import { NewerCaseError } from '../../case/format';
import { fromLegacyState } from '../../case/legacy';
import { readSavedFiles, readState } from '../../case/state';
import type { Case } from '../../case/types';
import { classify } from '../../engine/annual/build/classify';
import { GSTIN_RE } from '../../lib/util';
import { LOADER_VERSION } from '../../lib/version';
import { caseFileName, readCaseFile, writeCaseFile } from '../../io/casefile';
import { caseId, clearDraft, listDrafts, readDraft, writeDraft } from '../../io/draft';
import { takeCaseLock } from '../../io/lock';
import { parsePdf } from '../../io/pdf';
import { createSaver, type Saver } from '../../io/savefile';
import { Reader } from '../../io/xlsx';
import type { InFile, Kind } from '../../types/files';
import { CSS, filesHtml, menuHtml, overviewHtml, setupHtml, startHtml, topBarHtml, type SaveState, type Screen } from './views';

const PORTAL_KINDS: Kind[] = ['GSTR-1', 'GSTR-2B', 'GSTR-3B', 'GSTR-9 (portal)', 'GSTR-9 8A (portal)', 'Portal ledger'];
const BY = 'user';

interface State {
  c: Case | null;
  screen: Screen;
  save: SaveState;
  readOnly: boolean;
  /** file contents by content hash: the case keeps only references */
  bytes: Map<string, Uint8Array>;
  messages: string[];
  saver: Saver;
  releaseLock: () => void;
}
const S: State = {
  c: null,
  screen: 'overview',
  save: { kind: 'new' },
  readOnly: false,
  bytes: new Map(),
  messages: [],
  saver: createSaver(),
  releaseLock: () => undefined,
};
const root = () => document.getElementById('caseApp')!;
const now = () => new Date().toISOString();
const clock = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export async function mountShell() {
  document.body.className = 'case-ui';
  document.body.innerHTML = '<div id="caseApp"></div>';
  // the old page's stylesheet is not wanted here: it would restyle every button and table
  document.querySelectorAll('style, link[rel=stylesheet]').forEach(x => x.remove());
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  window.addEventListener('beforeunload', e => {
    if (S.c && S.save.kind === 'unsaved') e.preventDefault();
  });
  setInterval(() => void autosave(), 60_000);
  await showStart();
}

async function showStart() {
  S.releaseLock();
  S.c = null;
  const drafts = (await listDrafts()).map(d => ({
    id: caseId(d.case),
    label: `${d.case.client.name || d.case.client.gstin} · ${d.case.client.fy}`,
    at: new Date(d.savedAt).toLocaleString(),
  }));
  const y = new Date().getFullYear();
  const fy =
    new Date().getMonth() >= 3
      ? `${y}-${String((y + 1) % 100).padStart(2, '0')}`
      : `${y - 1}-${String(y % 100).padStart(2, '0')}`;
  root().innerHTML = startHtml(drafts, fy);
  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
  $('ncGo').onclick = async () => {
    const gstin = $('ncGstin').value.trim().toUpperCase();
    const fyv = $('ncFy').value.trim();
    const err = document.getElementById('ncErr')!;
    const bad = !GSTIN_RE.test(gstin)
      ? 'That is not a valid GSTIN (15 characters).'
      : !/^\d{4}-\d{2}$/.test(fyv)
        ? 'Write the year like 2025-26.'
        : '';
    err.hidden = !bad;
    err.textContent = bad;
    if (!bad)
      await openCase(newCase({ gstin, fy: fyv, name: $('ncName').value.trim() }, LOADER_VERSION, BY, now()), new Map(), true);
  };
  $('openFile').onchange = async () => {
    const f = $('openFile').files?.[0];
    if (f) await openPicked(f);
  };
  root()
    .querySelectorAll<HTMLElement>('[data-draft]')
    .forEach(b => {
      b.onclick = async () => {
        const d = await readDraft(b.dataset.draft!);
        if (d) await openCase(d.case, new Map(), true, 'unsaved');
      };
    });
}

async function openPicked(f: File) {
  const err = document.getElementById('openErr')!;
  const fail = (m: string) => {
    err.hidden = false;
    err.textContent = m;
  };
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const cf = await readCaseFile(bytes);
    if (cf) return void (await openCase(cf.case, cf.files, false));
    const rd = await Reader.open(bytes);
    const old = await readState(rd);
    if (!old) return fail('This is neither a case file nor a workpaper made by this tool.');
    let c = fromLegacyState(old);
    const saved = await readSavedFiles(rd, old);
    const bytesByHash = new Map<string, Uint8Array>();
    const refs: Parameters<typeof addFiles>[1] = [];
    for (const sf of saved)
      for (const y of await classify(sf.name, sf.bytes, parsePdf)) {
        if (y.kind === 'Unknown' || !y.hash) continue;
        bytesByHash.set(y.hash, y.raw ?? sf.bytes);
        refs.push(refOf(y));
      }
    c = addFiles(c, refs, BY, now());
    await openCase(c, bytesByHash, true, 'unsaved');
  } catch (e) {
    fail(e instanceof NewerCaseError ? e.message : `Could not open this file: ${(e as Error).message}`);
  }
}

function refOf(f: InFile): Parameters<typeof addFiles>[1][number] {
  const portal = PORTAL_KINDS.includes(f.kind);
  return {
    name: f.name,
    kind: f.kind,
    source: portal ? 'portal' : '',
    periods: f.period ? [f.period] : [],
    hash: f.hash ?? '',
    where: 'embedded',
    status: portal ? 'confirmed' : 'needs-confirmation',
  };
}

async function openCase(c: Case, bytes: Map<string, Uint8Array>, fresh: boolean, save: SaveState['kind'] = 'new') {
  S.releaseLock();
  const lock = await takeCaseLock(caseId(c));
  S.releaseLock = lock.release;
  S.readOnly = !lock.ok;
  S.c = c;
  S.bytes = bytes;
  S.screen = 'overview';
  S.messages = [];
  S.save =
    save === 'unsaved' ? { kind: 'unsaved' } : fresh ? { kind: 'new' } : { kind: 'saved', at: clock(), how: 'opened from file' };
  render();
}

function change(fn: (c: Case) => Case) {
  if (!S.c || S.readOnly) return;
  S.c = fn(S.c);
  S.save = { kind: 'unsaved' };
  render();
}
async function autosave() {
  if (S.c && !S.readOnly && S.save.kind === 'unsaved') await writeDraft(S.c, now());
}
async function save(withFiles: boolean) {
  if (!S.c) return;
  const files = withFiles ? S.bytes : undefined;
  const bytes = await writeCaseFile({ ...S.c, app: LOADER_VERSION }, files);
  try {
    const how = await S.saver.save(bytes, caseFileName(S.c));
    if (!withFiles) {
      S.save = { kind: 'saved', at: clock(), how };
      await clearDraft(caseId(S.c));
    }
    render();
  } catch {
    /* the person closed the save dialog: nothing changed */
  }
}

async function addPicked(list: File[]) {
  const msgs: string[] = [];
  const refs: Parameters<typeof addFiles>[1] = [];
  for (const f of list) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    for (const y of await classify(f.name, bytes, parsePdf)) {
      if (y.kind === 'Unknown' || !y.hash) {
        msgs.push(`${y.name}: could not tell what this file is, so it was not added.${y.note ? ' ' + y.note : ''}`);
        continue;
      }
      S.bytes.set(y.hash, y.raw ?? bytes);
      refs.push(refOf(y));
    }
  }
  S.messages = msgs;
  change(c => addFiles(c, refs, BY, now()));
  if (!refs.length) render();
}

function render() {
  const c = S.c;
  if (!c) return void showStart();
  const body =
    S.screen === 'overview'
      ? overviewHtml(c)
      : S.screen === 'files'
        ? filesHtml(c, S.messages)
        : S.screen === 'setup'
          ? setupHtml(c)
          : `<h2>${S.screen}</h2><p class="muted">This section comes in a later step.</p>`;
  root().innerHTML = `<div class="cs-app">${topBarHtml(c, S.save, S.readOnly)}${menuHtml(S.screen)}<main class="cs-main">${body}</main></div>`;
  const el = root();
  el.querySelectorAll<HTMLElement>('[data-go]').forEach(b => (b.onclick = () => ((S.screen = b.dataset.go as Screen), render())));
  (document.getElementById('csSave') as HTMLButtonElement).onclick = () => void save(false);
  (document.getElementById('csExport') as HTMLButtonElement).onclick = () => void save(true);
  (document.getElementById('csClose') as HTMLButtonElement).onclick = () => {
    if (S.save.kind === 'unsaved' && !confirm('There are unsaved changes. Close the case anyway?')) return;
    void showStart();
  };
  const add = document.getElementById('csAdd') as HTMLInputElement | null;
  if (add) add.onchange = () => void addPicked([...(add.files ?? [])]);
  el.querySelectorAll<HTMLSelectElement>('[data-slot]').forEach(
    sel => (sel.onchange = () => sel.value && change(x => setFileSource(x, sel.dataset.slot!, sel.value, BY, now()))),
  );
  el.querySelectorAll<HTMLElement>('[data-file]').forEach(
    b => (b.onclick = () => change(x => setFileStatus(x, b.dataset.file!, b.dataset.st as 'confirmed' | 'excluded', BY, now()))),
  );
  const name = document.getElementById('suName') as HTMLInputElement | null;
  if (name) name.onchange = () => change(x => ({ ...x, client: { ...x.client, name: name.value.trim() } }));
  const freq = document.getElementById('suFreq') as HTMLSelectElement | null;
  if (freq)
    freq.onchange = () => change(x => ({ ...x, client: { ...x.client, frequency: freq.value as Case['client']['frequency'] } }));
  const preset = document.getElementById('suPreset') as HTMLSelectElement | null;
  if (preset)
    preset.onchange = () =>
      change(x => setSetup(x, { matching: { ...x.setup.matching, itc: { preset: preset.value } } }, BY, now()));
}
