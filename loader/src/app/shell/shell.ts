// The new shell, opened with ?ui=case: start screen, menu, top bar with save state, Overview, Files, Set-up.
// The old four-tab page stays the default until this one covers the same work (docs/architecture/target-structure.md, section 8).
import {
  addFiles,
  addNote,
  bulkDecide,
  decide,
  markReviewed,
  matchByHand,
  nextReversalKey,
  isReviewed,
  undo,
  newCase,
  setFileSource,
  setDecision,
  setFileStatus,
  setSetup,
} from '../../case/commands';
import { NewerCaseError } from '../../case/format';
import { fromLegacyState } from '../../case/legacy';
import { readSavedFiles, readState } from '../../case/state';
import type { Case, DecisionKind, SectionId } from '../../case/types';
import { classify } from '../../engine/annual/build/classify';
import { GSTIN_RE, esc, nowTxt } from '../../lib/util';
import { LOADER_VERSION } from '../../lib/version';
import { createAsyncCache, createCache } from '../../case/section';
import templateUrl from '../../../template/GST_Annual_Return_Workbook.xlsx?inline';
import { annualHash, deriveAnnual } from '../../engine/annual/section';
import { generate9 } from '../../engine/annual/gen9';
import { jsonPanel } from '../annual/json';
import { gather, loadAnnual } from '../annual/load';
import { annualDef } from '../annual/def';
import { annualSection, type AnnualParsed } from '../annual/section';
import { lineOk, type RevLine } from '../purchases/reversals';
import { buildItcFromCase, itcFileName } from '../review/itc';
import { flowWorkbookFromCase } from '../review/flow';
import { revenueWorkbookFromCase } from '../review/revenue';
import { reviewHtml } from './review';
import itcTemplateUrl from '../../../template/ITC_Recon_Template.xlsx?inline';
import { derivePurchases } from '../../engine/purchases/section';
import { deriveSales } from '../../engine/sales/section';
import { deriveLedgers } from '../../engine/ledgers/section';
import { hashOf } from '../../lib/hash';
import { loadPurchases } from '../purchases/load';
import { sourceHtml } from '../purchases/ledger';
import { supplierRows } from '../purchases/suppliers-tab';
import { urdKeys } from '../../engine/purchases/recon';
import { decisionsOf } from '../../case/decisions';
import { matchCardHtml } from '../purchases/matchui';
import { applyMapChange, mappingHtml, type MapChange, type TwoBInfo } from '../purchases/mapping';
import type { RegPreview } from '../../engine/parse/regrows';
import { purchasesDef } from '../purchases/def';
import { purchasesSection, type PurchasesParsed } from '../purchases/section';
import { loadLedgers } from '../ledgers/load';
import { rekeyLineChanges } from '../ledgers/rekey';
import { ledgersDef } from '../ledgers/def';
import { ledgersSection, type LedgersParsed } from '../ledgers/section';
import { loadSales } from '../sales/load';
import { salesDef } from '../sales/def';
import { salesSection, type SalesParsed } from '../sales/section';
import { initialUi, sectionHtml, type SectionUi } from '../section-view';
import { caseFileName, readCaseFile, writeCaseFile } from '../../io/casefile';
import { caseId, clearDraft, listDrafts, readDraft, writeDraft } from '../../io/draft';
import { takeCaseLock } from '../../io/lock';
import { parsePdf } from '../../io/pdf';
import { is1AName } from '../../engine/parse/gstr1';
import { createSaver, type Saver } from '../../io/savefile';
import { Reader } from '../../io/xlsx';
import type { InFile, Kind } from '../../types/files';
import { applyPrefs, setPref } from './prefs';
import { storeSettings } from '../matching';
import { readMatchForm } from '../purchases/matchui';
import { CSS, filesHtml, menuHtml, overviewHtml, setupHtml, startHtml, topBarHtml, type SaveState, type Screen } from './views';

const PORTAL_KINDS: Kind[] = [
  'GSTR-1',
  'GSTR-2B',
  'GSTR-3B',
  'GSTR-9 (portal)',
  'GSTR-9 8A (portal)',
  'GSTR-9C (filed)',
  'Portal ledger',
];
const BY = 'user';

