import { applyBookLayout, bookLayoutKey } from './books-layout';
import type { ManualLayout } from '../engine/parse/flowbooks';
import { assess, Assessment, CONFIDENCE_LABEL } from '../engine/parse/detect';
import { parsePdf } from '../io/pdf';
import templateUrl from '../../template/GST_Annual_Return_Workbook.xlsx?inline';
import itcTemplateUrl from '../../template/ITC_Recon_Template.xlsx?inline';
import {
  FILE_TYPE_LABEL,
  FileType,
  InFile,
  WORKBOOK_KINDS,
  buildItc,
  buildWorkbook,
  classify,
  convertFile,
  typeChoosable,
} from '../engine/annual/build';
import { is1AFile } from '../engine/parse/gstr1';
import { openOneAEntry } from './gstr1a-entry';
import { esc, fyShift, inr, nowTxt, pushAll, store } from '../lib/util';
import { step, withProgress } from '../ui/progress';
import { generate9 } from '../engine/annual/gen9';
import { readDash9, dash9Html, wireDash9 } from '../engine/annual/dash9';
import { mergedAnswers, reviewStore } from './review-store';
import type { Dispositions } from '../engine/review/findings';
import { Review } from './review';
import { meter, statusLine, tile } from './dash';
import { workpaperCells, wpTabOf } from '../engine/annual/annualwp';
import WPROW from '../engine/annual/wprows.json';
import { FlowTab } from './ledgers/ui';
import { RevenueTab } from './sales/ui';
import { Wizard, wizardOn } from './wizard';
import { DumpStage } from './dump-stage';
import { demoFiles } from './demo';
import { initTableSearch } from '../ui/tablesearch';
import { SettingsCard } from './settings';
import { closeHelp, initHelp } from './help';
import { checklistHtml, MONTHS } from './checklist';
import { TAB_NAME } from './tabs';
import { packEntries, packName, packZip, rememberWorkbook } from '../io/pack';
import { Restored, addStateSheets, applyState, packState, readSavedFiles, setStateProvider, undoState } from '../case/state';
import { Reader } from '../io/xlsx';
import { attachFullscreen } from '../ui/fullscreen';
import { attachColResize } from '../ui/colresize';
import { isAutoHeader, zohoPrepare, ZohoKind } from '../engine/parse/zoho';
import { AccMap, GlPurchases, effectiveAccMap, purchasesFromGl } from '../engine/books/glpurchases';
import { glDocs, type RevClass } from '../engine/books/revledgers';
import { readCtl, readSalesCtl } from '../engine/books/glshared';
import { accountsOf, guessAccount } from '../engine/parse/flowbooks';
import { ACC_TYPE_LABEL, AccType, BookFile } from '../engine/ledgers/types';
import { isQrmp, isQuarterEnd } from '../engine/purchases/qrmp';
import { applyAliases, isStrong, nameKey, supplierSuggestions, suppliersFrom2B } from '../engine/purchases/suppliers';
import { ReversalsCard } from './reversalsui';
import { LOADER_VERSION as APP_VERSION } from '../lib/version';
import {
  FieldDef,
  Mapping,
  PURCHASE_FIELDS,
  RegKind,
  RegSheet,
  colsOf,
  fieldsOf,
  pickRegister,
  detectHeader,
  guessMappingFull,
  isMapped,
  looksColumnar,
  normalise,
  readTable,
  unusedAmountCols,
} from '../engine/parse/register';

const $ = (id: string) => document.getElementById(id)! as any;
// "where do I get these files" guide: tabs
document.querySelectorAll('button.gtab').forEach(
  (b: any) =>
    (b.onclick = () => {
      document.querySelectorAll('.gtab, .gpane').forEach((x: any) => x.classList.toggle('on', x.dataset.g === b.dataset.g));
    }),
);
let files: InFile[] = [];
type Tab = 'itc' | 'annual' | 'flow' | 'revenue';
type Mode = 'itc' | 'annual';
let tab: Tab = (() => {
  try {
    const t = localStorage.getItem('jjmode') as Tab;
    return ['itc', 'annual', 'flow', 'revenue'].includes(t) ? t : 'itc';
  } catch {
    return 'itc';
  }
})();
const HERO: Record<Tab, [string, string, string]> = {
  itc: [
    'Input <em>reconciliation</em>',
    'GSTR-2B against the purchase register, month by month: matched, books only, 2B only and value differences, with your match codes and remarks kept.',
    'GSTR-2B JSON(s) for the months you are reconciling · purchase register (.xlsx / .csv, any format) · or just the saved ITC reconciliation workbook: it brings back its files, settings, match codes and remarks',
  ],
  annual: [
    'Annual return <em>loader</em>',
    'The GSTR-9 / 9C workbook from your saved Input Reco, Revenue reco and GST ledger flow workpapers, and the finished workbook back into the GSTR-9 upload JSON.',
    "Recommended: your three saved workpapers (Input Reco, Revenue reco, GST ledger flow): they bring their files, settings, match codes and reasons · plus the portal GSTR-9 JSON, and next year's GSTR-1 / 2B (April–October) if they are not in them · or your saved annual workbook. Direct from GSTR-1, 3B, 2B and the registers also works, but is not recommended",
  ],
  revenue: [
    'Revenue <em>reconciliation</em>',
    'Books against GSTR-1 against GSTR-3B for the year: a dashboard, a statement from books to GSTR-1 and from GSTR-1 to 3B, and the reason for every difference.',
    'GSTR-1 JSON / ZIP (every month of the year, and April–October of the next year) · GSTR-3B PDFs · sales register (.xlsx / .csv, any format), or a day book / GL dump if there is no proper sales register · or just your saved revenue workbook: it brings back its files, settings and reasons',
  ],
  flow: [
    'GST <em>ledger flow</em>',
    'Opening, output tax, input tax, payments, refunds, reversals and closing, as per books and as per the portal, with the reasons for each difference worked out from the entries.',
    'Portal Electronic Credit Ledger, Cash Ledger and Liability Register (CSV / Excel) · GST ledgers from Tally, Zoho or any software, one by one or as a full GL dump (.xlsx / .csv) · optionally GSTR-3B PDFs for the 3B checks · or just your saved flow workbook: it brings back its files and choices',
  ],
};
/** the manual's section for each tab */
const HELP_SECTION: Record<Tab, string> = { itc: 'h-itc', flow: 'h-flow', revenue: 'h-rev', annual: 'h-annual' };
/** the mode the reconciliation code works in (the flow tab has no matching review) */
const mode = (): Mode => (tab === 'itc' ? 'itc' : 'annual');
function setTab(t: Tab) {
  tab = t;
  closeHelp();
  try {
    localStorage.setItem('jjmode', t);
  } catch {
    /* ignore */
  }
  document.querySelectorAll('button.tab').forEach((b: any) => {
    b.classList.toggle('on', b.dataset.tab === t);
    b.setAttribute('aria-selected', String(b.dataset.tab === t));
  });
  let n = 0;
  document.querySelectorAll('main > section.card').forEach((c: any) => {
    const on = (c.dataset.tabs || '').split(/\s+/).includes(t);
    c.classList.toggle('offtab', !on);
    if (!on) return;
    const num = c.querySelector('h2 .num');
    if (c.dataset.sub) {
      if (num) num.textContent = `${n}${c.dataset.sub}`;
    } else if (num) num.textContent = String(++n);
  });
  $('heroT').innerHTML = HERO[t][0];
  $('heroP').textContent = HERO[t][1];
  $('heroHelp').setAttribute('href', '#help/' + HELP_SECTION[t]);
  $('dropHint').textContent = HERO[t][2];
  $('build').textContent = t === 'itc' ? 'Build ITC reconciliation' : 'Build workbook';
  $('result').innerHTML = '';
  settings.render(t);
  render();
  if (WIZ) wiz.setTab(t);
}
document.querySelectorAll('button.tab').forEach(
  (b: any) =>
    (b.onclick = () => {
      if (WIZ) wiz.home = false;
      setTab(b.dataset.tab);
    }),
);