/** what a section's load gives back (the purchases load adds what the mapping screen shows) */
type Loaded0 = { parsed: unknown; problems: string[]; warnings: string[]; registers?: RegPreview[]; twoB?: TwoBInfo };
type SectionKey = 'purchases' | 'sales' | 'ledgers' | 'annual';
type Items = { items: { key: string; month: string }[] };
/** a section as the shell runs it: read its files, derive, draw (typed inside, plain here) */
interface Run {
  load(c: Case): Promise<Loaded0>;
  derive(c: Case, parsed: unknown): Items | Promise<Items>;
  downloads(c: Case, r: Items | null): { label: string; name: string; bytes: Uint8Array }[];
  /** a dropped file turned into something to show (and maybe a text file to download) */
  tool?(id: string, bytes: Uint8Array): Promise<{ html: string; text?: { name: string; text: string }; needsAck?: boolean }>;
  html(c: Case, r: Items | null, ui: SectionUi, problems: string[], warnings: string[], extra?: string): string;
}
interface SecState {
  ui: SectionUi;
  loaded: Loaded0 | null;
  loadedKey: string;
  result: Items | null;
}
const freshSec = (): Record<SectionKey, SecState> => ({
  purchases: { ui: initialUi(), loaded: null, loadedKey: '', result: null },
  sales: { ui: initialUi(), loaded: null, loadedKey: '', result: null },
  ledgers: { ui: initialUi(), loaded: null, loadedKey: '', result: null },
  annual: { ui: initialUi(), loaded: null, loadedKey: '', result: null },
});
function makeRuns(): Record<SectionKey, Run> {
  const pc = createCache(hashOf, derivePurchases);
  const sc = createCache(hashOf, deriveSales);
  const lc = createCache(hashOf, deriveLedgers);
  const ac = createAsyncCache(annualHash, deriveAnnual);
  let tpl: Promise<Uint8Array> | null = null;
  const template = () => (tpl ||= fetch(templateUrl).then(async r => new Uint8Array(await r.arrayBuffer())));
  return {
    purchases: {
      load: c => loadPurchases(c, S.bytes, S.parsed, parsePdf),
      derive: (c, p) => pc.get(purchasesSection.inputs(c, p as PurchasesParsed)).r,
      html: (c, r, ui, pr, w, x) => sectionHtml(purchasesDef, c, r as ReturnType<typeof derivePurchases> | null, ui, pr, w, x),
      downloads: () => [],
    },
    sales: {
      load: c => loadSales(c, S.bytes, S.parsed, parsePdf),
      derive: (c, p) => sc.get(salesSection.inputs(c, p as SalesParsed)).r,
      html: (c, r, ui, pr, w) => sectionHtml(salesDef, c, r as ReturnType<typeof deriveSales> | null, ui, pr, w),
      downloads: () => [],
    },
    ledgers: {
      load: c => loadLedgers(c, S.bytes, S.parsed, parsePdf),
      derive: (c, p) => lc.get(ledgersSection.inputs(c, p as LedgersParsed)).r,
      html: (c, r, ui, pr, w) => sectionHtml(ledgersDef, c, r as ReturnType<typeof deriveLedgers> | null, ui, pr, w),
      downloads: () => [],
    },
    annual: {
      load: c => loadAnnual(c, S.bytes, S.parsed, parsePdf, template),
      derive: (c, p) => ac.get(annualSection.inputs(c, p as AnnualParsed)).r,
      html: (c, r, ui, pr, w) => sectionHtml(annualDef, c, r as Awaited<ReturnType<typeof deriveAnnual>> | null, ui, pr, w),
      downloads: (c, r) => (r ? (annualDef.downloads?.(c, r as Awaited<ReturnType<typeof deriveAnnual>>) ?? []) : []),
      tool: async (_id, bytes) => {
        const p = jsonPanel(await generate9(bytes, await template()));
        return { html: p.html, text: p.download ?? undefined, needsAck: p.needsAck };
      },
    },
  };
}
const isSection = (x: string): x is SectionKey => x === 'purchases' || x === 'sales' || x === 'ledgers' || x === 'annual';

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
  /** classified files by content hash (so a file is read once) */
  parsed: Map<string, InFile>;
  sec: Record<SectionKey, SecState>;
  runs: Record<SectionKey, Run>;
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
  parsed: new Map(),
  sec: freshSec(),
  runs: makeRuns(),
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
  const font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap';
  document.head.appendChild(font);
  applyPrefs();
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
    periods: f.period && !(f.kind === 'GSTR-1' && is1AName(f.name)) ? [f.period] : [], // a GSTR-1A is not the month's return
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
  S.parsed = new Map();
  S.sec = freshSec();
  S.runs = makeRuns();
  S.save =
    save === 'unsaved' ? { kind: 'unsaved' } : fresh ? { kind: 'new' } : { kind: 'saved', at: clock(), how: 'opened from file' };
  render();
}

function change(fn: (c: Case) => Case) {
  if (!S.c || S.readOnly) return;
  S.c = fn(S.c);
  S.save = { kind: 'unsaved' };
  render();
  if (isSection(S.screen)) void refreshSection(S.screen);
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
      S.parsed.set(y.hash, y);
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
          : S.screen === 'review'
            ? reviewHtml(c)
            : isSection(S.screen)
              ? S.runs[S.screen].html(
                  c,
                  S.sec[S.screen].result,
                  S.sec[S.screen].ui,
                  S.sec[S.screen].loaded?.problems ?? [],
                  S.sec[S.screen].loaded?.warnings ?? [],
                )
              : `<h2>${S.screen}</h2><p class="muted">This section comes in a later step.</p>`;
  root().innerHTML = `<div class="cs-app">${topBarHtml(c, S.save, S.readOnly)}${menuHtml(S.screen)}<main class="cs-main">${body}</main></div>`;
  const el = root();
  el.querySelectorAll<HTMLElement>('[data-go]').forEach(
    b =>
      (b.onclick = () => ((S.screen = b.dataset.go as Screen), render(), isSection(S.screen) && void refreshSection(S.screen))),
  );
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
  el.querySelectorAll<HTMLButtonElement>('[data-pref]').forEach(b => {
    b.onclick = () => {
      setPref(b.dataset.pref as 'density' | 'text', b.dataset.v ?? '');
      render();
    };
  });
  wireMatchCard();
  if (isSection(S.screen)) wireSection(el, S.screen);
  if (S.screen === 'review') wireReview(el);
}

/** the matching-rules card (Set-up and the Purchases "Match settings" tab) */
function wireMatchCard() {
  const ms = document.getElementById('msCard');
  if (!ms) return;
  const save = (preset?: string) =>
    change(x =>
      setSetup(x, { matching: { ...x.setup.matching, itc: storeSettings(x, 'itc', readMatchForm(ms, x, preset)) } }, BY, now()),
    );
  ms.querySelectorAll<HTMLButtonElement>('[data-ms-preset]').forEach(b => (b.onclick = () => save(b.dataset.msPreset)));
  ms.querySelectorAll<HTMLElement>('[data-ms],[data-ms-rule]').forEach(i => (i.onchange = () => save()));
}