/** the client's GSTIN: as typed, else the most frequent one in the files */
function clientGstin(): string {
  const typed = String($('gstin').value || '')
    .trim()
    .toUpperCase();
  if (typed && $('gstin').dataset.touched) return typed;
  const c: Record<string, number> = {};
  for (const f of files) if (f.gstin) c[f.gstin] = (c[f.gstin] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || typed;
}
/** files of another GSTIN are left out of every tab (single GSTIN for now) */
const otherGstin = () => {
  const g = clientGstin();
  return g ? files.filter(f => f.gstin && f.gstin.toUpperCase() !== g) : [];
};
/** files the user chose to ignore in a tab (the file stays loaded; saved with that tab's workpaper) */
const IGNORE_TABS: Tab[] = ['itc', 'revenue', 'flow'];
const ignoreKey = (t: Tab) => `jjign:${t}`;
const ignoredNames = (t: Tab): string[] => (IGNORE_TABS.includes(t) ? (store.get(ignoreKey(t)) as string[] | null) || [] : []);
const isIgnored = (f: InFile, t: Tab = tab) => ignoredNames(t).includes(f.name);
function setIgnored(f: InFile, t: Tab, on: boolean) {
  const cur = ignoredNames(t).filter(n => n !== f.name);
  if (on) cur.push(f.name);
  if (cur.length) store.set(ignoreKey(t), cur);
  else store.del(ignoreKey(t));
}
/** files of the client's GSTIN that the given tab uses (default: the current tab; null: every file, ignored ones too) */
const activeFiles = (t: Tab | null = tab) => {
  const o = new Set(otherGstin());
  return files.filter(f => !o.has(f) && !(t && isIgnored(f, t)) && !needsConfirm(f));
};

/** the "ignore in this tab" button of a file row (not on the Annual return tab, which is built from all files) */
const ignoreCell = (f: InFile) =>
  IGNORE_TABS.includes(tab)
    ? isIgnored(f)
      ? `<span class="tag">ignored in ${TAB_NAME[tab]}</span> <button class="link" data-ign="${files.indexOf(f)}" title="Use this file in ${TAB_NAME[tab]} again">use again</button> · `
      : `<button class="link" data-ign="${files.indexOf(f)}" title="Keep the file loaded but leave it out of ${TAB_NAME[tab]}">ignore in this tab</button> · `
    : '';

/** low-confidence files wait for the user's confirmation before any tab uses them (`#confirm=off` in the address switches the check off) */
const CONFIRM_KEY = 'jjconfirm';
const confirmOff = () => /confirm=off/.test(location.hash);
const assessOf = (f: InFile): Assessment => {
  const st = f.kind === 'Register' ? regState.get(f) : undefined;
  return assess(
    f,
    st && { kind: st.kind, why: st.why || '', header: st.header, rows: st.sheets[st.sheet]?.rows ?? [], userKind: st.userKind },
  );
};
const isConfirmed = (f: InFile) =>
  !!f.fromWp ||
  !!(store.get(FTYPE_KEY) || {})[f.name] ||
  (!!f.hash && ((store.get(CONFIRM_KEY) as string[] | null) || []).includes(f.hash));
const needsConfirm = (f: InFile) => !confirmOff() && f.kind !== 'Unknown' && !isConfirmed(f) && assessOf(f).needsConfirm;

/** the demo files are ours, so the tool does not ask the user to confirm what they are (as if "This is right" was pressed) */
function confirmDemo(demo: File[]) {
  const names = new Set(demo.map(f => f.name));
  const hashes = files.filter(f => f.hash && names.has(f.name.replace(/ \(.*\)$/, ''))).map(f => f.hash as string);
  if (!hashes.length) return;
  store.set(CONFIRM_KEY, [...new Set([...((store.get(CONFIRM_KEY) as string[] | null) || []), ...hashes])]);
  render();
  flow.refresh();
  revenue.refresh();
}

/** the type of a table file as it is read now */
const fileTypeOf = (f: InFile): FileType | undefined =>
  f.kind === 'Register'
    ? regState.get(f)?.kind
    : f.kind === 'Books ledger'
      ? 'books'
      : f.kind === 'Customer list'
        ? 'customers'
        : f.kind === 'Portal ledger'
          ? 'portal'
          : undefined;
/** confirm what a table file is (the guess from the name and headings can be wrong) */
const fileTypeCell = (f: InFile) => {
  const cur = typeChoosable(f) ? fileTypeOf(f) : undefined;
  if (!cur) return '';
  return ` <label class="muted" style="font-size:12px">File type: <select class="small" data-ftype="${files.indexOf(f)}" title="Confirm what this file is">${(Object.keys(FILE_TYPE_LABEL) as FileType[]).map(k => `<option value="${k}" ${cur === k ? 'selected' : ''}>${FILE_TYPE_LABEL[k]}</option>`).join('')}</select></label>`;
};
/** how a table file was recognised, and a nudge when the open tab does not use it */
const detectNote = (f: InFile) => {
  const st = f.kind === 'Register' ? regState.get(f) : undefined;
  const bits: string[] = [];
  if (st) {
    const nm = st.kind === 'sales' ? 'sales register' : 'purchase register';
    bits.push(`Read as ${nm}${st.why ? ` (${st.why})` : ': check it, the name and headings gave no clear sign'}`);
    if (tab === 'revenue' && st.kind === 'purchases')
      bits.push('Revenue reco uses sales registers: change the type if this is a sales register');
    if (tab === 'itc' && st.kind === 'sales')
      bits.push('Input Reco uses purchase registers: change the type if this is a purchase register');
  } else if (f.kind === 'Portal ledger' && tab === 'itc')
    bits.push('Portal ledgers are used in GST ledger flow, not in Input Reco');
  else if (f.kind === 'Books ledger' && tab === 'itc')
    bits.push(
      'A GL dump also builds the purchase invoices here when there is no purchase register; it is used in GST ledger flow and Revenue reco too',
    );
  return bits;
};
/** apply a type the user confirmed earlier (saved in the workpapers) to a file just loaded */
/** the summary of a saved annual workbook with the reviewer's answers (those typed in the workbook are kept from here on) */
async function dash9For(bytes: Uint8Array): Promise<[Awaited<ReturnType<typeof readDash9>>, Dispositions]> {
  const d = await readDash9(bytes);
  return [d, mergedAnswers(d.gstin, d.fy, d.answers)];
}

async function applyChosenType(f: InFile) {
  const t = ((store.get(FTYPE_KEY) || {}) as Record<string, FileType>)[f.name];
  if (!t || !typeChoosable(f) || !FILE_TYPE_LABEL[t]) return;
  if (t === 'sales' || t === 'purchases') {
    if (f.kind !== 'Register') await convertFile(f, t);
  } else if (fileTypeOf(f) !== t) await convertFile(f, t);
}

const WIZ = wizardOn();
const wiz = new Wizard({
  ctx: () => {
    const af = activeFiles();
    const count: Record<string, number> = {};
    for (const f of af) count[f.kind] = (count[f.kind] || 0) + 1;
    return {
      kinds: new Set(af.map(f => f.kind)),
      hasWorkpaper: af.some(f => f.saved),
      gstin: clientGstin(),
      nFiles: af.length,
      count,
      // a GL / voucher dump; on GST ledger flow also single GST ledger exports, whose accounts are set on this step
      hasDump: af.some(f => f.kind === 'Books ledger' && f.books && (tab === 'flow' || f.books.format !== 'ledger')),
    };
  },
  openTab: t => setTab(t),
  onDump: () => dumpStage.render(),
  summary: t => (t === 'flow' ? flow.summary() : t === 'revenue' ? revenue.summary() : review.summary()),
  demo: async t => {
    const demo = demoFiles(t);
    await addFiles(demo);
    confirmDemo(demo);
  },
});
if (WIZ) document.body.classList.add('wiz');

const fmtP = (p?: string) => (p && p.length === 6 ? `${p.slice(0, 2)}/${p.slice(2)}` : p || '');

/** the "Check what you added" panel: what each file was read as, how sure the tool is and why; low-confidence files must be confirmed */
const regReading = new Set<InFile>();
function renderConfirm() {
  // registers are read when a tab first uses them; one held back for confirmation is read here so it can be graded
  for (const f of files)
    if (f.kind === 'Register' && !regState.has(f) && !regReading.has(f)) {
      regReading.add(f);
      initReg(f)
        .catch(() => {})
        .then(() => {
          regReading.delete(f);
          render();
        });
    }
  const box = $('confirm');
  const rows = files.filter(f => f.kind !== 'Unknown' && !f.fromWp);
  const todo = rows.filter(needsConfirm);
  if (!todo.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML =
    `<div class="gaps" style="border-left:4px solid #b45309"><b>Please check ${todo.length} file${todo.length > 1 ? 's' : ''}</b> ` +
    `<span class="muted">The tool is not sure what ${todo.length > 1 ? 'these are' : 'this is'}. ${todo.length > 1 ? 'They are' : 'It is'} not used until you confirm or change the type.</span>` +
    todo
      .map(f => {
        const a = assessOf(f),
          i = files.indexOf(f);
        const sample = a.sample.length
          ? `<div class="tablewrap" style="margin:6px 0"><table style="font-size:11px">${a.sample.map((r, k) => `<tr>${r.map((v: any) => (k ? `<td>${esc(String(v ?? ''))}</td>` : `<th>${esc(String(v ?? ''))}</th>`)).join('')}</tr>`).join('')}</table></div>`
          : '';
        return `<div style="margin-top:12px;padding-top:10px;border-top:1px solid #e5e7eb"><b>${esc(f.name)}</b>
          <div>Read as <span class="tag">${esc(a.label)}</span> · confidence <b>${CONFIDENCE_LABEL[a.confidence]}</b></div>
          <ul style="margin:4px 0 4px 18px">${a.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
          ${a.keyCols.length ? `<div class="muted" style="font-size:12px">Columns found: ${a.keyCols.map(esc).join(', ')}</div>` : ''}
          ${sample}
          <div>${fileTypeCell(f)} <button class="small" data-confirm="${i}">This is right</button> <button class="link" data-i="${i}">remove</button></div></div>`;
      })
      .join('') +
    '</div>';
  box.querySelectorAll('button[data-confirm]').forEach(
    (b: any) =>
      (b.onclick = () => {
        const f = files[+b.dataset.confirm];
        if (f.hash) store.set(CONFIRM_KEY, [...new Set([...((store.get(CONFIRM_KEY) as string[] | null) || []), f.hash])]);
        else store.set(FTYPE_KEY, { ...(store.get(FTYPE_KEY) || {}), [f.name]: fileTypeOf(f) });
        wiz.saved = false;
        render();
        flow.refresh();
        revenue.refresh();
      }),
  );
  box.querySelectorAll('button[data-i]').forEach(
    (b: any) =>
      (b.onclick = () => {
        files.splice(+b.dataset.i, 1);
        render();
      }),
  );
}

function render() {
  const order = [
    'Workbook',
    'Register',
    'Portal ledger',
    'Books ledger',
    'Revenue workbook',
    'Customer list',
    'GSTR-9 (portal)',
    'GSTR-9 8A (portal)',
    'GSTR-9C (filed)',
    'GSTR-3B',
    'GSTR-1',
    'GSTR-2B',
    'Unknown',
  ];
  const sorted = [...files].sort(
    (a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      (a.period || '').slice(2).localeCompare((b.period || '').slice(2)) ||
      (a.period || '').localeCompare(b.period || ''),
  );
  const other = new Set(otherGstin());
  $('files').innerHTML = files.length
    ? `<div class="tablewrap"><table><tr><th>File</th><th>Type</th><th>GSTIN</th><th>Period</th><th>FY</th><th>Note</th><th></th></tr>` +
      sorted
        .map(
          f =>
            `<tr><td>${esc(f.name)}</td><td><span class="tag">${f.kind}</span>${fileTypeCell(f)}</td><td>${esc(f.gstin)}${other.has(f) ? ' <span class="warn-error">other GSTIN: ignored</span>' : ''}</td><td>${fmtP(f.period)}</td><td>${esc(f.fy)}</td><td class="muted">${esc(f.note)}${detectNote(
              f,
            )
              .map(t => `<div style="font-size:12px">${esc(t)}</div>`)
              .join('')}</td><td>${ignoreCell(f)}<button class="link" data-i="${files.indexOf(f)}">remove</button></td></tr>`,
        )
        .join('') +
      '</table></div>'
    : '';
  renderConfirm();
  document.querySelectorAll('select[data-ftype]').forEach(
    (sel: any) =>
      (sel.onchange = async () => {
        const f = files[+sel.dataset.ftype];
        const to = sel.value as FileType;
        if (to === 'sales' || to === 'purchases') {
          if (f.kind !== 'Register') {
            const err = await convertFile(f, to);
            if (err) return fileTypeError(f, err);
          }
          let st = regState.get(f);
          if (!st) {
            await initReg(f);
            st = regState.get(f)!;
          }
          st.kind = to;
          st.userKind = true;
          st.header = detectHeader(st.sheets[st.sheet].rows, fieldsOf(to));
          remap(st);
        } else {
          const err = await convertFile(f, to);
          if (err) return fileTypeError(f, err);
          regState.delete(f);
        }
        store.set(FTYPE_KEY, { ...(store.get(FTYPE_KEY) || {}), [f.name]: to });
        wiz.saved = false;
        render();
        flow.refresh();
        revenue.refresh();
      }),
  );
  $('files')
    .querySelectorAll('button[data-ign]')
    .forEach(
      (b: any) =>
        (b.onclick = () => {
          const f = files[+b.dataset.ign];
          setIgnored(f, tab, !isIgnored(f));
          wiz.saved = false;
          render();
          flow.refresh();
          revenue.refresh();
        }),
    );
  $('files')
    .querySelectorAll('button[data-i]')
    .forEach(
      (b: any) =>
        (b.onclick = () => {
          files.splice(+b.dataset.i, 1);
          render();
        }),
    );
  // FY options: from 3B / 2B / portal; default = most frequent 3B FY
  const counts: Record<string, number> = {};
  // a GSTR-9 JSON decides the year, but of several (this year's and last year's filed one) the latest year wins
  const latest9 = files
    .filter(f => f.kind === 'GSTR-9 (portal)' && f.fy)
    .map(f => f.fy!)
    .sort()
    .pop();
  for (const f of files)
    if (f.fy && (f.kind === 'GSTR-3B' || f.kind === 'GSTR-9 (portal)'))
      counts[f.fy] = (counts[f.fy] || 0) + (f.kind === 'GSTR-9 (portal)' && f.fy === latest9 ? 100 : 1);
  // a saved workpaper knows its year: its returns can cover the next year's months too (an Input Reco workpaper holds the
  // 2B / 3B of April-October after the year), which must not outvote the year it was made for
  for (const f of files) if (f.saved?.fy) counts[f.saved.fy] = (counts[f.saved.fy] || 0) + 100;
  if (!Object.keys(counts).length) for (const f of files) if (f.fy) counts[f.fy] = (counts[f.fy] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const sel = $('fy') as HTMLSelectElement,
    cur = sel.value;
  const now = new Date();
  const curFy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const opts = Array.from({ length: 8 }, (_, i) => `${curFy - i}-${String(curFy - i + 1).slice(2)}`);
  sel.innerHTML = opts.map(o => `<option>${o}</option>`).join('');
  sel.value = cur && sel.dataset.touched ? cur : best || fyShift(opts[0], -1);
  const g = clientGstin();
  if (g && !$('gstin').dataset.touched) $('gstin').value = g;
  const l = files.find(f => f.threeB?.legalName)?.threeB?.legalName;
  if (l && !$('legal').dataset.touched) $('legal').value = l;
  $('build').disabled = !activeFiles().some(f => f.kind !== 'Unknown' && f.kind !== 'Portal ledger' && f.kind !== 'Books ledger');
  renderCoverage();
  renderDash();
  renderRegisters();
  flow.refresh();
  revenue.refresh();
  if (WIZ) wiz.apply();
}

// ---------- month-wise coverage grid
const periodsOf = (fy: string) =>
  [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => String(m).padStart(2, '0') + (m >= 4 ? fy.slice(0, 4) : String(+fy.slice(0, 4) + 1)),
  );
// QRMP (quarterly) filers: GSTR-2B comes for Jun, Sep, Dec and Mar only. On by the user's tick, or by itself when every 2B month loaded is a quarter end.
const QRMP_KEY = () => `jjqrmp:${clientGstin() || '-'}`;
const qrmpManual = () => !!store.get(QRMP_KEY());
const qrmpOn = (g2: Set<string>, fy: string) => isQrmp(g2, periodsOf(fy), qrmpManual());
/** periods a file covers (quarterly GSTR-1 covers the 3 months of its quarter) */
function covered(f: InFile): string[] {
  if (!f.period) return [];
  if (f.kind === 'GSTR-1' && is1AFile(f)) return []; // a GSTR-1A only adds to a GSTR-1: it is not the return
  if (f.kind === 'GSTR-1' && f.json?.filing_typ === 'Q') {
    const m = +f.period.slice(0, 2),
      y = f.period.slice(2);
    return [m - 2, m - 1, m].map(x => String(x).padStart(2, '0') + y);
  }
  return [f.period];
}
/** Annual return tab: which of the three workpapers are loaded (the recommended route) */
function workpaperPanel(): string {
  const wps = activeFiles().filter(f => f.saved && f.saved.tab !== 'annual');
  const slot = (t: 'itc' | 'revenue' | 'flow', name: string, how: string) => {
    const f = wps.find(x => x.saved!.tab === t);
    return `<tr><th class="cvl">${name}</th><td class="cv ${f ? 'ok' : 'miss'} wide" style="text-align:left;padding-left:10px">${
      f
        ? `✓ ${esc(f.name)}${f.saved!.savedAt ? ` <span class="muted">(saved ${esc(f.saved!.savedAt)})</span>` : ''}`
        : `✕ not loaded: ${how}`
    }</td></tr>`;
  };
  const n = new Set(wps.map(f => f.saved!.tab)).size;
  return `<div class="callout" style="margin:0 0 12px"><b>Recommended: build from your three workpapers</b>
    <table class="cov" style="margin:8px 0">${slot('itc', 'Input Reco', 'finish the Input Reco tab and drop its saved workpaper here')}
    ${slot('revenue', 'Revenue reco', 'finish the Revenue reco tab and drop its saved workpaper here')}
    ${slot('flow', 'GST ledger flow', 'finish the GST ledger flow tab and drop its saved workpaper here')}</table>
    <span class="muted">${
      n === 3
        ? 'All three are in: their source files, settings, match codes and reasons are loaded below, and the workbook gets a Workpapers sheet comparing their figures with the return.'
        : n
          ? 'The ones loaded bring their source files, settings and choices. Add the others for the full comparison on the Workpapers sheet.'
          : 'Each one brings its source files, settings and your decisions, so nothing is redone here. Direct from GSTR-1, 3B, 2B and the registers (below) also works, but is not recommended: nothing has been reviewed invoice by invoice first.'
    }</span></div>`;
}
function renderCoverage() {
  const el = $('coverage');
  const files = activeFiles(),
    oth = otherGstin();
  if (!files.length && !oth.length) {
    el.innerHTML = tab === 'annual' ? workpaperPanel() : '';
    return;
  }
  const othHtml = oth.length
    ? `<div class="gaps"><span class="warn-error">${oth.length} file(s) of another GSTIN are ignored in every tab:</span> ${oth.map(f => `${esc(f.name)} (${esc(f.gstin)})`).join(', ')}. The client GSTIN is ${esc(clientGstin())}: change it under Confirm client &amp; year if that is wrong.</div>`
    : '';
  if (tab === 'flow') {
    el.innerHTML = flow.coverageHtml() + othHtml;
    return;
  }
  if (tab === 'revenue') {
    el.innerHTML = revenue.coverageHtml() + othHtml;
    return;
  }
  if (tab === 'itc') {
    const fy = $('fy').value,
      ps = periodsOf(fy);
    const g2 = new Set(files.filter(f => f.kind === 'GSTR-2B').flatMap(covered));
    const loaded = ps.filter(p => g2.has(p));
    const first = ps.indexOf(loaded[0]),
      last = ps.indexOf(loaded[loaded.length - 1]);
    const qrmp = qrmpOn(g2, fy);
    ($('qrmp') as HTMLInputElement).checked = qrmpManual();
    const gaps = loaded.length ? ps.slice(first, last + 1).filter(p => !g2.has(p) && (!qrmp || isQuarterEnd(p))) : [];
    const regs = files.filter(f => f.kind === 'Register').length;
    let glNote = '';
    if (!regs && files.some(f => f.kind === 'Books ledger' && f.books && f.books.format !== 'ledger')) {
      try {
        registerRows(fy, true);
      } catch {
        /* no register */
      }
      const g = glPurch;
      if (g)
        glNote = `<div class="gaps"><span class="ok-text">No purchase register: ${g.rows.length} purchase invoices built from the GL dump (${g.vouchers} vouchers with input GST).</span>
          ${!g.rows.length && g.purchaseGstVouchers ? `<br><span class="warn-error">0 invoices were built, but ${g.purchaseGstVouchers} Purchase voucher(s) post to GST ledgers. Their GST ledgers are probably not set as Input tax: open Ledger dump, C · GST accounts.</span>` : ''}
          ${g.rows.length && g.noGstin ? `<br><span class="warn-warn">${g.noGstin} of them have no supplier GSTIN: add the Tally ledger master (ledger, group, GSTIN) to match by GSTIN. Until then they are matched to 2B by supplier name.</span>` : ''}
          ${g.nonInvoice.length ? `<br><span class="warn-warn">${g.nonInvoice.length} voucher(s) with input GST have no supplier (tax set-off, refunds, adjustments between GST ledgers) and are left out (net ${inr(Math.abs(g.nonInvoice.reduce((a, x) => a + x.tax, 0)))} tax).</span>` : ''}
          <br><span class="muted">The GL has no supplier invoice number, so the voucher number is used: matching goes by supplier, amount and date.</span><br><button type="button" class="small" data-godump>Check how the dump is read: open the Ledger dump step</button></div>`;
    }
    el.innerHTML = `<table class="cov"><tr><th class="cvl">Return</th>${MONTHS.map(m => `<th class="cvh">${m}</th>`).join('')}</tr>
      <tr><th class="cvl">GSTR-2B<span>${fy}</span></th>${ps.map((p, i) => (g2.has(p) ? `<td class="cv ok">✓</td>` : i > first && i < last && (!qrmp || isQuarterEnd(p)) ? `<td class="cv miss">✕</td>` : `<td class="cv na">·</td>`)).join('')}</tr></table>
      <div class="gaps">${!loaded.length ? '<span class="warn-error">Add the GSTR-2B JSON for the month(s) you are reconciling.</span>' : gaps.length ? `<span class="warn-error">Gap in 2B months:</span> ${gaps.map(p => MONTHS[ps.indexOf(p)]).join(', ')}` : `<span class="ok-text">2B loaded for ${loaded.map(p => MONTHS[ps.indexOf(p)]).join(', ')}.</span>`}${qrmp ? ' <span class="muted">Quarterly (QRMP) filer: only quarter-end months are expected.</span>' : ''}
      ${regs || glNote ? '' : ' · <span class="warn-error">Add the purchase register, or the GL dump.</span>'}</div>${glNote}${othHtml}`;
    el
      .querySelector('button[data-godump]')
      ?.addEventListener('click', () => document.dispatchEvent(new CustomEvent('wiz-show', { detail: 'c-dump' })));
    el.querySelectorAll('select[data-glacc]').forEach(sel =>
      sel.addEventListener('change', () => {
        const name = (sel as HTMLSelectElement).dataset.glacc!;
        const saved = (store.get(glAccKey()) as AccMap) || {};
        const g = guessAccount(name);
        saved[name] = { type: (sel as HTMLSelectElement).value as AccType, head: g.head };
        store.set(glAccKey(), saved);
        flow.reload();
        render();
        review.refresh();
      }),
    );
    return;
  }
  const fy = $('fy').value,
    ny = fyShift(fy, 1),
    py = fyShift(fy, -1);
  const have = (kind: string) => {
    const set = new Set<string>();
    files.filter(f => f.kind === kind).forEach(f => covered(f).forEach(p => set.add(p)));
    return set;
  };
  const g1 = have('GSTR-1'),
    g3 = have('GSTR-3B'),
    g2 = have('GSTR-2B');
  type Row = { label: string; sub: string; set: Set<string>; fy: string; window: number; optional?: boolean };
  const rows: Row[] = [
    { label: 'GSTR-3B', sub: fy, set: g3, fy, window: 12 },
    { label: 'GSTR-1', sub: fy, set: g1, fy, window: 12 },
    { label: 'GSTR-2B', sub: fy, set: g2, fy, window: 12 },
    { label: 'GSTR-1', sub: `${ny} · Apr–Oct`, set: g1, fy: ny, window: 7 },
    { label: 'GSTR-2B', sub: `${ny} · Apr–Oct`, set: g2, fy: ny, window: 7 },
    { label: 'GSTR-1', sub: `${py} · optional`, set: g1, fy: py, window: 12, optional: true },
  ];
  const gaps: string[] = [];
  const qrmpAnn = qrmpOn(g2, fy);
  ($('qrmp') as HTMLInputElement).checked = qrmpManual();
  const body = rows
    .map(r => {
      const ps = periodsOf(r.fy);
      const missing: string[] = [];
      const cells = ps
        .map((p, i) => {
          if (i >= r.window) return `<td class="cv na" title="Not needed">·</td>`;
          if (r.label === 'GSTR-2B' && r.fy === fy && qrmpAnn && !isQuarterEnd(p) && !r.set.has(p))
            return `<td class="cv na" title="Quarterly (QRMP) filer: 2B comes for quarter-end months only">·</td>`;
          if (r.set.has(p)) return `<td class="cv ok" title="${MONTHS[i]} ${p.slice(2)} loaded">✓</td>`;
          missing.push(MONTHS[i]);
          return r.optional
            ? `<td class="cv opt" title="Optional - needed only to value amendments">–</td>`
            : `<td class="cv miss" title="${MONTHS[i]} ${p.slice(2)} missing">✕</td>`;
        })
        .join('');
      const got = ps.slice(0, r.window).filter(p => r.set.has(p)).length;
      if (missing.length && !r.optional) gaps.push(`<b>${r.label} ${r.sub}</b>: ${missing.join(', ')}`);
      return `<tr><th class="cvl">${r.label}<span>${r.sub}</span></th>${cells}<td class="cvc ${got === r.window ? 'full' : r.optional ? '' : 'part'}">${got}/${r.window}</td></tr>`;
    })
    .join('');
  const p9 = files.some(f => f.kind === 'GSTR-9 (portal)' && f.fy !== py);
  const wbk = files.some(f => f.kind === 'Workbook');
  const outside = files.filter(f => f.fy && ![fy, ny, py].includes(f.fy) && f.kind !== 'GSTR-9 (portal)');
  el.innerHTML = `${workpaperPanel()}<table class="cov"><tr><th class="cvl">Return</th>${MONTHS.map(m => `<th class="cvh">${m}</th>`).join('')}<th class="cvh">Loaded</th></tr>${body}
    <tr><th class="cvl">GSTR-9<span>portal pre-filled JSON</span></th><td colspan="12" class="cv ${p9 ? 'ok' : 'miss'} wide">${p9 ? '✓ loaded' : '✕ not loaded — download from the GSTR-9 tile (Prepare Offline › Generate JSON file to download)'}</td><td class="cvc ${p9 ? 'full' : 'part'}">${p9 ? 1 : 0}/1</td></tr></table>
    <div class="gaps">${gaps.length ? `<span class="warn-error">Missing:</span> ${gaps.join(' · ')}` : '<span class="ok-text">All required months loaded.</span>'}
      ${files.some(f => f.kind === 'GSTR-1' && f.json?.filing_typ === 'Q') ? '<br/><span class="muted">Quarterly GSTR-1 counts for all three months of its quarter. For quarterly (QRMP) 3B filers, only quarter-end months are expected.</span>' : ''}
      ${wbk ? '<br/><span class="muted">Existing workbook loaded: sheets for return types you don\'t add here are left as they are.</span>' : ''}
      ${outside.length ? `<br/><span class="warn-warn">${outside.length} file(s) outside ${py} to ${ny} will be ignored: ${outside.map(f => esc(f.name)).join(', ')}</span>` : ''}</div>${othHtml}`;
}
['fy', 'gstin', 'legal'].forEach(id =>
  $(id).addEventListener('change', () => {
    $(id).dataset.touched = '1';
    if (id === 'gstin') {
      render();
      return;
    }
    renderCoverage();
    renderDash();
    renderRegisters();
    flow.refresh();
    revenue.refresh();
  }),
);

// ---------- "At a glance" cards of the Input Reco and Annual return tabs (flow and revenue draw their own)
let lastBuild: { warns: { level: string }[]; name: string } | null = null;
let dashSeq = 0;
function renderDash() {
  const card = $('dash-itc');
  card.style.display = tab === 'itc' && review.hasItems() ? '' : 'none';
  if (tab === 'itc') $('itcDash').innerHTML = review.dashHtml();
  if (tab === 'annual') void renderAnnualDash();
}
async function renderAnnualDash() {
  const seq = ++dashSeq;
  const box = $('annDash');
  const fy = $('fy').value,
    act = activeFiles(),
    ps = periodsOf(fy);
  const have = (kind: string) => new Set(act.filter(f => f.kind === kind).flatMap(covered));
  const cov = (kind: string, label: string) => {
    const n = ps.filter(p => have(kind).has(p)).length;
    return meter(label, (n / 12) * 100, `${n} of 12 months loaded for ${fy}`, n === 12 ? 'ok' : n >= 9 ? 'warn' : 'bad');
  };
  const regs = act.filter(f => f.kind === 'Register').length;
  const wps = act.filter(f => wpTabOf(f));
  const tabs = new Set(wps.map(f => wpTabOf(f)));
  const slot = (t: 'itc' | 'revenue' | 'flow', name: string) =>
    statusLine(
      tabs.has(t) ? 'ok' : 'warn',
      tabs.has(t)
        ? `${name} workpaper loaded`
        : `${name} workpaper not loaded: finish that tab and drop its saved workpaper here`,
    );
  const status = `<ul class="dash-list">${slot('itc', 'Input Reco')}${slot('revenue', 'Revenue reco')}${slot('flow', 'GST ledger flow')}
    ${statusLine(regs ? 'ok' : 'warn', regs ? `${regs} register file(s) loaded` : 'No sales or purchase register loaded (not needed when the workpapers are loaded)')}</ul>`;
  const coverage = `<div class="dash-grid">${cov('GSTR-3B', 'GSTR-3B')}${cov('GSTR-1', 'GSTR-1')}${cov('GSTR-2B', 'GSTR-2B')}</div>`;
  // headline figures read from the workpapers
  let figs = '';
  if (wps.length) {
    const warns: any[] = [];
    let cells: Record<string, any> = {};
    try {
      cells = (await workpaperCells(wps, warns)).cells;
    } catch {
      /* the build reports unreadable workpapers */
    }
    if (seq !== dashSeq) return;
    const v = (k: string) => {
      const x = cells[`B${(WPROW as Record<string, number>)[k]}`];
      return typeof x === 'number' ? x : null;
    };
    const f = (x: number | null) => (x === null ? 'n/a' : inr(x));
    const abs = (x: number | null) => (x === null ? 0 : Math.abs(x));
    const t: string[] = [];
    if (tabs.has('revenue'))
      t.push(
        tile('Turnover as per books', f(v('rev_books')), `GSTR-1 ${f(v('rev_g1'))} · 3B ${f(v('rev_3b'))}`, 'tot'),
        tile(
          'Revenue not explained',
          f(v('rev_unx1') === null && v('rev_unx2') === null ? null : (v('rev_unx1') ?? 0) + (v('rev_unx2') ?? 0)),
          'books to GSTR-1 and GSTR-1 to 3B',
          abs(v('rev_unx1')) + abs(v('rev_unx2')) > 1 ? 'bad' : 'ok',
        ),
      );
    if (tabs.has('itc'))
      t.push(
        tile('ITC claimable', f(v('itc_claim')), `books ${f(v('itc_books'))} · 2B available ${f(v('itc_avail'))}`, 'ok'),
        tile(
          'ITC at risk or unbooked',
          f((v('itc_booksonly') ?? 0) + (v('itc_2bonly') ?? 0)),
          `in books only ${f(v('itc_booksonly'))} · in 2B only ${f(v('itc_2bonly'))}`,
          (v('itc_booksonly') ?? 0) + (v('itc_2bonly') ?? 0) > 1 ? 'warn' : 'ok',
        ),
      );
    if (tabs.has('flow'))
      t.push(
        tile(
          'Ledger flow not explained',
          f(abs(v('flow_itc_unx')) + abs(v('flow_liab_unx')) + abs(v('flow_cash_unx'))),
          'ITC, tax payable and cash ledger',
          abs(v('flow_itc_unx')) + abs(v('flow_liab_unx')) + abs(v('flow_cash_unx')) > 1 ? 'bad' : 'ok',
        ),
        tile(
          'Flow items to fix',
          String((v('flow_fix') ?? 0) + (v('flow_checks') ?? 0)),
          `${v('flow_fix') ?? 0} set-up issue(s) · ${v('flow_checks') ?? 0} cross-check(s) · ${v('flow_journals') ?? 0} journal(s)`,
          (v('flow_fix') ?? 0) + (v('flow_checks') ?? 0) ? 'bad' : 'ok',
        ),
      );
    figs = `<h3 style="font-size:14px;margin:14px 0 0">From your workpapers</h3><div class="kpis">${t.join('')}</div>`;
  }
  if (seq !== dashSeq) return;
  const built = lastBuild
    ? `<h3 style="font-size:14px;margin:14px 0 0">Last build</h3><ul class="dash-list">${(['error', 'warn', 'info'] as const)
        .map(l => ({ l, n: lastBuild!.warns.filter(w => w.level === l).length }))
        .map(({ l, n }) =>
          statusLine(
            l === 'error' ? (n ? 'bad' : 'ok') : l === 'warn' ? (n ? 'warn' : 'ok') : 'ok',
            `${n} ${l === 'error' ? 'error(s)' : l === 'warn' ? 'warning(s)' : 'note(s)'} in ${esc(lastBuild!.name)}`,
          ),
        )
        .join('')}</ul>`
    : '';
  const rec = review.hasItems() ? `<h3 style="font-size:14px;margin:14px 0 0">Reconciliations</h3>${review.dashHtml()}` : '';
  box.innerHTML = `<h3 style="font-size:14px;margin:0">Inputs</h3>${coverage}${status}${figs}${rec}${built}`;
}

async function addFiles(list: FileList | File[]) {
  // copy the list now: the file input is cleared right after this call and its FileList with it
  const all = Array.from(list);
  await withProgress('Reading files…', () => addFilesNow(all));
}
async function addFilesNow(all: File[]) {
  $('status').textContent = 'Reading files…';
  let dup = 0;
  const got: InFile[] = [];
  for (const [i, f] of all.entries()) {
    await step(all.length > 1 ? `Reading file ${i + 1} of ${all.length}` : 'Reading the file', i / all.length, f.name);
    try {
      got.push(...(await classify(f.name, new Uint8Array(await f.arrayBuffer()), parsePdf)));
    } catch (e: any) {
      got.push({ name: f.name, kind: 'Unknown', note: e.message });
    }
  }
  const add = (x: InFile) => {
    // file names don't matter (the portal reuses names); identical content is skipped
    if (x.hash && files.some(y => y.hash === x.hash)) {
      dup++;
      return false;
    }
    if (files.some(y => y.name === x.name)) x.name = `${x.name} (${x.kind}${x.period ? ' ' + fmtP(x.period) : ''})`;
    files.push(x);
    return true;
  };
  // saved workpapers first: their settings and source files, then the files dropped with them (a newer register replaces
  // the one saved in the workpaper)
  const replaced: string[] = [];
  let wpTab: Tab | null = null;
  for (const x of got.filter(x => x.saved)) {
    // a newer workpaper of the same tab, client and year replaces the one already loaded, with the files it brought
    for (const old of files.filter(
      f =>
        f.saved &&
        f !== x &&
        f.saved.tab === x.saved!.tab &&
        (f.saved.gstin || '') === (x.saved!.gstin || '') &&
        (f.saved.fy || '') === (x.saved!.fy || '') &&
        f.hash !== x.hash,
    )) {
      for (const g of files.filter(f => f.fromWp === old.name)) {
        files.splice(files.indexOf(g), 1);
        regState.delete(g);
      }
      files.splice(files.indexOf(old), 1);
      regState.delete(old);
      replaced.push(`${old.name} → ${x.name}`);
    }
    if (add(x)) {
      await restoreWorkpaper(x);
      wpTab = x.saved!.tab;
    }
  }
  for (const x of got.filter(x => !x.saved)) {
    await applyChosenType(x);
    if (!add(x)) continue;
    for (const old of await replacedBy(x)) {
      files.splice(files.indexOf(old), 1);
      regState.delete(old);
      replaced.push(`${old.name} → ${x.name}`);
    }
  }
  wiz.saved = false;
  // the tabs work everything out again from the files: once, after the last file
  await step('Matching and working out the reconciliation…', undefined, `${files.length} file(s) loaded`);
  // a dropped workpaper opens its own tab, except on the Annual return tab, which is built from the other tabs' workpapers
  if (wpTab && wpTab !== tab && tab !== 'annual') setTab(wpTab);
  else render();
  // a saved workpaper brings its files and settings: go straight on to the review
  if (WIZ && wpTab) wiz.afterRestore();
  const msg = [
    dup ? `${dup} duplicate file(s) skipped` : '',
    replaced.length ? `Replaced the workpaper's copy: ${replaced.join(', ')}` : '',
  ].filter(Boolean);
  $('status').textContent = msg.join(' · ');
}

// ---------- saved workpapers: settings, choices and source files carried in the workbook (src/state.ts)
let restored: Restored | null = null;
async function restoreWorkpaper(wp: InFile) {
  const st = wp.saved!;
  await step('Restoring the saved workpaper…', undefined, wp.name);
  // The voucher types chosen in the Revenue reco workpaper mean "not a sale" (Purchase, Payment ... are marked out); the Input Reco
  // workpaper's mean "not a purchase". One shared setting cannot be both, so on the Annual return tab the Revenue reco ones
  // are kept apart (jjglrev:) and used for the sales only, while an Input Reco workpaper without any (all standard) clears
  // what an earlier session left in this browser, so that the purchases are not switched off.
  if (tab === 'annual' && st.tab === 'revenue')
    for (const k of Object.keys(st.keys))
      if (k.startsWith('jjgl:')) {
        store.set(`jjglrev:${k.slice(5)}`, st.keys[k]);
        delete st.keys[k];
      }
  if (tab === 'annual' && st.tab === 'itc' && !Object.keys(st.keys).some(k => k.startsWith('jjgl:')))
    store.del(`jjgl:${st.gstin || '-'}`);
  restored = applyState(wp.name, st);
  // on the Annual return tab, the Input Reco workpaper's matching settings are the ones its match codes were made with
  if (tab === 'annual' && st.tab === 'itc' && st.keys['jjset:itc'] && !files.some(f => f.saved?.tab === 'annual')) {
    restored.undo['jjset:annual'] = store.get('jjset:annual');
    store.set('jjset:annual', st.keys['jjset:itc']);
    restored.lines.push('Matching settings of the Input Reco workpaper, used for the purchase reconciliation here');
  }
  if (st.legal && !$('legal').dataset.touched && !String($('legal').value || '').trim()) $('legal').value = st.legal;
  let n = 0;
  try {
    const saved = await readSavedFiles(await Reader.open(wp.bytes!), st);
    for (const sf of saved)
      for (const y of await classify(sf.name, sf.bytes, parsePdf)) {
        // a books file the person mapped by hand: read it again with those columns
        const bl = st.keys[bookLayoutKey(sf.name)] as ManualLayout | undefined;
        if (bl && y.kind === 'Books ledger') await applyBookLayout(y, bl, sf.bytes);
        y.fromWp = wp.name;
        y.note = `${y.note ? y.note + ' · ' : ''}from the workpaper`;
        if (files.some(z => z.hash && z.hash === y.hash)) continue;
        await applyChosenType(y);
        if (files.some(z => z.name === y.name)) y.name = `${y.name} (${y.kind}${y.period ? ' ' + fmtP(y.period) : ''})`;
        files.push(y);
        n++;
      }
  } catch (e: any) {
    restored.lines.push(`The source files could not be read back: ${e.message}`);
  }
  restored.nFiles = n;
  // registers already on screen pick up the restored mappings
  for (const rs of regState.values()) remap(rs);
  settings.reload();
  flow.reload();
  revenue.reload();
}
/** a books file the user drops replaces the workpaper's copy of the same thing; returns and portal ledgers never change */
async function replacedBy(x: InFile): Promise<InFile[]> {
  if (!['Register', 'Books ledger', 'Customer list'].includes(x.kind)) return [];
  const olds = files.filter(f => f !== x && f.fromWp && f.kind === x.kind);
  if (!olds.length) return [];
  if (x.kind === 'Customer list') return olds;
  if (x.kind === 'Books ledger') {
    const id = (f: InFile) => (f.books!.format === 'ledger' ? `single:${f.books!.ledger}` : f.books!.format);
    return olds.filter(f => f.books && x.books && id(f) === id(x));
  }
  const regKind = async (f: InFile) => {
    try {
      return pickRegister(f.name, await readTable(f.name, f.bytes!)).kind;
    } catch {
      return '';
    }
  };
  const k = await regKind(x);
  const out: InFile[] = [];
  for (const f of olds) if ((await regKind(f)) === k) out.push(f);
  return out;
}
/** shown at the top of the Matching settings step after a workpaper was dropped */
function restoredHtml(): string {
  const r = restored;
  if (!r || !files.some(f => f.name === r.from || f.fromWp === r.from)) return '';
  const fromWp = files.filter(f => f.fromWp === r.from);
  const byKind: Record<string, number> = {};
  for (const f of fromWp) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  const lines = [
    ...r.lines.map(l => (l === 'Matching settings' ? `Matching settings of the ${TAB_NAME[r.state.tab as Tab]} tab` : l)),
    fromWp.length
      ? `${fromWp.length} source file(s): ${Object.entries(byKind)
          .map(([k, v]) => `${v} ${k}`)
          .join(', ')}`
      : '',
  ].filter(Boolean);
  const books = fromWp.some(f => ['Register', 'Books ledger', 'Customer list'].includes(f.kind));
  return `<div class="callout" style="margin:0 0 12px"><b>Restored from ${esc(r.from)}</b>${r.state.savedAt ? ` <span class="muted">(saved ${esc(r.state.savedAt)})</span>` : ''}
    <ul style="margin:6px 0">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
    <span class="muted">Change anything below as usual.${books ? " To use a newer sales / purchase register or GL dump, drop it here: it replaces the workpaper's copy. Returns and portal ledgers stay as filed." : ''}${r.state.tab !== tab ? ` This workpaper is from the ${TAB_NAME[r.state.tab as Tab]} tab.` : ''}</span>
    ${Object.keys(r.undo).length ? '<div style="margin-top:8px"><button class="small ghost" data-wpundo>Keep my earlier settings instead</button></div>' : ''}</div>`;
}
function undoRestore() {
  if (!restored) return;
  undoState(restored);
  restored.undo = {};
  restored.lines = [
    "Your earlier settings are back (the source files from the workpaper are still loaded; remove any you don't want).",
  ];
  for (const rs of regState.values()) remap(rs);
  settings.reload();
  flow.reload();
  revenue.reload();
  render();
}

$('add1a').onclick = () => {
  const g1 = files.find(f => f.kind === 'GSTR-1' && f.gstin);
  openOneAEntry({ gstin: g1?.gstin, add: async f => void (await addFiles([f])) });
};
const drop = $('drop');
drop.onclick = () => $('pick').click();
$('pick').onchange = (e: any) => {
  addFiles(e.target.files);
  e.target.value = '';
};
drop.ondragover = (e: DragEvent) => {
  e.preventDefault();
  drop.classList.add('over');
};
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e: DragEvent) => {
  e.preventDefault();
  drop.classList.remove('over');
  if (e.dataTransfer?.files) addFiles(e.dataTransfer.files);
};

// wizard: files can be dropped anywhere on the page, on any step
if (WIZ) {
  document.addEventListener('dragover', (e: DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  document.addEventListener('drop', (e: DragEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest?.('#drop, #drop2, .dz') || !e.dataTransfer?.files.length) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });
}

$('build').onclick = () => withProgress('Building the workbook…', buildNow);
const buildNow = async () => {
  $('build').disabled = true;
  $('status').textContent = 'Building…';
  $('result').innerHTML = '';
  try {
    const fy = $('fy').value;
    if (tab === 'itc') {
      await buildItcNow(fy);
      $('build').disabled = false;
      return;
    }
    const tpl = new Uint8Array(await (await fetch(templateUrl)).arrayBuffer());
    const res = await buildWorkbook(
      tpl,
      activeFiles().filter(f => f.kind !== 'Register' && f.kind !== 'Portal ledger' && f.kind !== 'Books ledger'),
      fy,
      {
        gstin: $('gstin').value.trim(),
        legalName: $('legal').value.trim(),
        ...registerRows(fy),
        ...review.extra(),
        revenueCompare: revenue.compareRows(),
        reversals: reversalsCard.value(),
        wpTol: settings.get('annual').wpTol,
      },
    );
    res.bytes = await addStateSheets(res.bytes, packState('annual', clientGstin(), fy, nowTxt()));
    const name = `GSTR9_${($('gstin').value || 'client').trim()}_${fy}.xlsx`;
    lastBuild = { warns: res.warns, name };
    rememberWorkbook('annual', clientGstin(), fy, name, res.bytes);
    renderDash();
    const url = URL.createObjectURL(
      new Blob([res.bytes as any], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    const w = [...res.warns].sort(
      (a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level),
    );
    let early = '';
    try {
      early = dash9Html(...(await dash9For(res.bytes)));
    } catch (e: any) {
      early = `<p class="warn-warn">The GSTR-9 summary could not be shown: ${esc(e.message)}</p>`;
    }
    $('result').innerHTML =
      `${early}<p><b>Downloaded ${esc(name)}</b> · <a href="${url}" download="${esc(name)}">download again</a>.
      Open it in Excel and review the Checks sheet.</p>
      ${res.recon?.purchases || res.recon?.sales ? `<p>Reconciliation: ${res.recon.purchases ? `<b>purchases vs 2B</b> ${res.recon.purchases.matched} matched, ${res.recon.purchases.booksOnly} in books only, ${res.recon.purchases.twoBOnly} in 2B only, ${res.recon.purchases.valueDiff} value differences (Recon_Purchases, Recon_Suppliers)` : ''}${res.recon.purchases && res.recon.sales ? ' · ' : ''}${res.recon.sales ? `<b>sales vs GSTR-1</b> ${res.recon.sales.matched} matched, ${res.recon.sales.booksOnly} in books only, ${res.recon.sales.g1Only} in GSTR-1 only, ${res.recon.sales.valueDiff} value differences (Recon_Sales, Recon_Sales_Monthly)` : ''}.</p>` : ''}
      <div class="grid2"><div><table><tr><th>Loaded</th><th class="r">Count</th></tr>${Object.entries(res.counts)
        .map(([k, v]) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`)
        .join('')}</table></div>
      <div><table><tr><th>Key totals (taxable for GSTR-1, tax for 2B)</th><th class="r">Amount</th></tr>${Object.entries(
        res.summary,
      )
        .map(([k, v]) => `<tr><td>${k}</td><td class="r">${v.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>`)
        .join('')}</table></div></div>
      ${w.length ? `<h3 style="font-size:14px;margin:16px 0 0">Messages (${w.length})</h3><ul class="warns">${w.map(x => `<li class="warn-${x.level}">${x.file ? `<b>${esc(x.file)}:</b> ` : ''}${esc(x.msg)}</li>`).join('')}</ul>` : '<p class="muted">No warnings.</p>'}`;
    if (early.includes('d9wrap')) wireDash9($('result'), reviewStore);
    $('status').textContent = '';
  } catch (e: any) {
    $('status').innerHTML = `<span class="warn-error">${esc(e.message)}</span>`;
  }
  $('build').disabled = false;
};

// ---------- step 4: workbook -> GSTR-9 upload JSON
const drop2 = $('drop2');
drop2.onclick = () => $('pick2').click();
drop2.ondragover = (e: DragEvent) => {
  e.preventDefault();
  drop2.classList.add('over');
};
drop2.ondragleave = () => drop2.classList.remove('over');
drop2.ondrop = (e: DragEvent) => {
  e.preventDefault();
  drop2.classList.remove('over');
  const f = e.dataTransfer?.files?.[0];
  if (f) gen(f);
};
$('pick2').onchange = (e: any) => {
  const f = e.target.files?.[0];
  if (f) gen(f);
  e.target.value = '';
};
const fmtN = inr;

async function gen(file: File) {
  const el = $('gen');
  let dash9 = '';
  el.innerHTML = '<span class="muted">Reading workbook…</span>';
  try {
    const tpl = new Uint8Array(await (await fetch(templateUrl)).arrayBuffer());
    const wbBytes = new Uint8Array(await file.arrayBuffer());
    try {
      dash9 = dash9Html(...(await dash9For(wbBytes)));
    } catch (e: any) {
      // the summary is a view only: the JSON below does not depend on it
      dash9 = `<p class="warn-warn">The GSTR-9 summary could not be shown: ${esc(e.message)}</p>`;
    }
    const r = await generate9(wbBytes, tpl);
    const errors = r.msgs.filter(m => m.level === 'error'),
      others = r.msgs.filter(m => m.level !== 'error');
    const name = `${r.gstin || 'GSTIN'}_${r.fy}_GSTR9_upload.json`;
    const url = URL.createObjectURL(new Blob([r.text], { type: 'application/json' }));
    const heads = ['txval', 'camt', 'samt', 'iamt', 'csamt'];
    const rows = r.lines
      .map(
        l =>
          `<tr><td>${esc(l.table.replace('table', 'Table '))}</td><td>${esc(l.field)}</td>${heads.map(h => `<td class="r">${h in l.values ? fmtN(l.values[h]) : ''}</td>`).join('')}<td class="r">${'txpyble' in l.values ? fmtN(l.values.txpyble) : ''}</td></tr>`,
      )
      .join('');
    const ig = r.integrity;
    const igErr = ig?.items.filter(i => i.level === 'error') ?? [];
    const igHtml = ig
      ? `<h3 class="eyebrow" style="margin:6px 0 0">Edit check${ig.builtAt ? ` · built by the Loader on ${esc(ig.builtAt)}` : ''}</h3>
      <ul class="warns">${ig.items.map(i => `<li class="warn-${i.level === 'info' ? 'ok' : i.level}"><b>${esc(i.area)}:</b> ${esc(i.msg)}</li>`).join('')}</ul>
      ${
        ig.adjustments.length
          ? `<details style="margin-top:8px" open><summary class="eyebrow" style="cursor:pointer">Your adjustments and Basis changes (${ig.adjustments.length})</summary>
        <table style="margin-top:6px"><tr><th>Row</th><th>Change</th><th>Detail</th><th>Remark</th></tr>${ig.adjustments.map(a => `<tr><td>${esc(a.where)}</td><td>${esc(a.what)}</td><td>${esc(a.values)}</td><td>${esc(a.remark)}</td></tr>`).join('')}</table></details>`
          : '<p class="muted">No adjustments or Basis changes.</p>'
      }`
      : '';
    const dlBtn = `<a id="dl9" href="${url}" download="${esc(name)}"><button>Download ${esc(name)}</button></a>`;
    el.innerHTML = `${dash9}
      <p><b>${esc(r.gstin)} · FY ${esc(r.fy)}</b> · ${r.lines.length} entries ready.</p>
      ${igHtml}
      ${
        errors.length
          ? `<ul class="warns">${errors.map(m => `<li class="warn-error">${esc(m.msg)}</li>`).join('')}</ul><p class="warn-error">Fix the errors above and drop the saved workbook again. The JSON is not offered while errors remain.</p>`
          : igErr.length
            ? `<p class="warn-error" style="margin-top:12px">The workbook differs from what the Loader produced (see the edit check). Review those changes before uploading.</p>
            <label style="display:flex;gap:8px;align-items:center;text-transform:none;letter-spacing:0;font-weight:300;font-size:14px;color:var(--strong)"><input type="checkbox" id="ack" style="min-width:0"/> I have reviewed these changes and want to generate the JSON anyway</label>
            <p id="dlwrap" style="display:none">${dlBtn}</p>`
            : `<p>${dlBtn}</p>`
      }
      ${others.length ? `<h3 class="eyebrow" style="margin:16px 0 0">Review before uploading (${others.length})</h3><ul class="warns">${others.map(m => `<li class="warn-${m.level}">${esc(m.msg)}</li>`).join('')}</ul>` : ''}
      <details style="margin-top:14px"><summary class="eyebrow" style="cursor:pointer">What goes into the JSON</summary>
        <table style="margin-top:8px"><tr><th>Table</th><th>Field</th><th class="r">Taxable</th><th class="r">Central</th><th class="r">State/UT</th><th class="r">Integrated</th><th class="r">Cess</th><th class="r">Payable</th></tr>${rows}</table>
        <p class="muted">6A, 8A and the paid columns of Table 9 are not uploaded: the portal fills them. Rows that are zero both here and on the portal are left out, as the GSTN offline tool does.</p></details>
      <h3 class="eyebrow" style="margin:18px 0 0">Uploading on the portal</h3>
      <ol class="steps"><li>Returns Dashboard › select the financial year › Annual Return (GSTR-9) › <b>Prepare Offline</b>.</li>
        <li>Upload tab › choose this JSON › Upload. Wait for the status to show <b>Processed</b> (or download the error report if it shows Processed with Error).</li>
        <li>Back on the GSTR-9 tile, <b>Prepare Online</b> › Preview draft GSTR-9 (PDF) and compare it with the workbook.</li>
        <li>Uploading only saves a draft. Compute liabilities, pay any late fee, and file with DSC / EVC when the preview matches.</li></ol>`;
    if (dash9.includes('d9wrap')) wireDash9(el, reviewStore);
    const ack = document.getElementById('ack') as HTMLInputElement | null;
    if (ack)
      ack.onchange = () => {
        (document.getElementById('dlwrap') as HTMLElement).style.display = ack.checked ? 'block' : 'none';
      };
  } catch (e: any) {
    // the summary is still useful when the JSON cannot be made (it shows what is wrong)
    el.innerHTML = `${dash9}<p class="warn-error">${esc(e.message)}</p>`;
    if (dash9.includes('d9wrap')) wireDash9(el, reviewStore);
  }
}

// ---------- registers: column mapping
interface RegState {
  sheets: RegSheet[];
  sheet: number;
  header: number;
  kind: RegKind;
  /** the user confirmed the type of this file (file list), so it is not guessed or forced again */
  userKind?: boolean;
  /** what made the tool read the file as sales or purchases ('' = a guess) */
  why?: string;
  map: Mapping;
  d: Record<string, string>;
  /** Zoho Books Bills / Expenses sheets: the mapping read from the Zoho column names, per sheet */
  zoho?: Map<number, { kind: ZohoKind; map: Mapping }>;
}
const regState = new Map<InFile, RegState>();
/** file type confirmed by the user, per file name (saved in the workpapers) */
const FTYPE_KEY = 'jjftype';
function fileTypeError(f: InFile, msg: string) {
  $('status').textContent = `${f.name}: ${msg}`;
  render();
}
/** key of the saved mapping before Zoho recognition (also what the register's defaults are kept under) */
const legacySig = (st: RegState) =>
  'jjmap:' +
  st.kind +
  ':' +
  (st.sheets[st.sheet].rows[st.header] || [])
    .filter(v => !isAutoHeader(v))
    .map(v =>
      String(v ?? '')
        .trim()
        .toLowerCase(),
    )
    .join('|');
/** Zoho sheets keep their mapping under their own key, so a mapping saved before Zoho was recognised (often incomplete or wrong) does not hide the pre-filled one */
const sigOf = (st: RegState) => {
  const k = legacySig(st);
  return st.zoho?.get(st.sheet) ? k.replace(/^jjmap:(\w+):/, 'jjmap:$1:zoho:') : k;
};

/** the register's defaults (ITC type, status, rows without GSTIN...) are remembered with its mapping; not the claim year */
const dKeyOf = (st: RegState) => legacySig(st).replace(/^jjmap:/, 'jjmapd:');
async function initReg(f: InFile) {
  const sheets = await readTable(f.name, f.bytes!);
  const { sheet, header, kind } = pickRegister(f.name, sheets);
  const st: RegState = { sheets, sheet, header, kind, map: {}, d: {} };
  let zohoSheet = -1;
  // Zoho Books Bills / Expenses: add the worked-out columns (taxable value, invoice no., reverse-charge tax) and remember the Zoho mapping
  sheets.forEach((sh, i) => {
    const hd = detectHeader(sh.rows, PURCHASE_FIELDS);
    const z = zohoPrepare(sh.rows, hd);
    if (!z) return;
    sh.rows = z.rows;
    (st.zoho ||= new Map()).set(i, { kind: z.kind, map: z.map });
    zohoSheet = zohoSheet < 0 ? i : zohoSheet;
  });
  // a Zoho Bills / Expenses export is always a purchase register, and its Zoho sheet is the one to read
  if (zohoSheet >= 0) {
    st.sheet = zohoSheet;
    st.kind = 'purchases';
    st.header = detectHeader(sheets[zohoSheet].rows, PURCHASE_FIELDS);
  }
  const chosen = ((store.get(FTYPE_KEY) || {}) as Record<string, string>)[f.name];
  if (chosen === 'sales' || chosen === 'purchases') {
    st.kind = chosen;
    st.userKind = true;
    st.why = 'chosen by you';
    st.header = detectHeader(sheets[st.sheet].rows, fieldsOf(chosen));
  }
  remap(st);
  regState.set(f, st);
}
function remap(st: RegState) {
  const z = st.kind === 'purchases' ? st.zoho?.get(st.sheet) : undefined;
  // a Zoho bill's mapping saved before Zoho was recognised is kept when it is complete (old workpapers); expenses never had a usable one
  const old: Mapping | undefined = z && z.kind === 'bill' ? store.get(legacySig(st)) : undefined;
  const oldOk = old && fieldsOf(st.kind).every(x => !x.required || isMapped(old[x.id]));
  st.map =
    store.get(sigOf(st)) ||
    (oldOk ? old : undefined) ||
    (z ? { ...z.map } : guessMappingFull(st.sheets[st.sheet].rows, st.header, fieldsOf(st.kind)));
  st.d = { ...(store.get(dKeyOf(st)) || {}), claimFy: st.d.claimFy };
  if (!st.d.claimFy) delete st.d.claimFy;
}
const defaults = (st: RegState) => ({
  noGstinZeroTax: st.d.noGstinZeroTax || 'EXEMPT',
  itcType: st.d.itcType || 'Inputs',
  status: st.d.status || 'Availed',
  claimFy: st.d.claimFy || $('fy').value,
  purNoGstin: st.d.purNoGstin || (isMapped(st.map.gstin) ? 'RCM-UNREG' : 'B2B'),
});

function renderRegisters() {
  let regs = activeFiles().filter(f => f.kind === 'Register');
  // each tab maps only the registers it uses (a file still being read is shown); change a file's type in the file list
  const wantKind = tab === 'revenue' ? 'sales' : tab === 'itc' || tab === 'flow' ? 'purchases' : null;
  if (wantKind) regs = regs.filter(f => !regState.get(f) || regState.get(f)!.kind === wantKind);
  $('regcard').style.display = regs.length ? '' : 'none';
  const box = $('regs');
  box.innerHTML = '';
  for (const f of regs) {
    const st = regState.get(f);
    const div = document.createElement('div');
    div.className = 'reg';
    box.appendChild(div);
    if (!st) {
      div.innerHTML = `<h3>${esc(f.name)}</h3><span class="muted">Reading…</span>`;
      initReg(f)
        .then(() => {
          render(); // also shows the type choice in the file list
          // the other tabs read the register too, once its columns are known
          flow.refresh();
          revenue.refresh();
        })
        .catch(e => {
          f.kind = 'Unknown';
          f.note = e.message;
          render();
        });
      continue;
    }
    const sh = st.sheets[st.sheet],
      hdr = sh.rows[st.header] || [];
    const isDateCol = (i: number) => /date|dt\b/i.test(String(hdr[i] ?? ''));
    const sample = (i: number) => {
      for (const r of sh.rows.slice(st.header + 1, st.header + 30)) {
        const v = r?.[i];
        if (v !== null && v !== undefined && v !== '')
          return (
            typeof v === 'number' && isDateCol(i) && v > 20000 && v < 80000
              ? new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10).split('-').reverse().join('-')
              : String(v)
          ).slice(0, 18);
      }
      return '';
    };
    const colName = (i: number) => esc(hdr[i] ?? `Column ${i + 1}`);
    const colOpts = (sel: number | undefined, first = '— not in register —', skip: number[] = []) =>
      `<option value="-1">${first}</option>` +
      hdr
        .map((h, i) =>
          skip.includes(i)
            ? ''
            : `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h ?? `Column ${i + 1}`)}${sample(i) ? ' · e.g. ' + esc(sample(i)) : ''}</option>`,
        )
        .join('');
    /** amount fields can take several columns (Tally columnar: one column per ledger), summed per row */
    const fieldCtl = (x: FieldDef) => {
      const cols = colsOf(st.map[x.id]);
      if (!x.multi || cols.length < 2)
        return (
          `<select data-f="${x.id}">${colOpts(cols[0])}</select>` +
          (x.multi && cols.length
            ? `<select data-add="${x.id}" class="addcol">${colOpts(undefined, '+ add another column (summed)', cols)}</select>`
            : '')
        );
      return `<div class="chips">${cols.map(j => `<span class="chip">${colName(j)}<button class="link" data-rm="${x.id}:${j}" title="remove">×</button></span>`).join('')}</div>
        <select data-add="${x.id}" class="addcol">${colOpts(undefined, `+ add column (sum of ${cols.length})`, cols)}</select>`;
    };
    const fields = fieldsOf(st.kind);
    const dsel = (key: string, label: string, opts: string[], cur: string) =>
      `<label>${label}<select data-d="${key}">${opts.map(o => `<option ${o === cur ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
    const dd = defaults(st);
    const missing = fields.filter(x => x.required && !isMapped(st.map[x.id]));
    const columnar =
      (!st.zoho?.get(st.sheet) && looksColumnar(hdr)) || fields.some(x => x.multi && colsOf(st.map[x.id]).length > 1);
    let prevHtml = '';
    if (!missing.length) {
      const n = normalise(st.kind, sh.rows, st.header, st.map, dd, $('fy').value);
      const unused = columnar ? unusedAmountCols(sh.rows, st.header, st.map) : [];
      const cols =
        st.kind === 'sales'
          ? [
              'Date',
              'No.',
              'Customer',
              'GSTIN',
              'POS',
              'Supply type',
              'Doc',
              'HSN',
              'UQC',
              'Qty',
              'Rate',
              'Taxable',
              'CGST',
              'SGST',
              'IGST',
              'Cess',
            ]
          : [
              'Date',
              'No.',
              'Supplier',
              'GSTIN',
              'Supply type',
              'ITC type',
              'ITC status',
              'Claimed FY',
              'HSN',
              'UQC',
              'Qty',
              'Rate',
              'Taxable',
              'CGST',
              'SGST',
              'IGST',
              'Cess',
            ];
      const fmt = (v: any, i: number) =>
        i === 0 && typeof v === 'number'
          ? new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10).split('-').reverse().join('-')
          : (v ?? '');
      prevHtml = `<p style="margin:6px 0">${n.stats.lines} lines → ${n.stats.docs} documents${n.stats.credit ? ` · ${n.stats.credit} credit / debit-note lines (taken as reductions)` : ''}${n.stats.dateFmt === 'mdy' ? ' · <b>dates read as month/day/year</b> (some days are above 12 in the second place)' : ''}${n.stats.skipped ? ` · ${n.stats.skipped} rows skipped (no number / no amount / totals)` : ''}${n.stats.noNumber ? ` · <b>${n.stats.noNumber} line(s) have no invoice no.</b>: kept, numbered "NO-NUMBER date party" (matching to 2B will go by party, date and amount)` : ''}
        ${n.stats.grossOff ? ` · <span class="warn-error">${n.stats.grossOff} documents where taxable + tax (+ round off) ≠ gross total, e.g. ${n.stats.grossOffEg.map(esc).join(', ')}: a ledger column is probably missing or mapped twice</span>` : ''}
        ${n.stats.badDates ? ` · <span class="warn-error">${n.stats.badDates} unreadable dates</span>` : ''}${n.stats.outsideFy ? ` · <span class="warn-warn">${n.stats.outsideFy} lines dated outside FY ${esc($('fy').value)}</span>` : ''}</p>
        <p class="muted" style="margin:4px 0">Totals: ${(st.kind === 'sales'
          ? [
              ['Taxable', 11],
              ['CGST', 12],
              ['SGST', 13],
              ['IGST', 14],
              ['Cess', 15],
            ]
          : ([
              ['Taxable', 12],
              ['CGST', 13],
              ['SGST', 14],
              ['IGST', 15],
              ['Cess', 16],
            ] as [string, number][])
        )
          .map(([l, j]) => `${l} <b>${fmtN(n.rows.reduce((a, r) => a + (+(r[j as number] ?? 0) || 0), 0))}</b>`)
          .join(' · ')}</p>
        ${unused.length ? `<p class="warn-warn" style="margin:6px 0">Amount columns not used: ${unused.map(colName).join(', ')}. If any is a purchase / expense or tax ledger, add it to Taxable value or the tax head.</p>` : ''}
        <div class="prev"><table><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr>${n.rows
          .slice(0, 5)
          .map(r => `<tr>${cols.map((_, i) => `<td>${esc(fmt(r[i], i))}</td>`).join('')}</tr>`)
          .join('')}</table></div>`;
    } else prevHtml = `<p class="warn-error">Map the required fields: ${missing.map(m => esc(m.label)).join(', ')}</p>`;
    div.innerHTML = `<h3>${esc(f.name)}</h3>
      <div class="row">
        <label ${tab === 'itc' ? 'style="display:none"' : ''}>Register type<select data-k="kind"><option value="sales" ${st.kind === 'sales' ? 'selected' : ''}>Sales register</option><option value="purchases" ${st.kind === 'purchases' ? 'selected' : ''}>Purchase register</option></select></label>
        ${st.sheets.length > 1 ? `<label>Sheet<select data-k="sheet">${st.sheets.map((x, i) => `<option value="${i}" ${i === st.sheet ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
        <label>Header row<input data-k="header" type="number" min="1" value="${st.header + 1}" style="min-width:0;width:90px"/></label>
      </div>
      ${columnar ? `<p class="callout">This looks like a <b>Tally columnar register</b> (one column per ledger). Taxable value is the sum of the purchase / sales / expense ledger columns picked below, and each tax head is the sum of its tax-ledger columns. Check that every ledger is included and that Gross Total, Round Off and TDS are not.</p>` : ''}
      ${st.zoho?.get(st.sheet) ? `<p class="callout">This is a <b>Zoho Books ${st.zoho.get(st.sheet)!.kind === 'bill' ? 'Bills' : 'Expenses'}</b> export, so the columns are filled in from Zoho's own headings. Columns headed <b>[JJ] …</b> at the right are worked out here: ${st.zoho.get(st.sheet)!.kind === 'expense' ? 'taxable value (Expense Amount is the invoice value, so tax is taken out), invoice no. (Reference#, else the Zoho entry number; expenses outside GST are left out), ' : 'invoice no., '}supply type (reverse charge, import, SEZ) and the tax on reverse-charge lines. Zoho writes one row per item; they are added up per invoice.</p>` : ''}
      <div class="mapgrid">${fields.map(x => `<label><span>${esc(x.label)}${x.required ? ' <span class="req">*</span>' : ''}</span>${fieldCtl(x)}</label>`).join('')}</div>
      <div class="row">${
        st.kind === 'sales'
          ? dsel('noGstinZeroTax', 'No-GSTIN rows with no tax are', ['EXEMPT', 'NIL', 'NON-GST', 'EXP-WOP'], dd.noGstinZeroTax)
          : dsel('itcType', 'Default ITC type', ['Inputs', 'Input Services', 'Capital Goods'], dd.itcType) +
            dsel('status', 'Default ITC status', ['Availed', 'Not availed'], dd.status) +
            dsel('claimFy', 'ITC claimed in (default)', [$('fy').value, fyShift($('fy').value, 1)], dd.claimFy) +
            dsel('purNoGstin', 'Rows without supplier GSTIN are', ['RCM-UNREG', 'IMPS', 'IMPG', 'B2B'], dd.purNoGstin)
      }</div>
      ${st.kind === 'purchases' && !isMapped(st.map.gstin) ? '<p class="warn-warn" style="margin:8px 0 0">No supplier GSTIN column: the GSTIN will be taken from GSTR-2B by supplier name (or invoice no. + amount) when reconciling. Map the GSTIN column if the register has one.</p>' : ''}
      <p class="muted" style="margin:8px 0 0">Supply type is taken from the mapped column when present; otherwise rows with a valid GSTIN are B2B and the rest follow the defaults. You can still correct individual lines in the workbook's Books sheets.</p>
      ${prevHtml}`;
    const save = () => {
      store.set(sigOf(st), st.map);
      renderRegisters();
    };
    div.querySelectorAll('select[data-f]').forEach(
      (el: any) =>
        (el.onchange = () => {
          st.map[el.dataset.f] = +el.value;
          save();
        }),
    );
    div.querySelectorAll('select[data-add]').forEach(
      (el: any) =>
        (el.onchange = () => {
          const id = el.dataset.add,
            j = +el.value;
          if (j >= 0) {
            st.map[id] = [...new Set([...colsOf(st.map[id]), j])];
            save();
          }
        }),
    );
    div.querySelectorAll('button[data-rm]').forEach(
      (el: any) =>
        (el.onclick = () => {
          const [id, j] = el.dataset.rm.split(':');
          const left = colsOf(st.map[id]).filter(c => c !== +j);
          st.map[id] = left.length === 1 ? left[0] : left.length ? left : -1;
          save();
        }),
    );
    div.querySelectorAll('select[data-d]').forEach(
      (el: any) =>
        (el.onchange = () => {
          st.d[el.dataset.d] = el.value;
          const { claimFy: _c, ...keep } = st.d;
          store.set(dKeyOf(st), keep);
          renderRegisters();
        }),
    );
    (div.querySelector('select[data-k="kind"]') as any).onchange = (e: any) => {
      st.kind = e.target.value;
      st.header = detectHeader(st.sheets[st.sheet].rows, fieldsOf(st.kind));
      remap(st);
      renderRegisters();
    };
    const shSel = div.querySelector('select[data-k="sheet"]') as any;
    if (shSel)
      shSel.onchange = (e: any) => {
        st.sheet = +e.target.value;
        st.header = detectHeader(st.sheets[st.sheet].rows, fieldsOf(st.kind));
        remap(st);
        renderRegisters();
      };
    (div.querySelector('input[data-k="header"]') as any).onchange = (e: any) => {
      st.header = Math.max(0, +e.target.value - 1);
      remap(st);
      renderRegisters();
    };
  }
  renderSuppliers();
}
/** the GST accounts of the GL dump: the choices saved for the client (shared with the GST ledger flow tab), the rest guessed from the names */
const glAccKey = () => `jjflow:acc:${clientGstin() || '-'}`;
const glAccMap = (books: BookFile[]): AccMap => effectiveAccMap(books, (store.get(glAccKey()) as AccMap) || {});
/** card: which GL accounts are GST and which carry the ITC availed (the purchase invoices come from the vouchers that debit the input ones) */
function glAccountsHtml(books: BookFile[]): string {
  const m = glAccMap(books);
  const rows = accountsOf(books.filter(b => b.format !== 'ledger'))
    .filter(a => m[a.name])
    .map(
      a =>
        `<tr><td>${esc(a.name)}</td><td class="num">${a.lines}</td><td><select class="small" data-glacc="${esc(a.name)}">${(Object.keys(ACC_TYPE_LABEL) as AccType[]).map(k => `<option value="${k}" ${m[a.name].type === k ? 'selected' : ''}>${ACC_TYPE_LABEL[k]}</option>`).join('')}</select></td></tr>`,
    )
    .join('');
  return `<details class="gaps" style="margin-top:8px"><summary><b>GST accounts in the GL dump</b> <span class="muted">(check which are Input tax: purchases are the vouchers that debit them; same choices as the GST ledger flow tab)</span></summary>
    <table class="cov" style="margin-top:6px"><tr><th>Account</th><th>Lines</th><th>What it is</th></tr>${rows}</table></details>`;
}
/** purchases built from the GL dump in the last registerRows call (null = a register was used, or no GL dump) */
let glPurch: GlPurchases | null = null;
/** normalised register rows per kind, for the build */
function registerRows(fy: string, lenient = false, t: Tab = tab) {
  const out: { sales?: any[][]; purchases?: any[][] } = {};
  // Annual return from workpapers: the purchases are the Input Reco workpaper's, so a purchase register that came out of
  // another workpaper (the Revenue reco one may carry a stray one) does not count
  const itcWp = t === 'annual' ? activeFiles(t).find(f => f.saved?.tab === 'itc') : undefined;
  for (const f of activeFiles(t).filter(x => x.kind === 'Register')) {
    const st = regState.get(f);
    if (!st) continue;
    if (itcWp && st.kind === 'purchases' && f.fromWp && f.fromWp !== itcWp.name) continue;
    if (fieldsOf(st.kind).some(x => x.required && !isMapped(st.map[x.id]))) {
      if (lenient) continue;
      throw new Error(
        `${f.name}: choose which column holds the date, invoice number and amount (step Client & year, Map register columns), then try again`,
      );
    }
    const n = normalise(st.kind, st.sheets[st.sheet].rows, st.header, st.map, defaults(st), fy);
    pushAll((out[st.kind] ||= []), n.rows);
  }
  // no purchase register on the ITC tab: build the invoices from a GL dump (with the ledger master, if one is loaded)
  glPurch = null;
  if (!out.purchases && (t === 'itc' || t === 'annual')) {
    const gl = activeFiles(t).filter(f => f.kind === 'Books ledger' && f.books && f.books.format !== 'ledger');
    if (gl.length) {
      const g = purchasesFromGl(
        gl.map(f => f.books!),
        fy,
        activeFiles(t).flatMap(f => f.master ?? []),
        glAccMap(gl.map(f => f.books!)),
        readCtl(clientGstin()),
      );
      if (g.rows.length) out.purchases = g.rows;
      glPurch = g;
    }
  }
  // Annual return, no sales register: the revenue ledgers of the GL dump, classed as in the Revenue reco tab
  if (!out.sales && t === 'annual') {
    const gl = activeFiles(t).filter(f => f.kind === 'Books ledger' && f.books);
    if (gl.length) {
      const g = clientGstin() || '-';
      const r = glDocs(
        gl.map(f => f.books!),
        (store.get(`jjrev:cls:${g}`) as Record<string, RevClass>) || {},
        fy,
        {
          acc: (store.get(`jjflow:acc:${g}`) as AccMap) || {},
          master: activeFiles(t).flatMap(f => f.master ?? []),
          ctl: readSalesCtl(clientGstin()),
        },
      );
      const rows = r.docs.filter(d => d.cls !== 'nosupply').map(d => d.row.slice(0, 16));
      if (rows.length) out.sales = rows;
    }
  }
  // supplier names the user confirmed against 2B → their GSTIN
  if (out.purchases && !lenient) applyAliases(out.purchases, confirmedAliases());
  return out;
}

// ---------- supplier names: books rows without GSTIN, matched to 2B suppliers by approximate name, confirmed by the user
const ALIAS_KEY = 'jjalias';
const aliasStore = (): Record<string, string> => store.get(ALIAS_KEY) || {};
const confirmedAliases = () => new Map(Object.entries(aliasStore()).filter(([, g]) => g));
const supPick = new Map<string, string>(); // name key → GSTIN chosen in the dropdown (not yet confirmed)
function renderSuppliers() {
  const card = $('supcard'),
    box = $('sups');
  const b2 = activeFiles().filter(f => f.kind === 'GSTR-2B');
  const pur = b2.length ? registerRows($('fy').value, true).purchases : undefined;
  queueMicrotask(() => review.refresh()); // after module init (review is declared further down)
  const sup2b = b2.length ? suppliersFrom2B(b2.map(f => f.json)) : new Map();
  const sug = pur ? supplierSuggestions(pur, sup2b, settings.get(mode()).supNameMin / 100) : [];
  const allSup = [...sup2b.values()].sort((a, b) => (a.name || a.gstin).localeCompare(b.name || b.gstin));
  const exact = sug.filter(x => x.exact),
    approx = sug.filter(x => !x.exact);
  card.style.display = sug.length ? '' : 'none';
  if (!sug.length) {
    box.innerHTML = '';
    return;
  }
  const al = aliasStore();
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const rowsHtml = approx
    .map(x => {
      const conf = al[x.key];
      const cur = conf || supPick.get(x.key) || x.cands[0]?.gstin || '';
      const strong = isStrong(x.cands[0]);
      const multi = x.cands[0]?.multi;
      const candSet = new Set(x.cands.map(c => c.gstin));
      // suggestions first, then every other 2B supplier so the user can pair names the system did not suggest
      const opts =
        (x.cands.length ? '' : `<option value="" ${cur ? '' : 'selected'}>— pick the supplier in 2B —</option>`) +
        (x.cands.length
          ? `<optgroup label="Suggested">${x.cands.map(c => `<option value="${c.gstin}" ${c.gstin === cur ? 'selected' : ''}>${esc(c.name || c.gstin)} · ${c.gstin} · ${pct(c.score)}${c.invHits ? ` · ${c.invHits} invoice no. match` : ''}</option>`).join('')}</optgroup>`
          : '') +
        `<optgroup label="All suppliers in 2B">${allSup
          .filter(c => !candSet.has(c.gstin))
          .map(
            c =>
              `<option value="${c.gstin}" ${c.gstin === cur ? 'selected' : ''}>${esc(c.name || c.gstin)} · ${c.gstin}</option>`,
          )
          .join('')}</optgroup>`;
      const state = conf
        ? `<span class="tag ok-tag">Confirmed</span> <button class="link" data-undo="${esc(x.key)}">undo</button>`
        : conf === ''
          ? `<span class="tag no-tag">No match</span> <button class="link" data-undo="${esc(x.key)}">undo</button>`
          : `<button class="small" data-ok="${esc(x.key)}">Confirm</button> <button class="link" data-no="${esc(x.key)}">${x.cands.length ? 'Not this supplier' : 'Not in 2B'}</button>`;
      return `<tr class="${conf ? 'confirmed' : ''}"><td><b>${esc(x.name)}</b><div class="muted">${x.docs} invoice(s) · ITC ${fmtN(x.tax)}</div></td>
      <td><select data-pick="${esc(x.key)}" ${conf !== undefined ? 'disabled' : ''}>${opts}</select>${strong && conf === undefined ? '<div class="ok-text" style="font-size:12px">Strong match</div>' : multi && conf === undefined ? '<div class="warn-warn" style="font-size:12px">2B has more than one GSTIN under this name: pick the right one, or leave it to match by invoice no. and amount</div>' : !x.cands.length && conf === undefined ? '<div class="muted" style="font-size:12px">No similar name found: pick the supplier yourself if it is in 2B</div>' : ''}</td><td class="act">${state}</td></tr>`;
    })
    .join('');
  const pending = approx.filter(x => al[x.key] === undefined && x.cands.length);
  const unsuggested = approx.filter(x => !x.cands.length).length;
  const strongPending = pending.filter(x => isStrong(x.cands[0]));
  box.innerHTML = `${exact.length ? `<p class="ok-text" style="margin:0 0 10px">${exact.length} supplier name(s) match a 2B supplier exactly and get its GSTIN automatically.</p>` : ''}
    ${
      approx.length
        ? `<div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="muted">${approx.length} supplier name(s) without a GSTIN don't exactly match a name in 2B${unsuggested ? ` (${unsuggested} with no similar name)` : ''}. Pick the right supplier (suggestions first, or any supplier in 2B) and confirm. Confirmed names are remembered for next time.</span>
      ${strongPending.length ? `<button class="small" id="supAllStrong">Confirm ${strongPending.length} strong match(es)</button>` : ''}</div>
      <div class="tablewrap"><table class="sup"><tr><th>Name in books</th><th>Supplier in GSTR-2B</th><th></th></tr>${rowsHtml}</table></div>`
        : ''
    }`;
  const setAlias = (k: string, g: string | null) => {
    const a = aliasStore();
    if (g === null) delete a[k];
    else a[k] = g;
    store.set(ALIAS_KEY, a);
    renderSuppliers();
  };
  const pickOf = (k: string) => supPick.get(k) ?? approx.find(x => x.key === k)?.cands[0]?.gstin ?? '';
  box.querySelectorAll('select[data-pick]').forEach((el: any) => (el.onchange = () => supPick.set(el.dataset.pick, el.value)));
  box.querySelectorAll('button[data-ok]').forEach(
    (el: any) =>
      (el.onclick = () => {
        const g = pickOf(el.dataset.ok);
        if (g) setAlias(el.dataset.ok, g);
      }),
  );
  box.querySelectorAll('button[data-no]').forEach((el: any) => (el.onclick = () => setAlias(el.dataset.no, '')));
  box.querySelectorAll('button[data-undo]').forEach((el: any) => (el.onclick = () => setAlias(el.dataset.undo, null)));
  const all = box.querySelector('#supAllStrong') as any;
  if (all)
    all.onclick = () => {
      const a = aliasStore();
      for (const x of strongPending) a[x.key] = pickOf(x.key);
      store.set(ALIAS_KEY, a);
      renderSuppliers();
    };
}

// ---------- review matches (step 4): runs the reconciliation in the page; settings and manual decisions go into the build
// ---------- matching settings (step before any matching, one set per tab)
const settings = new SettingsCard(
  $('settings'),
  t => {
    if (t !== tab) return;
    if (t === 'flow') flow.refresh();
    else if (t === 'revenue') revenue.refresh();
    else {
      renderSuppliers(); // refreshes the review too
      if (t === 'annual') revenue.refresh();
    }
  },
  box => {
    const h = restoredHtml();
    if (!h) return;
    box.insertAdjacentHTML('afterbegin', h);
    const u = box.querySelector('[data-wpundo]') as any;
    if (u) u.onclick = undoRestore;
  },
);
for (const id of ['rv', 'flLines', 'rvB2c', 'rvItems']) attachFullscreen(document.getElementById(id));
for (const id of ['rv', 'flLines', 'rvB2c', 'rvItems']) attachColResize(document.getElementById(id));
const review = new Review(
  $('rvcard'),
  $('rv'),
  () => {
    if (!files.length || tab === 'flow' || tab === 'revenue') return null;
    let regs: any;
    try {
      regs = registerRows($('fy').value);
    } catch (e: any) {
      regs = e.message;
    }
    return {
      files: activeFiles().filter(f => f.kind !== 'Portal ledger' && f.kind !== 'Books ledger'),
      fy: $('fy').value,
      mode: mode(),
      gstin: $('gstin').value.trim(),
      regs,
    };
  },
  () => settings.get(mode()).match,
  () => settings.get(mode()).kw,
);

// ---------- monthly mode build
async function buildItcNow(fy: string) {
  try {
    const tpl = new Uint8Array(await (await fetch(itcTemplateUrl)).arrayBuffer());
    const regs = registerRows(fy);
    const res = await buildItc(
      tpl,
      activeFiles().filter(f => f.kind !== 'Register' && f.kind !== 'Portal ledger' && f.kind !== 'Books ledger'),
      fy,
      {
        gstin: $('gstin').value.trim(),
        legalName: $('legal').value.trim(),
        purchases: regs.purchases,
        ...review.extra(),
        reversals: reversalsCard.value(),
      },
    );
    res.bytes = await addStateSheets(res.bytes, packState('itc', clientGstin(), fy, nowTxt()));
    const p = res.periods;
    const label = !p.length ? fy : p.length === 1 ? p[0] : `${p[0]}-${p[p.length - 1]}`;
    const name = `ITC_Recon_${($('gstin').value || 'client').trim()}_${label}.xlsx`;
    rememberWorkbook('itc', clientGstin(), fy, name, res.bytes);
    const url = URL.createObjectURL(
      new Blob([res.bytes as any], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
    const errs = res.warns.filter(w => w.level === 'error');
    if (!errs.length) {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
    }
    const P = res.position,
      heads = ['Central', 'State/UT', 'Integrated', 'Cess', 'Total'];
    const line = (lab: string, v?: number[], strong = false) =>
      v
        ? `<tr${strong ? ' style="font-weight:500"' : ''}><td>${lab}</td>${[...v, v.reduce((a, b) => a + b, 0)].map(x => `<td class="r">${fmtN(x)}</td>`).join('')}</tr>`
        : '';
    const w = [...res.warns].sort(
      (a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level),
    );
    $('result').innerHTML =
      (errs.length
        ? ''
        : `<p><b>Downloaded ${esc(name)}</b> · <a href="${url}" download="${esc(name)}">download again</a>.</p>`) +
      (res.recon
        ? `<p>${res.recon.matched} matched · ${res.recon.booksOnly} in books only · ${res.recon.twoBOnly} in 2B only · ${res.recon.valueDiff} value differences</p>
        <table><tr><th>ITC position</th>${heads.map(h => `<th class="r">${h}</th>`).join('')}</tr>
        ${line('Available as per GSTR-2B', P.available)}${line('As per books (compared invoices)', P.books)}${line('Claimable: matched invoices (lower of books and 2B)', P.claimable, true)}
        ${line('In books, not in 2B (do not claim)', P.booksOnly)}${line('In 2B, not in books', P.twoBOnly)}${line('Value differences (books - 2B)', P.valueDiff)}</table>`
        : '') +
      (w.length
        ? `<ul class="warns">${w.map(x => `<li class="warn-${x.level}">${x.file ? `<b>${esc(x.file)}:</b> ` : ''}${esc(x.msg)}</li>`).join('')}</ul>`
        : '') +
      `<p class="muted">To match invoices manually: type the same Match code on the rows in Recon_Purchases, save, and drop the workbook here again with the same files.</p>`;
    $('status').textContent = '';
  } catch (e: any) {
    $('status').innerHTML = `<span class="warn-error">${esc(e.message)}</span>`;
  }
}

const reversalsCard = new ReversalsCard($('revcard'), $('revbox'), () => ({
  fy: $('fy').value,
  files: activeFiles(),
  active: (tab === 'itc' || tab === 'annual') && files.length > 0,
  annual: tab === 'annual',
}));
review.onItems = () => {
  renderDash();
  reversalsCard.refresh();
};

// ---------- GST ledger flow tab
const flow = new FlowTab(
  () => ({
    files: activeFiles('flow'),
    fy: $('fy').value,
    gstin: clientGstin(),
    legal: String($('legal').value || '').trim(),
    active: tab === 'flow',
    register: () => registerRows($('fy').value, true, 'flow').purchases,
    salesRegister: () => registerRows($('fy').value, true, 'flow').sales,
    settings: () => settings.get('flow'),
  }),
  () => render(),
);

// ---------- Ledger dump stage (shared by Input Reco, GST ledger flow and Revenue reco)
const dumpStage = new DumpStage($('dumpHost'), {
  files: () => activeFiles(),
  fy: () => $('fy').value,
  gstin: () => clientGstin(),
  cls: () => undefined,
  tab: () => tab,
  accounts: () => flow.accountRows(),
  setAccount: (name, patch) => flow.setAccount(name, patch),
  confirmAccounts: names => flow.confirmAccounts(names),
  setUrd: (names, mode) => review.setUrdByName(names, mode, clientGstin()),
  urdOf: name => review.urdOfName(name, clientGstin()),
  changed: () => {
    flow.reload();
    revenue.reload();
    render();
    review.refresh();
  },
});

// ---------- revenue reconciliation tab
const revenue = new RevenueTab(() => ({
  // the Annual return tab shows the same comparison ("Compare sales"): its own files and matching rules, the revenue customer rules
  files: activeFiles(tab === 'annual' ? 'annual' : 'revenue'),
  fy: $('fy').value,
  gstin: clientGstin(),
  legal: String($('legal').value || '').trim(),
  active: tab === 'revenue' || tab === 'annual',
  salesRows: () => registerRows($('fy').value, true, tab === 'annual' ? 'annual' : 'revenue').sales,
  glCtl: g => (tab === 'annual' ? readSalesCtl(g) : readCtl(g)),
  match: () => settings.get(tab === 'annual' ? 'annual' : 'revenue').match,
  cust: () => settings.get('revenue').cust,
}));

// what a workbook carries besides the tab's own settings: register mappings and defaults, supplier names, the source files
setStateProvider(t => {
  const act = activeFiles(null); // ignored files are saved too, with the list of what the tab ignores
  // the settings in use, also when they are the standard ones (so a workpaper looks the same on another PC)
  const keys: Record<string, any> = { [`jjset:${t}`]: settings.get(t) };
  for (const f of act) if (f.bookLayout && f.kind === 'Books ledger') keys[bookLayoutKey(f.name)] = f.bookLayout;
  for (const f of act) {
    const st = regState.get(f);
    if (!st || f.kind !== 'Register') continue;
    keys[sigOf(st)] = st.map;
    const { claimFy: _c, ...d } = st.d;
    if (Object.keys(d).length) keys[dKeyOf(st)] = d;
  }
  if (qrmpManual()) keys[QRMP_KEY()] = true;
  const ft = store.get(FTYPE_KEY) || {};
  const rk = Object.fromEntries(act.filter(f => typeChoosable(f) && ft[f.name]).map(f => [f.name, ft[f.name]]));
  if (Object.keys(rk).length) keys[FTYPE_KEY] = rk;
  // supplier names of this client only: the names in its purchase register, or GSTINs in its 2B
  const al = aliasStore();
  let names: Set<string> | null = null;
  try {
    const pur = registerRows($('fy').value, true, t).purchases;
    if (pur) names = new Set(pur.map(r => nameKey(r[2])));
  } catch {
    /* register not mapped */
  }
  const sup = new Set(suppliersFrom2B(act.filter(f => f.kind === 'GSTR-2B').map(f => f.json)).keys());
  const mine = Object.fromEntries(Object.entries(al).filter(([k, g]) => (names ? names.has(k) : !!g && sup.has(g))));
  if (Object.keys(mine).length) keys[ALIAS_KEY] = mine;
  return {
    keys,
    legal: String($('legal').value || '').trim() || undefined,
    files: act.filter(f => f.raw && !WORKBOOK_KINDS.includes(f.kind)).map(f => ({ name: f.name, kind: f.kind, bytes: f.raw! })),
  };
});

$('qrmp').addEventListener('change', () => {
  if (($('qrmp') as HTMLInputElement).checked) store.set(QRMP_KEY(), true);
  else store.del(QRMP_KEY());
  render();
});
setTab(tab);
if (WIZ) {
  initTableSearch();
  // start on the "what do you want to do" screen; a #help link still opens the manual
  if (!location.hash.startsWith('#help')) wiz.showHome();
  // saving a file (workbook, JSON) means nothing is lost on closing; new files or changes make it unsaved again
  document.addEventListener('click', e => {
    if ((e.target as HTMLElement).closest?.('a[download]')) wiz.saved = true;
  });
  window.addEventListener('beforeunload', e => {
    if (!wiz.saved && files.length) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}
initHelp();
/** Client checklist: one page across the tabs (files, missing months, what is still open) */
function openChecklist() {
  closeHelp();
  const oth = new Set(otherGstin());
  const v = $('checkview');
  v.innerHTML = checklistHtml({
    gstin: clientGstin(),
    legal: $('legal').value.trim(),
    fy: $('fy').value,
    files: files
      .filter(f => !oth.has(f) && f.kind !== 'Unknown')
      .map(f => ({ kind: f.kind, name: f.name, periods: covered(f), fromWp: !!f.fromWp })),
    otherGstin: oth.size,
    pack: packEntries(files, clientGstin(), $('fy').value).map(e => ({ tab: e.tab, name: e.name, from: e.from })),
    status: { itc: review.summary(), flow: flow.summary(), revenue: revenue.summary(), annual: null },
  });
  document.body.classList.add('checking');
  window.scrollTo({ top: 0 });
  $('ckClose').onclick = closeChecklist;
  const pk = document.getElementById('ckPack');
  if (pk)
    pk.onclick = async () => {
      const es = packEntries(files, clientGstin(), $('fy').value);
      if (!es.length) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([(await packZip(es)) as any], { type: 'application/zip' }));
      a.download = packName(clientGstin(), $('fy').value);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
  v.querySelectorAll('[data-ck-tab]').forEach((b: any) =>
    b.addEventListener('click', () => {
      closeChecklist();
      setTab(b.dataset.ckTab);
    }),
  );
}
function closeChecklist() {
  document.body.classList.remove('checking');
}
$('checkBtn').addEventListener('click', () =>
  document.body.classList.contains('checking') ? closeChecklist() : openChecklist(),
);
$('helpBtn').addEventListener('click', closeChecklist);
// leaving the manual with its own button: show the tab again as it was
window.addEventListener('jj-help-closed', () =>
  document.querySelectorAll('button.tab').forEach((b: any) => b.classList.toggle('on', b.dataset.tab === tab)),
);

// the header shows the version this build really is (it used to be typed into index.html and went stale)
document.querySelectorAll('.pill.v').forEach(e => (e.textContent = `v${APP_VERSION}`));