/** read the files and derive a section when its screen opens or the files change; decisions only re-derive */
async function refreshSection(id: SectionKey) {
  const c = S.c;
  if (!c) return;
  const st = S.sec[id];
  // the register mappings are part of what the files are read with
  const key = hashOf([c.files.filter(f => f.status === 'confirmed').map(f => [f.hash, f.source]), c.setup.mapping ?? null]);
  if (key !== st.loadedKey) {
    st.loadedKey = key;
    st.loaded = await S.runs[id].load(c);
    if (id === 'ledgers' && st.loaded.parsed && !S.readOnly) {
      // changes to ledger lines made by an older version are keyed by row position: move them to the line's own key
      const next = rekeyLineChanges(c, (st.loaded.parsed as LedgersParsed).books, BY, now());
      if (next !== c) return void change(() => next);
    }
  }
  try {
    st.result = st.loaded?.parsed ? await S.runs[id].derive(c, st.loaded.parsed) : null;
  } catch (e) {
    st.result = null;
    st.loaded = { parsed: null, problems: [`Could not work this out: ${(e as Error).message}`], warnings: [] };
  }
  if (S.screen === id && S.c === c) renderBody(id);
}
function renderBody(id: SectionKey) {
  const c = S.c;
  const main = root().querySelector('.cs-main');
  if (!c || !main) return;
  const st = S.sec[id];
  // the parts of the Purchases screen that need more than the results: the file mapping and the matching rules
  const extra =
    id !== 'purchases'
      ? ''
      : st.ui.tab === 'data'
        ? sourceHtml(c) + mappingHtml(st.loaded?.registers ?? [], st.loaded?.twoB ?? null, st.loaded?.warnings ?? [])
        : st.ui.tab === 'rules'
          ? matchCardHtml(c)
          : '';
  main.innerHTML = S.runs[id].html(c, st.result, st.ui, st.loaded?.problems ?? [], st.loaded?.warnings ?? [], extra);
  wireSection(root(), id);
}
function wireSection(el: HTMLElement, id: SectionKey) {
  const ui = S.sec[id].ui;
  const again = () => renderBody(id);
  const month = document.getElementById('pcMonth') as HTMLSelectElement | null;
  if (month) month.onchange = () => ((ui.month = month.value), (ui.limit = 200), again());
  const rev = document.getElementById('pcReview');
  if (rev)
    rev.onclick = () =>
      change(x => markReviewed(x, id, ui.month || undefined, !isReviewed(x, id, ui.month || undefined), BY, now()));
  el.querySelectorAll<HTMLElement>('[data-drill]').forEach(
    b =>
      (b.onclick = () => {
        const f = JSON.parse(b.dataset.drill!) as { status?: string[]; gstin?: string };
        ui.status = f.status ?? null;
        ui.gstin = f.gstin ?? null;
        ui.limit = 200;
        if (id === 'purchases') ui.tab = 'invoices'; // the items it points to
        again();
      }),
  );
  const clear = document.getElementById('pcClear');
  if (clear) clear.onclick = () => ((ui.status = null), (ui.gstin = null), again());
  const search = document.getElementById('pcSearch') as HTMLInputElement | null;
  if (search) {
    // filter as the person types; the screen is drawn again, so the cursor is put back
    let t: ReturnType<typeof setTimeout> | undefined;
    search.oninput = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        ui.search = search.value;
        ui.limit = 200;
        again();
        const s2 = document.getElementById('pcSearch') as HTMLInputElement | null;
        s2?.focus();
        s2?.setSelectionRange(s2.value.length, s2.value.length);
      }, 250);
    };
  }
  el.querySelectorAll<HTMLElement>('[data-tab]').forEach(b => (b.onclick = () => ((ui.tab = b.dataset.tab ?? ''), again())));
  const status = document.getElementById('pcStatus') as HTMLSelectElement | null;
  if (status) status.onchange = () => ((ui.status = status.value ? [status.value] : null), (ui.limit = 200), again());
  el.querySelectorAll<HTMLElement>('[data-sort]').forEach(b => {
    b.onclick = () => {
      const col = +(b.dataset.sort ?? 0);
      ui.sort = ui.sort?.col === col ? (ui.sort.dir === 1 ? { col, dir: -1 } : null) : { col, dir: 1 };
      again();
    };
  });
  el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-xf]').forEach(i => {
    const k = i.dataset.xf!;
    const set = () => {
      const v = i instanceof HTMLInputElement && i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value;
      if (v) ui.xf[k] = v;
      else delete ui.xf[k];
      ui.limit = 200;
      again();
    };
    const typed = i instanceof HTMLInputElement && (i.type === 'text' || i.type === 'number' || i.type === '');
    if (!typed) i.onchange = set;
    else {
      // text and number filters work while typing; the screen is drawn again, so the cursor is put back
      let t: ReturnType<typeof setTimeout> | undefined;
      i.oninput = () => {
        clearTimeout(t);
        t = setTimeout(() => {
          set();
          const again2 = document.querySelector<HTMLInputElement>(`[data-xf="${k}"]`);
          again2?.focus();
          again2?.setSelectionRange?.(again2.value.length, again2.value.length);
        }, 250);
      };
    }
  });
  const xfClear = document.getElementById('xfClear');
  if (xfClear)
    xfClear.onclick = () => ((ui.xf = Object.fromEntries(Object.entries(ui.xf).filter(([k]) => k.startsWith('sup_')))), again());
  const supClear = document.getElementById('supClear');
  if (supClear)
    supClear.onclick = () => (
      (ui.xf = Object.fromEntries(Object.entries(ui.xf).filter(([k]) => !k.startsWith('sup_')))), again()
    );
  if (id === 'purchases') wireSuppliers(el, ui, again);
  wireBulk(el, id, ui, again);
  wireMatchCard();
  const more = document.getElementById('pcMore');
  if (more) more.onclick = () => ((ui.limit += 400), again());
  el.querySelectorAll<HTMLSelectElement>('[data-act]').forEach(
    sel =>
      (sel.onchange = () =>
        sel.value &&
        change(x => setDecision(x, { section: id, kind: sel.value as DecisionKind, key: sel.dataset.act! }, true, BY, now()))),
  );
  el.querySelectorAll<HTMLElement>('[data-dl]').forEach(
    b =>
      (b.onclick = () => {
        const d = S.runs[id].downloads(S.c!, S.sec[id].result)[+b.dataset.dl!];
        if (!d) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([d.bytes as BufferSource], { type: 'application/octet-stream' }));
        a.download = d.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }),
  );
  el.querySelectorAll<HTMLInputElement>('[data-tool]').forEach(
    inp =>
      (inp.onchange = async () => {
        const f = inp.files?.[0];
        const out = document.getElementById('csToolOut');
        if (!f || !out) return;
        out.innerHTML = '<span class="muted">Reading the workbook…</span>';
        try {
          const r = await S.runs[id].tool!(inp.dataset.tool!, new Uint8Array(await f.arrayBuffer()));
          out.innerHTML = r.html;
          const dl = out.querySelector<HTMLElement>('[data-json-dl]');
          const wrap = document.getElementById('csJsonWrap');
          const ack = document.getElementById('csAck') as HTMLInputElement | null;
          if (ack && wrap) ack.onchange = () => (wrap.hidden = !ack.checked);
          if (dl && r.text)
            dl.onclick = () => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([r.text!.text], { type: 'application/json' }));
              a.download = r.text!.name;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            };
        } catch (e) {
          out.innerHTML = `<p class="cs-msg">${esc((e as Error).message)}</p>`;
        }
      }),
  );
  el.querySelectorAll<HTMLElement>('[data-undo]').forEach(
    b => (b.onclick = () => change(x => undo(x, b.dataset.undo!, BY, now()))),
  );
  wireDecisions(el);
  if (id === 'purchases') wireMapping(el);
  el.querySelectorAll<HTMLElement>('[data-source]').forEach(
    b =>
      (b.onclick = () =>
        change(x =>
          setSetup(
            x,
            { purchases: { ...(x.setup.purchases ?? {}), source: b.dataset.source as 'register' | 'ledger' } },
            BY,
            now(),
          ),
        )),
  );
  el.querySelectorAll<HTMLElement>('tr[data-line]').forEach(tr => {
    const meta = JSON.parse(tr.dataset.line!) as { key: string; sig: string };
    const field = <T extends HTMLElement>(cls: string) => tr.querySelector<T>(`.${cls}`)!;
    const save = () => {
      const bucket = field<HTMLSelectElement>('lnBucket').value;
      const period = field<HTMLSelectElement>('lnMonth').value;
      const remark = field<HTMLInputElement>('lnRemark').value.trim();
      const value =
        bucket || period
          ? { ...(bucket ? { bucket } : {}), ...(period ? { period } : {}), ...(remark ? { remark } : {}), sig: meta.sig }
          : null;
      change(x => setDecision(x, { section: 'ledgers', kind: 'line-change', key: meta.key }, value, BY, now()));
    };
    for (const cls of ['lnBucket', 'lnMonth', 'lnRemark']) field(cls).onchange = save;
  });
  const addRev = document.getElementById('rvAddLine');
  if (addRev)
    addRev.onclick = () => {
      const val = (i: string) => (document.getElementById(i) as HTMLInputElement | HTMLSelectElement).value;
      const line: RevLine = {
        period: val('rvMonth'),
        rule: val('rvRule'),
        narration: val('rvNarr').trim(),
        amt: [0, 1, 2, 3].map(k => Math.round((parseFloat(val(`rvAmt${k}`).replace(/,/g, '')) || 0) * 100) / 100),
      };
      if (!lineOk(line)) {
        document.getElementById('rvLineErr')!.textContent = 'A reversal needs a month, a rule and an amount.';
        return;
      }
      change(x => decide(x, { section: 'purchases', kind: 'reversal', key: nextReversalKey(x), value: line }, BY, now()));
    };
  const catSet = document.getElementById('catSet');
  if (catSet) {
    const val = (i: string) => (document.getElementById(i) as HTMLSelectElement).value;
    catSet.onclick = () => {
      const key = val('catItem');
      const v = { nature: val('catNature'), treatment: val('catTreat'), position: val('catPos') };
      const choice = Object.fromEntries(Object.entries(v).filter(([, x]) => x));
      if (key && Object.keys(choice).length)
        change(x => setDecision(x, { section: 'purchases', kind: 'category', key }, choice, BY, now()));
    };
    document.getElementById('catClear')!.onclick = () => {
      const key = val('catItem');
      if (key) change(x => setDecision(x, { section: 'purchases', kind: 'category', key }, null, BY, now()));
    };
  }
  const pairBtn = document.getElementById('pcPair') as HTMLButtonElement | null;
  if (pairBtn) {
    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[data-pair]')];
    const chosen = (side: string) => boxes.filter(b => b.checked && b.dataset.side === side).map(b => b.dataset.pair!);
    const sync = () => (pairBtn.disabled = !chosen('books').length || !chosen('other').length);
    boxes.forEach(b => (b.onchange = sync));
    pairBtn.onclick = () => change(x => matchByHand(x, id, chosen('books'), chosen('other'), BY, now()));
  }
}
type DecAttr = { section: SectionId; kind: DecisionKind; key: string; value?: unknown; wrap?: string };
/** controls that record a decision: a select (an empty choice takes the decision back) or a button (its own value; null takes it back) */
/** the "Data & mapping" controls: each change is stored under the register's signature and the file is read again */
function wireMapping(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>('.rmap').forEach(box => {
    const sig = box.dataset.sig ?? '';
    const cur = S.sec.purchases.loaded?.registers?.find(r => r.sig === sig);
    if (!cur) return;
    const apply = (ch: MapChange) =>
      change(x => {
        const next = applyMapChange(x.setup.mapping?.[sig], cur, ch);
        const mapping = { ...(x.setup.mapping ?? {}) };
        if (next) mapping[sig] = next;
        else delete mapping[sig];
        return setSetup(x, { mapping }, BY, now());
      });
    box.querySelectorAll<HTMLSelectElement | HTMLInputElement | HTMLButtonElement>('[data-rmap]').forEach(i => {
      const kind = i.dataset.rmap;
      const row = i.closest('tr');
      const colsOfRow = () => (row?.dataset.cols ? row.dataset.cols.split(',').map(Number) : []);
      const id = i.dataset.id ?? '';
      const multi = kind === 'add';
      if (kind === 'reset') i.onclick = () => apply({ t: 'reset' });
      else
        i.onchange = () => {
          const v = (i as HTMLSelectElement).value;
          if (kind === 'sheet') apply({ t: 'sheet', v: +v });
          else if (kind === 'header') apply({ t: 'header', v: Math.max(0, Math.round(+v) - 1) });
          else if (kind === 'default') apply({ t: 'default', k: i.dataset.k as 'itcType' | 'status' | 'purNoGstin', v });
          else if (kind === 'field') apply({ t: 'field', id, cols: v === '' ? [] : [+v], multi: false });
          else if (multi && v !== '') apply({ t: 'field', id, cols: [...colsOfRow(), +v], multi: true });
        };
    });
    box.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach(b => {
      b.onclick = () => {
        const row = b.closest('tr');
        const id = (row?.querySelector('[data-rmap=add]') as HTMLElement | null)?.dataset.id ?? '';
        const cols = (row?.dataset.cols ?? '')
          .split(',')
          .map(Number)
          .filter(j => j !== +(b.dataset.rm ?? -1));
        apply({ t: 'field', id, cols, multi: true });
      };
    });
  });
}
/** the Suppliers tab: tick suppliers, one action for all their invoices, and open a supplier's invoices */
function wireSuppliers(el: HTMLElement, ui: SectionUi, again: () => void) {
  const bar = document.getElementById('supBar');
  if (!bar) return;
  const act = document.getElementById('supAct') as HTMLSelectElement;
  const go = document.getElementById('supGo') as HTMLButtonElement;
  const boxes = [...el.querySelectorAll<HTMLInputElement>('#supTable input[data-supsel]')];
  const sync = () => {
    go.disabled = !act.value || !ui.supSel.size;
    bar.hidden = !ui.supSel.size;
    const b = bar.querySelector('b');
    if (b) b.textContent = `${ui.supSel.size} selected`;
    const cat = document.getElementById('bulkCat');
    if (cat) cat.hidden = act.value !== 'cat';
    const all = document.getElementById('supAll') as HTMLInputElement | null;
    if (all) all.checked = boxes.length > 0 && boxes.every(x => x.checked);
  };
  boxes.forEach(b =>
    b.addEventListener('change', () => {
      if (b.checked) ui.supSel.add(b.dataset.supsel!);
      else ui.supSel.delete(b.dataset.supsel!);
      sync();
    }),
  );
  const all = document.getElementById('supAll') as HTMLInputElement | null;
  if (all)
    all.onchange = () => {
      boxes.forEach(b => {
        b.checked = all.checked;
        if (all.checked) ui.supSel.add(b.dataset.supsel!);
        else ui.supSel.delete(b.dataset.supsel!);
      });
      sync();
    };
  const allF = document.getElementById('supAllF');
  if (allF)
    allF.onclick = () => {
      for (const k of JSON.parse(bar.dataset.all ?? '[]') as string[]) ui.supSel.add(k);
      again();
    };
  const none = document.getElementById('supNone');
  if (none) none.onclick = () => (ui.supSel.clear(), again());
  act.onchange = sync;
  el.querySelectorAll<HTMLElement>('[data-opensup]').forEach(
    b =>
      (b.onclick = () => {
        ui.xf.supplier = b.dataset.opensup!;
        ui.tab = 'invoices';
        ui.limit = 200;
        again();
      }),
  );
  go.onclick = () => {
    const r = S.sec.purchases.result as ReturnType<typeof derivePurchases> | null;
    if (!r || !act.value || !ui.supSel.size) return;
    const rows = supplierRows(S.c!, r).filter(s => ui.supSel.has(s.key));
    const invoices = rows.flatMap(s => s.items);
    const kind = act.value;
    let choice: Record<string, string> | null = null;
    if (kind === 'cat') {
      const g = (i: string) => (document.getElementById(i) as HTMLSelectElement).value;
      choice = Object.fromEntries(
        Object.entries({ nature: g('bulkNature'), treatment: g('bulkTreat'), position: g('bulkPos') }).filter(([, v]) => v),
      );
      if (!Object.keys(choice).length) return;
    }
    ui.supSel.clear(); // before the screen is drawn again
    change(x => {
      if (kind === 'cat' || kind === 'catclear')
        return bulkDecide(
          x,
          invoices.map(key => ({ section: 'purchases', kind: 'category', key })),
          choice,
          BY,
          now(),
        );
      // registration: one decision for the supplier itself
      return bulkDecide(
        x,
        rows.flatMap(s => {
          const k = urdKeys(s.gstin, s.name);
          const key = k.find(z => decisionsOf(x, 'purchases', 'urd').some(d => d.key === z)) ?? k[0];
          return key ? [{ section: 'purchases' as const, kind: 'urd' as const, key }] : [];
        }),
        kind === 'reg' ? null : kind,
        BY,
        now(),
      );
    });
  };
  sync();
}
/** ticking rows and doing one thing to all of them: select all shown, select all that match the filters, apply, clear */
function wireBulk(el: HTMLElement, id: SectionKey, ui: SectionUi, again: () => void) {
  const boxes = [...el.querySelectorAll<HTMLInputElement>('#csItems input[data-sel]')];
  const bar = document.getElementById('bulkBar');
  const go = document.getElementById('bulkGo') as HTMLButtonElement | null;
  const act = document.getElementById('bulkAct') as HTMLSelectElement | null;
  const sync = () => {
    if (go && act) go.disabled = !act.value || !ui.sel.size;
    const cat = document.getElementById('bulkCat');
    if (cat && act) cat.hidden = purchasesDef.actions[+act.value]?.value !== 'choose';
    if (bar) bar.hidden = !ui.sel.size;
    const n = bar?.querySelector('b');
    if (n) n.textContent = `${ui.sel.size} selected`;
    const all = document.getElementById('selAll') as HTMLInputElement | null;
    if (all) all.checked = boxes.length > 0 && boxes.every(b => b.checked);
  };
  let last = -1;
  boxes.forEach((b, idx) => {
    b.addEventListener('click', e => {
      // shift-click ticks (or unticks) every row between this one and the last one clicked
      if (e.shiftKey && last >= 0)
        for (const x of boxes.slice(Math.min(last, idx), Math.max(last, idx) + 1)) {
          x.checked = b.checked;
          if (b.checked) ui.sel.add(x.dataset.sel!);
          else ui.sel.delete(x.dataset.sel!);
        }
      last = idx;
    });
    b.addEventListener('change', () => {
      if (b.checked) ui.sel.add(b.dataset.sel!);
      else ui.sel.delete(b.dataset.sel!);
      sync();
    });
  });
  const all = document.getElementById('selAll') as HTMLInputElement | null;
  if (all)
    all.onchange = () => {
      boxes.forEach(b => {
        b.checked = all.checked;
        if (all.checked) ui.sel.add(b.dataset.sel!);
        else ui.sel.delete(b.dataset.sel!);
      });
      sync();
      boxes.forEach(b => b.dispatchEvent(new Event('input')));
    };
  const keysAll = (): string[] => JSON.parse(bar?.dataset.all ?? '[]') as string[];
  const allF = document.getElementById('selAllFiltered');
  if (allF)
    allF.onclick = () => {
      for (const k of keysAll()) ui.sel.add(k);
      again();
    };
  const none = document.getElementById('selNone');
  if (none) none.onclick = () => (ui.sel.clear(), again());
  if (act) act.onchange = sync;
  if (go && act)
    go.onclick = () => {
      const takeBack = act.value === '__take-back';
      const def = purchasesDef.actions[+act.value];
      const keys = [...ui.sel];
      if (!act.value || !keys.length || (!takeBack && !def)) return;
      let value: unknown = def && 'value' in def ? def.value : true;
      if (value === 'choose') {
        // the category chosen in the bulk bar (only the parts that were picked)
        const g = (i: string) => (document.getElementById(i) as HTMLSelectElement).value;
        const choice = Object.fromEntries(
          Object.entries({ nature: g('bulkNature'), treatment: g('bulkTreat'), position: g('bulkPos') }).filter(([, x]) => x),
        );
        if (!Object.keys(choice).length) return;
        value = choice;
      }
      ui.sel.clear(); // before the screen is drawn again
      change(x => {
        if (takeBack) {
          // undo every decision the action list can make on these rows
          const kinds = purchasesDef.actions.map(a => a.kind);
          return keys.reduce(
            (cur, key) =>
              kinds.reduce((c2, k) => bulkDecide(c2, [{ section: id, kind: k as DecisionKind, key }], null, BY, now()), cur),
            x,
          );
        }
        return bulkDecide(
          x,
          keys.map(key => ({ section: id, kind: def.kind as DecisionKind, key })),
          value,
          BY,
          now(),
        );
      });
    };
  sync();
}
function wireDecisions(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>('[data-dec]').forEach(node => {
    const d = JSON.parse(node.dataset.dec!) as DecAttr;
    const record = (value: unknown) =>
      change(x => setDecision(x, { section: d.section, kind: d.kind, key: d.key }, value, BY, now()));
    // a select: '' takes the decision back, '-' is a real "nothing" ('' for the engine), `wrap` makes the value an object
    if (node instanceof HTMLSelectElement)
      node.onchange = () => {
        if (node.value === '') return record(null);
        const v = node.value === '-' ? '' : node.value;
        record(d.wrap ? { [d.wrap]: v } : v);
      };
    else node.onclick = () => record(d.value === undefined ? null : d.value);
  });
  el.querySelectorAll<HTMLElement>('[data-alias-ok]').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.aliasOk!;
      const pick = [...el.querySelectorAll<HTMLSelectElement>('[data-alias-pick]')].find(s => s.dataset.aliasPick === key);
      if (pick?.value) change(x => setDecision(x, { section: 'purchases', kind: 'supplier-alias', key }, pick.value, BY, now()));
    };
  });
}

function wireReview(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>('[data-undo]').forEach(
    b => (b.onclick = () => change(x => undo(x, b.dataset.undo!, BY, now()))),
  );
  el.querySelectorAll<HTMLElement>('[data-review]').forEach(
    b =>
      (b.onclick = () =>
        change(x => {
          const id = b.dataset.review as SectionId;
          return markReviewed(x, id, undefined, !isReviewed(x, id), BY, now());
        })),
  );
  const text = document.getElementById('rvText') as HTMLTextAreaElement | null;
  const scope = document.getElementById('rvScope') as HTMLSelectElement | null;
  const add = document.getElementById('rvAdd');
  if (add && text && scope)
    add.onclick = () => {
      const t = text.value.trim();
      if (t) change(x => addNote(x, scope.value, t, BY, now()));
    };
  const rev = document.getElementById('rvRev');
  if (rev)
    rev.onclick = async () => {
      const c = S.c;
      const out = document.getElementById('rvOut');
      if (!c || !out) return;
      out.innerHTML = '<span class="muted">Building the workbook…</span>';
      try {
        const sl = await S.runs.sales.load(c);
        const parsed = sl.parsed as SalesParsed | null;
        const msgs = sl.problems.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('');
        if (!parsed?.g1) {
          out.innerHTML = `${msgs}<div class="cs-msg">The revenue workbook needs the sales register and the GSTR-1 files. Add them on the Files screen.</div>`;
          return;
        }
        const inp = salesSection.inputs(c, parsed);
        const used = c.files
          .filter(f => f.status === 'confirmed' && ['Register', 'GSTR-1', 'GSTR-3B', 'Customer list'].includes(f.kind))
          .map(f => ({ name: f.name, kind: f.kind, note: S.parsed.get(f.hash)?.note ?? '' }));
        const r = await revenueWorkbookFromCase(c, inp, deriveSales(inp), { files: used, builtAt: nowTxt() });
        out.innerHTML = msgs;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([r.bytes as BufferSource], { type: 'application/octet-stream' }));
        a.download = r.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (e) {
        out.innerHTML = `<div class="cs-msg">${esc((e as Error).message)}</div>`;
      }
    };
  const flow = document.getElementById('rvFlow');
  if (flow)
    flow.onclick = async () => {
      const c = S.c;
      const out = document.getElementById('rvOut');
      if (!c || !out) return;
      out.innerHTML = '<span class="muted">Building the workbook…</span>';
      try {
        const lg = await S.runs.ledgers.load(c);
        const parsed = lg.parsed as LedgersParsed | null;
        const msgs = lg.problems.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('');
        if (!parsed) {
          out.innerHTML = `${msgs}<div class="cs-msg">The flow workbook needs the portal ledgers and the books ledgers. Add them on the Files screen.</div>`;
          return;
        }
        const pu = (await S.runs.purchases.load(c)).parsed as PurchasesParsed | null;
        const used = c.files
          .filter(f => f.status === 'confirmed' && ['Portal ledger', 'Books ledger', 'GSTR-3B'].includes(f.kind))
          .map(f => ({ name: f.name, kind: f.kind, note: S.parsed.get(f.hash)?.note ?? '' }));
        const r = await flowWorkbookFromCase(c, ledgersSection.inputs(c, parsed), {
          raw2b: pu?.rows2b,
          files: used,
          builtAt: nowTxt(),
        });
        out.innerHTML = msgs;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([r.bytes as BufferSource], { type: 'application/octet-stream' }));
        a.download = r.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (e) {
        out.innerHTML = `<div class="cs-msg">${esc((e as Error).message)}</div>`;
      }
    };
  const itc = document.getElementById('rvItc');
  if (itc)
    itc.onclick = async () => {
      const c = S.c;
      const out = document.getElementById('rvOut');
      if (!c || !out) return;
      out.innerHTML = '<span class="muted">Building the workbook…</span>';
      try {
        const g = await gather(c, S.bytes, S.parsed, parsePdf);
        const files = g.files.filter(f => f.kind === 'GSTR-2B');
        const msgs = g.problems.map(p => `<div class="cs-msg">${esc(p)}</div>`).join('');
        if (!files.length || !g.purchases.length) {
          out.innerHTML = `${msgs}<div class="cs-msg">The ITC workbook needs the GSTR-2B files and the purchase register. Add them on the Files screen.</div>`;
          return;
        }
        const tpl = new Uint8Array(await (await fetch(itcTemplateUrl)).arrayBuffer());
        const r = await buildItcFromCase(c, { files: g.files, purchases: g.purchases }, tpl);
        const errs = r.warns.filter(w => w.level === 'error');
        out.innerHTML = msgs + r.warns.map(w => `<div class="cs-msg">${esc(w.level)}: ${esc(w.msg)}</div>`).join('');
        if (errs.length) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([r.bytes as BufferSource], { type: 'application/octet-stream' }));
        a.download = itcFileName(c, r);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (e) {
        out.innerHTML = `<div class="cs-msg">${esc((e as Error).message)}</div>`;
      }
    };
}
