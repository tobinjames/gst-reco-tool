// GST ledger flow tab: portal ledgers, books GST accounts, balances, the three flow statements, reasons, cross-checks, workbook
import { rememberWorkbook } from '../../io/pack';
import type { InFile } from '../../engine/annual/build';
import { addStateSheets, packState } from '../../case/state';
import { withProgress } from '../../ui/progress';
import {
  AccHead,
  AccType,
  ACC_TYPE_LABEL,
  BLOCK_LABEL,
  BUCKETS,
  Block,
  BookFile,
  BookLine,
  HEADS,
  HEAD_LABEL,
  Head,
  INTERNAL,
  PORTAL_LABEL,
  PortalKind,
  UNMAPPED,
  Ym,
  bucketOf,
  BLOCKS,
} from '../../engine/ledgers/types';
import {
  MANUAL_FIELDS,
  accountsOf,
  guessAccount,
  isGstName,
  layoutOf,
  manualLayoutOf,
  parseBooks,
  type ManualField,
  type ManualLayout,
} from '../../engine/parse/flowbooks';
import { ymOfDate } from '../../engine/parse/portalledgers';
import {
  AccMapEntry,
  BEntry,
  HEAD_KEYS,
  HeadK,
  Inputs,
  Item,
  LineOverride,
  Result,
  allowedBuckets,
  blockOfType,
  bucketLabel,
  lineId,
  lineSig,
  monthsOf,
  run,
  ymLabel,
} from '../../engine/ledgers/engine';
import { AuditRow, flowWorkbook } from '../../reports/flowworkbook';
import { BLOCK_NAME, Comp, Journal, JournalEdits, Leg, Year, legSig, yearRecon } from '../../engine/ledgers/year';
import { BridgeLine, Itc3, itcThreeWay } from '../../engine/ledgers/itc3';
import { EntryLink, TieOut, buildLinks } from '../../engine/ledgers/links';
import { processGstr1 } from '../../engine/parse/gstr1';
import { process2b } from '../../engine/parse/gstr2b';
import {
  msHtml,
  wireMs,
  chipsHtml,
  wireFpop,
  filtersOpen,
  setFiltersOpen,
  filtToggleHtml,
  MsUi,
  num,
} from '../../ui/multiselect';
import { esc, fyShift, inrDash, keepScroll, nowTxt, r2, store, txt } from '../../lib/util';

const fmt = inrDash;
import { FLOW_GUIDE } from './guide';
import { readTable } from '../../engine/parse/register';
import { Settings, describe } from '../settings';
import { meter, ranked, stackedBars, statusLine, tile, short } from '../dash';
import { collectNotes } from '../wizard';

const $ = (id: string) => document.getElementById(id)! as any;
const HK_TXT: Record<HeadK, string> = { IGST: 'IGST', CGST: 'CGST', SGST: 'SGST', CESS: 'Cess', ALL: 'Not split' };
const ACC_TYPES = Object.keys(ACC_TYPE_LABEL) as AccType[];

interface AccState extends AccMapEntry {
  confirmed?: boolean;
}
interface State {
  ov: Record<string, LineOverride>;
  bal: Inputs['bal'];
  audit: AuditRow[];
  /** the user's changes to the suggested journals, and journals added by hand */
  jed: JournalEdits;
  from?: Ym;
  to?: Ym;
}
export interface Ctx {
  files: InFile[];
  fy: string;
  gstin: string;
  legal: string;
  active: boolean;
  /** purchase register rows (optional cross-check) */ register?: () => any[][] | undefined;
  /** sales register rows (optional: sales lines are linked to its invoices) */
  salesRegister?: () => any[][] | undefined;
  /** the tab's matching settings */
  settings?: () => Settings;
}

/** one row of a table file as the mapper shows it */
type CellRow = (string | number | boolean | Date | null | undefined)[];

export class FlowTab {
  private acc: Record<string, AccState> = {};
  private st: State = { ov: {}, bal: { books: {}, portal: {} }, audit: [], jed: { edits: {}, manual: [] } };
  private jDraft: { id: string; date: string; title: string; narration: string; legs: Leg[]; remark: string } | null = null;
  private key = '';
  private view: 'books' | 'portal' | 'diff' = 'diff';
  private showAll = false;
  private editing = '';
  private confirmAll = false;
  private mapOpen = '';
  private mapRows: CellRow[] = [];
  private mapHead = 0;
  private mapCol: Partial<Record<ManualField, number>> = {};
  private mapErr = '';
  private stale: { id: string; o: LineOverride }[] = [];
  private carryReport = '';
  private lineSel = new Set<string>();
  private lineF = {
    month: new Set<string>(),
    acc: new Set<string>(),
    cat: new Set<string>(),
    party: new Set<string>(),
    vch: new Set<string>(),
    q: '',
    /** narration contains all of these words / none of these words */
    nar: '',
    narNot: '',
    from: '',
    to: '',
    dir: '',
    min: '',
    max: '',
    status: 'all',
    limit: 200,
  };
  private msUi: MsUi = { open: new Set(), scroll: {} };
  private lineDefs: { k: 'month' | 'acc' | 'cat' | 'party' | 'vch'; label: string; opts: { v: string; t: string }[] }[] = [];
  private lineHist: { label: string; before: { id: string; old?: LineOverride }[] }[] = [];
  private open = new Set<string>();
  private res: Result | null = null;
  private year: Year | null = null;
  private itc: Itc3 | null = null;
  private links = new Map<string, EntryLink>();
  private tie: TieOut | null = null;
  private g1Key = '';
  private g1raw: any[][] = [];
  private inp: Inputs | null = null;
  private ledgerNames: Record<string, string> = {};
  constructor(
    private ctx: () => Ctx,
    private onFilesChanged: () => void,
  ) {
    $('flBuild').onclick = () => this.build();
  }

  /** read the browser settings again (a workpaper was restored, or the restore undone) */
  reload() {
    this.key = '';
  }
  private load(c: Ctx) {
    const k = `${c.gstin || '-'}:${c.fy}`;
    if (k === this.key) return;
    this.key = k;
    this.lineSel.clear();
    this.lineHist = [];
    this.carryReport = '';
    this.acc = store.get(`jjflow:acc:${c.gstin || '-'}`) || {};
    this.st = {
      ov: {},
      bal: { books: {}, portal: {} },
      audit: [],
      jed: { edits: {}, manual: [] },
      ...(store.get(`jjflow:${k}`) || {}),
    };
    this.jDraft = null;
  }
  private save() {
    const c = this.ctx();
    store.set(`jjflow:acc:${c.gstin || '-'}`, this.acc);
    store.set(`jjflow:${this.key}`, this.st);
  }
  private log(change: string, record: string, from: string, to: string, remark: string) {
    this.st.audit.push({ when: nowTxt(), change, record, from, to, remark });
  }

  /** files of the tab */
  private parts(c: Ctx) {
    const portal = c.files.filter(f => f.kind === 'Portal ledger' && f.portal).map(f => ({ file: f.name, ledger: f.portal! }));
    const books = c.files.filter(f => f.kind === 'Books ledger' && f.books).map(f => f.books!);
    return {
      portal,
      books,
      threeB: c.files.filter(f => f.kind === 'GSTR-3B' && f.threeB).map(f => f.threeB!),
      regs: c.files.filter(f => f.kind === 'Register'),
    };
  }

  /** summary for the shared Add files card */
  coverageHtml(): string {
    const c = this.ctx();
    const { portal, books, threeB } = this.parts(c);
    const has = (k: PortalKind) => portal.filter(p => p.ledger.kind === k);
    const row = (label: string, list: { file: string; ledger: any }[], opt = false) =>
      `<tr><th class="cvl">${label}</th><td class="cv ${list.length ? 'ok' : opt ? 'opt' : 'miss'} wide">${list.length ? '✓ ' + list.map(p => `${esc(p.ledger.from)} to ${esc(p.ledger.to)}`).join(' · ') : opt ? '– optional' : '✕ not loaded'}</td></tr>`;
    return `<table class="cov">${row('Electronic Credit Ledger', has('credit'))}${row('Electronic Cash Ledger', has('cash'))}${row('Electronic Liability Register', has('liability'))}
      <tr><th class="cvl">Books ledgers</th><td class="cv ${books.length ? 'ok' : 'miss'} wide">${books.length ? `✓ ${books.length} file(s), ${books.reduce((s, b) => s + b.lines.length, 0)} lines` : '✕ GST ledgers or a GL dump from your accounting software'}</td></tr>
      <tr><th class="cvl">GSTR-3B<span>optional, for 3B checks</span></th><td class="cv ${threeB.length ? 'ok' : 'opt'} wide">${threeB.length ? `✓ ${threeB.length} month(s)` : '– optional'}</td></tr></table>`;
  }

  /** one line for the status strip on the Results step */
  summary(): { level: 'ok' | 'warn' | 'bad'; text: string } | null {
    if (!this.res || !this.year) return null;
    const unx = this.year.closing
      .flatMap(x => x.lines)
      .filter(
        l => l.kind === 'unexplained' && Object.values(l.amt as Record<string, number>).some(v => Math.abs(v) >= 0.5),
      ).length;
    const bad = this.res.checks.filter(c => !c.ok).length;
    const tieN = this.tie?.differing ?? 0;
    if (!unx && !bad && tieN)
      return {
        level: 'warn',
        text: `Every difference is explained, but ${tieN} month / tax head line(s) differ from GSTR-1 or GSTR-2B. Open the Tie-out tab.`,
      };
    if (unx || bad)
      return {
        level: 'bad',
        text: `${unx ? `${unx} difference(s) not explained` : ''}${unx && bad ? ' · ' : ''}${bad ? `${bad} cross-check(s) failed` : ''}. Open the Reconciliation and Cross-checks tabs.`,
      };
    if (this.res.warns.length)
      return {
        level: 'warn',
        text: `Everything is explained, but there are ${this.res.warns.length} message(s) under Cross-checks.`,
      };
    return { level: 'ok', text: 'Every difference is explained and all cross-checks pass.' };
  }

  refresh() {
    const c = this.ctx();
    if (!c.active) return;
    // every section is drawn again: keep the page where the user was (a shorter page for a moment would send it to the top)
    const y = window.scrollY;
    try {
      this.refreshNow(c);
    } finally {
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    }
  }
  /** line changes that still point at their line: those whose line is gone or now holds a different voucher line are held back (see Books lines) */
  private liveOv(): Record<string, LineOverride> {
    const lines = new Map<string, BookLine>();
    for (const b of this.parts(this.ctx()).books) for (const l of b.lines) lines.set(lineId(l), l);
    this.stale = [];
    if (!lines.size) return this.st.ov; // no books loaded at the moment: nothing to compare with
    const live: Record<string, LineOverride> = {};
    for (const [id, o] of Object.entries(this.st.ov)) {
      const l = lines.get(id);
      if (l && !o.sig) o.sig = lineSig(l); // changes from earlier versions: remember the line now
      if (l && o.sig === lineSig(l)) live[id] = o;
      else this.stale.push({ id, o });
    }
    return live;
  }

  private refreshNow(c: Ctx) {
    this.load(c);
    const { portal, books, threeB, regs } = this.parts(c);
    // accounts: GST-looking ones get a suggested type and head until the user confirms
    const accs = accountsOf(books);
    for (const a of accs)
      if (!this.acc[a.name] && a.gst) {
        const g = guessAccount(a.name);
        this.acc[a.name] = {
          type: isGstName(a.name) || books.some(b => b.format === 'ledger' && b.ledger === a.name) ? g.type : 'ignore',
          head: g.head,
        };
      }
    const months = monthsOf(c.fy);
    const from = this.st.from && months.includes(this.st.from) ? this.st.from : months[0],
      to = this.st.to && months.includes(this.st.to) ? this.st.to : months[11];
    const accMap: Inputs['accMap'] = {};
    for (const a of accs) {
      const s = this.acc[a.name];
      if (s && s.type !== 'ignore') accMap[a.name] = { type: s.type, head: s.head };
    }
    this.inp = {
      fy: c.fy,
      from,
      to: to < from ? from : to,
      books,
      portal,
      accMap,
      overrides: this.liveOv(),
      bal: this.st.bal,
      threeB,
      opts: c.settings?.().flow,
    };
    try {
      this.res = portal.length || books.length ? run(this.inp) : null;
    } catch (e: any) {
      this.res = null;
      $('flFlow').innerHTML = `<p class="warn-error">${esc(e.message)}</p>`;
    }
    const b2 = c.files.filter(f => f.kind === 'GSTR-2B' && f.json).map(f => ({ name: f.name, json: f.json }));
    let raw2b: any[][] = [];
    try {
      raw2b = b2.length
        ? process2b(b2, c.fy, fyShift(c.fy, -1), fyShift(c.fy, 1), []).rows.map(x => [x.key || null, ...x.amt, ...x.info])
        : [];
    } catch {
      raw2b = [];
    }
    let reg: any[][] | undefined;
    try {
      reg = c.register?.();
    } catch {
      reg = undefined;
    }
    this.year = this.res ? yearRecon(this.res, this.inp, { has2b: raw2b.length > 0, journalEdits: this.st.jed }) : null;
    this.itc = this.res && raw2b.length ? itcThreeWay(this.res, this.inp, raw2b, reg, c.settings?.().match) : null;
    // links: every line to its 2B / GSTR-1 invoice (books) or month and head total (portal), registers as a second check
    const g1f = c.files.filter(f => f.kind === 'GSTR-1' && f.json);
    const gk = g1f.map(f => f.hash || f.name).join('|') + '|' + c.fy;
    if (gk !== this.g1Key) {
      this.g1Key = gk;
      try {
        this.g1raw = g1f.length
          ? processGstr1(
              g1f.map(f => ({ name: f.name, json: f.json })),
              c.fy,
              fyShift(c.fy, 1),
              [],
            ).rows.map(x => [x.key, ...x.amt, ...x.info])
          : [];
      } catch {
        this.g1raw = [];
      }
    }
    let salesReg: any[][] | undefined;
    try {
      salesReg = c.salesRegister?.();
    } catch {
      salesReg = undefined;
    }
    if (this.res) {
      const L = buildLinks(
        this.res,
        this.inp!,
        {
          itc: this.itc,
          g1: this.g1raw.length ? this.g1raw : null,
          salesReg: salesReg?.length ? salesReg : null,
          purReg: reg?.length ? reg : null,
        },
        this.inp!.opts?.tol ?? 1,
      );
      this.links = L.byId;
      this.tie = L.tie;
    } else {
      this.links = new Map();
      this.tie = null;
    }
    this.renderPortal(portal);
    this.renderBooks(books, accs, regs);
    this.renderBalances(books, portal);
    this.renderDash();
    this.renderFlow();
    this.renderLines();
    this.renderReasons();
    this.renderChecks();
    this.renderTie();
    $('flBuild').disabled = !this.res;
    this.save();
  }

  private guide(src: ('portal' | 'tally' | 'zoho' | 'other')[], title: string) {
    const items = FLOW_GUIDE.filter(g => src.includes(g.source));
    return `<details class="guide"><summary><span class="gq">?</span> ${title}</summary><div class="gpane on"><div class="gitems">${items.map(g => `<div class="gitem"><h4>${esc(g.title)} <span class="gfor">${g.source === 'portal' ? 'GST portal' : g.source === 'tally' ? 'Tally' : g.source === 'zoho' ? 'Zoho Books' : 'Other'}</span></h4><ol>${g.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${g.note ? `<p class="muted">${esc(g.note)}</p>` : ''}</div>`).join('')}</div></div></details>`;
  }

  // ---------- "At a glance" card
  /** the summary at the top of the tab: closings, how much of the difference is explained, where it is, what to do first */
  private renderDash() {
    const box = $('flDash');
    const r = this.res,
      y = this.year;
    if (!r || !y) {
      box.innerHTML = '<p class="muted">Add the portal ledgers and the books GST accounts to see the summary.</p>';
      return;
    }
    const tot = (st: Result['flowBooks'], b: Block) => HEAD_KEYS.reduce((s, h) => s + st.closing[b][h], 0);
    const mag = (i: Item) => HEAD_KEYS.reduce((s, h) => s + Math.abs(i.amt[h]), 0);
    const allT = r.items.reduce((s, i) => s + mag(i), 0),
      unex = r.items.filter(i => !i.explained),
      unT = unex.reduce((s, i) => s + mag(i), 0);
    const pct = allT > 0 ? ((allT - unT) / allT) * 100 : 100;
    const agree = BLOCKS.filter(b => b !== 'fee').filter(b => Math.abs(tot(r.flowBooks, b) - tot(r.flowPortal, b)) < 1).length;
    const nFix = y.setup.filter(x => x.level === 'fix').length,
      nChk = r.checks.filter(c => !c.ok).length;
    const unxClose = y.closing
      .flatMap(x => x.lines)
      .filter(
        l => l.kind === 'unexplained' && Object.values(l.amt as Record<string, number>).some(v => Math.abs(v) >= 0.5),
      ).length;
    const closing = (label: string, b: Block) => {
      const bb = tot(r.flowBooks, b),
        pp = tot(r.flowPortal, b),
        d = bb - pp;
      return tile(label, fmt(bb), `portal ${fmt(pp)} · difference ${fmt(d)}`, Math.abs(d) < 1 ? 'ok' : 'warn');
    };
    const tiles = `<div class="kpis">${closing('ITC closing (books)', 'itc')}${closing('Liability closing (books)', 'liab')}${closing('Cash ledger closing (books)', 'cash')}
      ${tile('Closing differences not explained', String(unxClose), unxClose ? 'see Reconciliation: books to portal' : 'every closing difference is explained', unxClose ? 'bad' : 'ok')}</div>`;
    const meters = `<div class="dash-grid">${meter('Entries with a reason', pct, `${r.items.length - unex.length} of ${r.items.length} differing entries have a reason · ${agree} of 3 closings agree with the portal`, pct >= 99 ? 'ok' : pct >= 80 ? 'warn' : 'bad')}</div>`;
    // differences by month, before they are explained, stacked by block
    const blockOfBucket = (id: string) => BUCKETS.find(x => x.id === id)?.block;
    const months = r.months;
    const vals = (b: Block) =>
      months.map(m =>
        r2(r.monthly.filter(x => x.month === m && blockOfBucket(x.bucket) === b).reduce((a, x) => a + Math.abs(x.b - x.p), 0)),
      );
    const chart = stackedBars(
      months.map(ymLabel),
      [
        { name: BLOCK_LABEL.itc, color: '#4552B0', vals: vals('itc') },
        { name: BLOCK_LABEL.liab, color: '#1F9E89', vals: vals('liab') },
        { name: BLOCK_LABEL.cash, color: '#E08A1E', vals: vals('cash') },
        { name: BLOCK_LABEL.fee, color: '#8A92A6', vals: vals('fee') },
      ],
      {
        aria: 'Differences between books and portal by month',
        note: 'books vs portal by month, before explanations',
        fmtVal: short,
      },
    );
    const top = [...unex]
      .sort((a, b) => mag(b) - mag(a))
      .slice(0, 8)
      .map(i => ({ label: i.text, sub: `${i.category} · ${BLOCK_LABEL[i.block]}`, val: mag(i) }));
    const rank = ranked('Largest entries without a reason', top, 'Every differing entry has a reason.');
    const todo = [
      statusLine(
        nFix ? 'bad' : 'ok',
        nFix ? `<b>${nFix}</b> set-up issue(s) to fix first (see Set-up checks in the workbook)` : 'No set-up issues to fix',
      ),
      statusLine(nChk ? 'bad' : 'ok', nChk ? `<b>${nChk}</b> cross-check(s) do not agree` : 'All cross-checks agree'),
      statusLine(
        y.journals.length ? 'warn' : 'ok',
        y.journals.length
          ? `<b>${y.journals.length}</b> suggested journal(s) to bring the books in line with the portal`
          : 'No journals suggested',
      ),
    ].join('');
    box.innerHTML = `${meters}${tiles}<div class="dash-grid">${chart}<div>${rank}<ul class="dash-list" style="margin-top:14px">${todo}</ul></div></div>`;
  }

  // ---------- 1. portal ledgers
  private renderPortal(portal: Inputs['portal']) {
    const c = this.ctx();
    const rows = portal
      .map(({ file, ledger: p }) => {
        const startsLate = p.kind !== 'liability' && p.from && ymOfDate(p.from) > this.inp!.from;
        return `<tr><td><b>${PORTAL_LABEL[p.kind]}</b><div class="muted">${esc(file)}</div></td><td>${esc(p.gstin)}${c.gstin && p.gstin && p.gstin !== c.gstin ? ' <span class="warn-error">other GSTIN</span>' : ''}</td><td>${esc(p.from)} to ${esc(p.to)}${startsLate ? `<div class="warn-warn">starts after ${ymLabel(this.inp!.from)}: enter the opening under Balances</div>` : ''}</td>
        <td class="r">${p.lines.length}</td><td class="r">${p.opening ? HEADS.map(h => `${h} ${fmt(p.opening![h])}`).join('<br/>') : '<span class="muted">none in file</span>'}</td><td class="r">${p.closing ? HEADS.map(h => `${h} ${fmt(p.closing![h])}`).join('<br/>') : ''}</td>
        <td>${p.problems.length ? `<span class="warn-warn">${p.problems.map(esc).join('; ')}</span>` : '<span class="ok-text">balances tie</span>'}</td></tr>`;
      })
      .join('');
    const missing = (['credit', 'cash', 'liability'] as PortalKind[]).filter(k => !portal.some(p => p.ledger.kind === k));
    $('flPortal').innerHTML =
      (portal.length
        ? `<div class="tablewrap"><table class="fl"><tr><th>Ledger</th><th>GSTIN</th><th>Period in file</th><th class="r">Lines</th><th class="r">Opening</th><th class="r">Closing</th><th>Check</th></tr>${rows}</table></div>`
        : '') +
      (missing.length
        ? `<p class="${portal.length ? 'warn-warn' : 'muted'}" style="margin:10px 0 0">${portal.length ? 'Not loaded: ' : 'Add '}${missing.map(k => PORTAL_LABEL[k]).join(', ')}.</p>`
        : '') +
      `<p class="muted" style="margin:8px 0 0">Portal entries are taken by return period: the March return filed in April counts in March. Download the credit and cash ledgers up to a date after the last return of the period was filed.</p>` +
      this.guide(['portal'], 'How to download the portal ledgers');
  }

  // ---------- 2. books accounts
  /** the mapper's starting point: the person's own mapping, else the automatic reading of the same headers, else nothing */
  private seedMap(f: InFile, rows: unknown[][]) {
    this.mapRows = rows as CellRow[];
    this.mapErr = '';
    const lay =
      f.bookLayout ??
      (() => {
        const a = layoutOf(rows);
        if (!a) return undefined;
        const col: Partial<Record<ManualField, number>> = {};
        for (const k of MANUAL_FIELDS) if (a.col[k] !== undefined && a.col[k] >= 0) col[k] = a.col[k];
        return { header: a.header, col };
      })();
    this.mapHead = lay?.header ?? 0;
    this.mapCol = { ...(lay?.col ?? {}) };
    this.mapOpen = f.name;
  }

  /** the column mapper for one books file: heading row, then the column of each field, from the file's own header row */
  private mapperHtml(): string {
    if (!this.mapOpen) return '';
    const f = this.ctx().files.find(x => x.name === this.mapOpen);
    if (!f || !this.mapRows.length) return '';
    const letter = (j: number) => (j < 26 ? String.fromCharCode(65 + j) : `A${String.fromCharCode(65 + j - 26)}`);
    const heads = this.mapRows[this.mapHead] || [];
    const colOpts = (sel: number | undefined) =>
      `<option value="">— none —</option>` +
      heads
        .map((h, j) => ({ j, h: txt(h) }))
        .filter(x => x.h)
        .map(x => `<option value="${x.j}" ${sel === x.j ? 'selected' : ''}>${letter(x.j)}: ${esc(x.h)}</option>`)
        .join('');
    const label: Partial<Record<ManualField, string>> = {
      date: 'Date',
      account: 'Ledger / account name',
      debit: 'Debit',
      credit: 'Credit',
      amount: 'Amount (one column; negative = debit)',
      vchType: 'Voucher type',
      vchNo: 'Voucher no',
      party: 'Party / supplier',
      narration: 'Narration',
      ref: 'Supplier invoice no (reference)',
    };
    const rowOpts = this.mapRows
      .slice(0, 40)
      .map(
        (r, i) =>
          `<option value="${i}" ${i === this.mapHead ? 'selected' : ''}>Row ${i + 1}: ${esc(r.map(txt).filter(Boolean).slice(0, 5).join(' · ') || '(blank)')}</option>`,
      )
      .join('');
    const ok = !!manualLayoutOf({ header: this.mapHead, col: this.mapCol });
    const fields = MANUAL_FIELDS.filter(k => label[k])
      .map(
        k =>
          `<tr><td>${esc(label[k] ?? k)}${k === 'date' || k === 'account' ? ' <span class="muted">(needed)</span>' : ''}</td><td><select data-mapcol="${k}" style="min-width:260px">${colOpts(this.mapCol[k])}</select></td></tr>`,
      )
      .join('');
    return `<div class="gaps" id="flMap" style="border:1px solid var(--line-2);border-radius:8px;padding:12px;margin:0 0 12px">
      <b>Map the columns of ${esc(f.name)}</b> <span class="muted">Pick the heading row, then the column that holds each field. Needed: date, ledger name, and either debit and credit or one amount column.</span>
      <div style="margin:8px 0"><label>Heading row <select data-maphead>${rowOpts}</select></label></div>
      <table class="fl"><tr><th>Field</th><th>Column in this file</th></tr>${fields}</table>
      <div style="margin-top:10px"><button class="small" data-mapapply ${ok ? '' : 'disabled'}>Read the file with these columns</button> <button class="small ghost" data-mapreset>Back to automatic</button> <button class="link" data-mapcancel>cancel</button>
      ${ok ? '' : '<span class="warn-warn"> Pick date, ledger name, and debit and credit (or amount).</span>'}${this.mapErr ? `<div class="warn-error">${esc(this.mapErr)}</div>` : ''}</div></div>`;
  }

  private bindMapper(box: HTMLElement) {
    box.querySelectorAll<HTMLElement>('button[data-mapnew]').forEach(
      (el: HTMLElement) =>
        (el.onclick = async () => {
          const f = this.ctx().files.find(x => x.name === el.dataset.mapnew);
          if (!f?.bytes) return;
          this.seedMap(f, (await readTable(f.name, f.bytes))[0]?.rows ?? []);
          this.refresh();
        }),
    );
    box.querySelectorAll<HTMLElement>('button[data-map]').forEach(
      (el: HTMLElement) =>
        (el.onclick = async () => {
          const f = this.ctx().files.find(x => x.name === el.dataset.map);
          if (!f?.bytes) return;
          const sheets = await readTable(f.name, f.bytes);
          this.seedMap(f, sheets[0]?.rows ?? []);
          this.refresh();
        }),
    );
    const mapEl = box.querySelector('#flMap');
    if (!mapEl) return;
    (mapEl.querySelector('select[data-maphead]') as HTMLSelectElement).onchange = e => {
      this.mapHead = Number((e.target as HTMLSelectElement).value);
      this.mapCol = {};
      this.refresh();
    };
    mapEl.querySelectorAll<HTMLSelectElement>('select[data-mapcol]').forEach(
      (el: HTMLSelectElement) =>
        (el.onchange = () => {
          const v = el.value;
          if (v === '') delete this.mapCol[el.dataset.mapcol as ManualField];
          else this.mapCol[el.dataset.mapcol as ManualField] = Number(v);
          this.refresh();
        }),
    );
    (mapEl.querySelector('button[data-mapcancel]') as HTMLButtonElement).onclick = () => {
      this.mapOpen = '';
      this.refresh();
    };
    (mapEl.querySelector('button[data-mapreset]') as HTMLButtonElement).onclick = () => {
      const f = this.ctx().files.find(x => x.name === this.mapOpen);
      if (f) {
        delete f.bookLayout;
        try {
          f.books = parseBooks(f.name, this.mapRows);
        } catch (e) {
          this.mapErr = e instanceof Error ? e.message : String(e);
        }
      }
      if (!this.mapErr) this.mapOpen = '';
      this.onFilesChanged();
    };
    (mapEl.querySelector('button[data-mapapply]') as HTMLButtonElement).onclick = () => {
      const f = this.ctx().files.find(x => x.name === this.mapOpen);
      const layout: ManualLayout = { header: this.mapHead, col: { ...this.mapCol } };
      if (!f || !manualLayoutOf(layout)) return;
      try {
        f.books = parseBooks(f.name, this.mapRows, f.books?.format === 'ledger' ? f.books.ledger : undefined, layout);
        f.bookLayout = layout;
        f.note = `Columns mapped by you · ${f.books.lines.length} lines`;
        this.mapOpen = '';
        this.mapErr = '';
        this.onFilesChanged();
      } catch (e) {
        this.mapErr = e instanceof Error ? e.message : String(e);
        this.refresh();
      }
    };
  }

  private renderBooks(books: BookFile[], accs: ReturnType<typeof accountsOf>, regs: InFile[]) {
    const shown = accs.filter(a => this.showAll || a.gst || (this.acc[a.name] && this.acc[a.name].type !== 'ignore'));
    const hidden = accs.length - shown.length;
    const opts = (cur: string, list: [string, string][]) =>
      list.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const unconf = shown.filter(a => !this.acc[a.name]?.confirmed && this.acc[a.name]?.type !== 'ignore');
    const rows = shown
      .map(a => {
        const s = this.acc[a.name] || { type: 'ignore', head: '' };
        const needHead = (s.type === 'input' || s.type === 'output' || s.type === 'rcm_payable') && !s.head;
        return `<tr class="${s.confirmed ? 'confirmed' : ''}"><td><b>${esc(a.name)}</b><div class="muted">${[...a.files].map(esc).join(', ')}</div></td><td class="r">${a.lines}</td><td class="r">${fmt(a.dr)}</td><td class="r">${fmt(a.cr)}</td>
        <td><select data-acct="${esc(a.name)}">${opts(
          s.type,
          ACC_TYPES.map(t => [t, ACC_TYPE_LABEL[t]]),
        )}</select></td>
        <td><select data-acch="${esc(a.name)}" ${s.type === 'ignore' ? 'disabled' : ''}>${opts(s.head || '', [['', '— pick —'], ...HEADS.map(h => [h, `${h} (${HEAD_LABEL[h]})`] as [string, string]), ['ALL', 'Not split by head']])}</select>${needHead ? '<div class="warn-error" style="font-size:12px">pick the tax head</div>' : ''}</td>
        <td class="act">${s.type === 'ignore' ? '<span class="tag no-tag">Not GST</span>' : s.confirmed ? '<span class="tag ok-tag">Confirmed</span>' : `<button class="small" data-accok="${esc(a.name)}">Confirm</button>`}</td></tr>`;
      })
      .join('');
    const files = books
      .map(
        b =>
          `<li><b>${esc(b.name)}</b>: ${b.format === 'tally-dump' ? 'Tally voucher dump' : b.format === 'zoho-gl' ? 'Zoho detailed general ledger' : `single ledger <input data-lname="${esc(b.name)}" value="${esc(b.ledger)}" style="min-width:0;width:220px;padding:4px 8px;font-size:13px"/>${b.opening !== undefined ? ` · opening ${fmt(b.opening)}` : ''}${b.closing !== undefined ? ` · closing ${fmt(b.closing)}` : ''}`}, ${b.lines.length} lines${b.skipped.map(x => ` · <span class="warn-info">${x.count} line(s) left out: ${esc(x.reason)}</span>`).join('')}${b.problems.map(p => ` · <span class="warn-warn">${esc(p)}</span>`).join('')} · <button class="link" data-map="${esc(b.name)}">${this.ctx().files.find(x => x.name === b.name)?.bookLayout ? 'change columns' : 'map columns'}</button></li>`,
      )
      .join('');
    $('flBooks').innerHTML =
      (books.length
        ? `<ul class="warns" style="margin:0 0 12px">${files}</ul>`
        : '<p class="muted">No books ledgers yet. Add GST ledgers or a GL dump under Add files.</p>') +
      this.mapperHtml() +
      (regs.length
        ? `<p class="muted">Read as registers (column mapping in the other tabs): ${regs.map(f => `${esc(f.name)} <button class="link" data-asbooks="${esc(f.name)}">read as a books ledger</button> <button class="link" data-mapnew="${esc(f.name)}">map its columns</button>`).join(' · ')}</p>`
        : '') +
      (shown.length
        ? `<div class="row" style="justify-content:space-between;margin:8px 0"><span class="muted">${unconf.length ? `${unconf.length} account(s) to confirm. ` : 'All accounts confirmed. '}Rate-wise ledgers (e.g. Output CGST 6%, 9%) are added up under their tax head.</span>
        <span>${unconf.length ? (this.confirmAll ? `<span class="warn-warn">Confirm all ${unconf.length} account(s) as shown?</span> <button class="small" id="flAccAllYes">Yes, confirm all</button> <button class="small ghost" id="flAccAllNo">Cancel</button>` : `<button class="small ghost" id="flAccAll">Confirm all ${unconf.length}…</button>`) : ''} <button class="link" id="flAccShow">${this.showAll ? 'show GST accounts only' : `show all accounts${hidden ? ` (${hidden} more)` : ''}`}</button></span></div>
        <div class="tablewrap"><table class="fl sup"><tr><th>Account</th><th class="r">Lines</th><th class="r">Debit</th><th class="r">Credit</th><th>What it is</th><th>Tax head</th><th></th></tr>${rows}</table></div>`
        : '') +
      this.guide(['tally', 'zoho', 'other'], 'How to export the GST ledgers from Tally, Zoho and others');
    const box = $('flBooks') as HTMLElement;
    this.bindMapper(box);
    const setAcc = (name: string, patch: Partial<AccState>) => {
      this.confirmAll = false;
      const old = this.acc[name] || { type: 'ignore', head: '' },
        nw = { ...old, ...patch };
      if ((patch.type !== undefined && patch.type !== old.type) || (patch.head !== undefined && patch.head !== old.head))
        this.log(
          'Account type / head',
          name,
          `${ACC_TYPE_LABEL[old.type]} · ${old.head || '-'}`,
          `${ACC_TYPE_LABEL[nw.type]} · ${nw.head || '-'}`,
          'Set in the Loader (Books: GST accounts)',
        );
      this.acc[name] = nw;
      this.refresh();
    };
    box.querySelectorAll('select[data-acct]').forEach(
      (el: any) =>
        (el.onchange = () => {
          const t = el.value as AccType;
          const g = guessAccount(el.dataset.acct);
          setAcc(el.dataset.acct, {
            type: t,
            head: (this.acc[el.dataset.acct]?.head ||
              g.head ||
              (blockOfType(t) === 'cash' || blockOfType(t) === 'fee' ? 'ALL' : '')) as any,
            confirmed: true,
          });
        }),
    );
    box
      .querySelectorAll('select[data-acch]')
      .forEach((el: any) => (el.onchange = () => setAcc(el.dataset.acch, { head: el.value as AccHead, confirmed: true })));
    box
      .querySelectorAll('button[data-accok]')
      .forEach((el: any) => (el.onclick = () => setAcc(el.dataset.accok, { confirmed: true })));
    const ask = box.querySelector('#flAccAll') as any;
    if (ask)
      ask.onclick = () => {
        this.confirmAll = true;
        this.renderBooks(books, accs, regs);
      };
    const no = box.querySelector('#flAccAllNo') as any;
    if (no)
      no.onclick = () => {
        this.confirmAll = false;
        this.renderBooks(books, accs, regs);
      };
    const all = box.querySelector('#flAccAllYes') as any;
    if (all)
      all.onclick = () => {
        this.confirmAll = false;
        for (const a of unconf) this.acc[a.name] = { ...this.acc[a.name], confirmed: true };
        this.log('Account types confirmed', `${unconf.length} account(s)`, 'suggested', 'confirmed', 'Confirm all');
        this.refresh();
      };
    const sh = box.querySelector('#flAccShow') as any;
    if (sh)
      sh.onclick = () => {
        this.showAll = !this.showAll;
        this.refresh();
      };
    box.querySelectorAll('input[data-lname]').forEach(
      (el: any) =>
        (el.onchange = async () => {
          const f = this.ctx().files.find(x => x.name === el.dataset.lname);
          if (!f?.bytes) return;
          const sheets = await readTable(f.name, f.bytes);
          f.books = parseBooks(f.name, sheets[0].rows, el.value.trim());
          this.refresh();
        }),
    );
    box.querySelectorAll('button[data-asbooks]').forEach(
      (el: any) =>
        (el.onclick = async () => {
          const f = this.ctx().files.find(x => x.name === el.dataset.asbooks);
          if (!f?.bytes) return;
          try {
            const sheets = await readTable(f.name, f.bytes);
            f.books = parseBooks(f.name, sheets[0].rows);
            f.kind = 'Books ledger';
            f.note = `Ledger: ${f.books.ledger || f.books.format} · ${f.books.lines.length} lines`;
            this.onFilesChanged();
          } catch (e: any) {
            // the automatic reading does not know these headers: open the mapper on this file instead
            this.seedMap(f, (await readTable(f.name, f.bytes))[0]?.rows ?? []);
            this.mapErr = e.message;
            this.refresh();
          }
        }),
    );
  }

  // ---------- 3. balances
  private renderBalances(books: BookFile[], portal: Inputs['portal']) {
    const inp = this.inp!,
      accs = Object.entries(inp.accMap).filter(([, m]) => {
        const b = blockOfType(m.type);
        return b && b !== 'fee';
      });
    const fileOpen = new Map<string, number>(),
      fileClose = new Map<string, number>();
    for (const b of books)
      if (b.format === 'ledger' && b.ledger) {
        if (b.opening !== undefined) fileOpen.set(b.ledger, b.opening);
        if (b.closing !== undefined) fileClose.set(b.ledger, b.closing);
      }
    const inP = (d: string) => {
      const m = ymOfDate(d);
      return m >= inp.from && m <= inp.to;
    };
    const before = (d: string) => ymOfDate(d) < inp.from;
    let noOpen = 0;
    const rows = accs
      .map(([name, m]) => {
        const lines = books.flatMap(b => b.lines.filter(l => l.account === name));
        const dr = lines.filter(l => inP(l.date)).reduce((s, l) => s + l.dr, 0),
          cr = lines.filter(l => inP(l.date)).reduce((s, l) => s + l.cr, 0);
        const pre = lines.filter(l => before(l.date)).reduce((s, l) => s + l.dr - l.cr, 0);
        const ent = this.st.bal.books[name] || {};
        const op = ent.opening ?? fileOpen.get(name);
        if (op === undefined) noOpen++;
        const close = (op ?? 0) + pre + dr - cr;
        const tb = ent.closing ?? (inp.to === monthsOf(inp.fy)[11] ? fileClose.get(name) : undefined);
        const diff = tb !== undefined ? Math.round((close - tb) * 100) / 100 : undefined;
        return `<tr><td><b>${esc(name)}</b><div class="muted">${ACC_TYPE_LABEL[m.type]} · ${m.head || '-'}</div></td>
        <td class="r"><input class="amt" data-bo="${esc(name)}" value="${ent.opening ?? ''}" placeholder="${op !== undefined && ent.opening === undefined ? fmt(op) + ' (file)' : '0.00'}"/></td>
        <td class="r">${pre ? fmt(pre) : '–'}</td><td class="r">${fmt(dr)}</td><td class="r">${fmt(cr)}</td><td class="r"><b>${fmt(close)}</b></td>
        <td class="r"><input class="amt" data-bc="${esc(name)}" value="${ent.closing ?? ''}" placeholder="${tb !== undefined && ent.closing === undefined ? fmt(tb) + ' (file)' : 'from trial balance'}"/></td>
        <td class="r ${diff ? 'neg' : ''}">${diff === undefined ? '' : diff ? fmt(diff) : '<span class="ok-text">✓</span>'}</td></tr>`;
      })
      .join('');
    const kinds = [...new Set(portal.map(p => p.ledger.kind))];
    const prow = kinds
      .map(k => {
        const L = portal
          .filter(p => p.ledger.kind === k)
          .map(p => p.ledger)
          .sort((a, b) => ymOfDate(a.from).localeCompare(ymOfDate(b.from)))[0];
        const fromFile = L.from && ymOfDate(L.from) <= inp.from && L.opening;
        return `<tr><td><b>${PORTAL_LABEL[k]}</b><div class="muted">${fromFile ? `Opening Balance row (${esc(L.from)})` : k === 'liability' ? 'no opening in the register: nil unless entered' : `file starts ${esc(L.from)}: enter the balance on the first day`}</div></td>
        ${HEADS.map(h => {
          const ent = this.st.bal.portal[k]?.[h]?.opening;
          return `<td class="r"><input class="amt" data-po="${k}:${h}" value="${ent ?? ''}" placeholder="${fromFile ? fmt(L.opening![h]) + ' (file)' : '0.00'}"/></td>`;
        }).join('')}</tr>`;
      })
      .join('');
    $('flBal').innerHTML =
      (rows
        ? `<p class="grp">Books (debit +, credit −, as in the ledger)</p><div class="tablewrap"><table class="fl"><tr><th>Account</th><th class="r">Opening on ${ymLabel(inp.from)} start</th><th class="r">Entries before the period</th><th class="r">Debits</th><th class="r">Credits</th><th class="r">Closing (worked out)</th><th class="r">Closing per trial balance</th><th class="r">Check</th></tr>${rows}</table></div>`
        : '<p class="muted">Confirm the books GST accounts first.</p>') +
      (prow
        ? `<p class="grp">Portal (balance on the first day of the period)</p><div class="tablewrap"><table class="fl"><tr><th>Ledger</th>${HEADS.map(h => `<th class="r">${h}</th>`).join('')}</tr>${prow}</table></div>`
        : '') +
      (noOpen
        ? `<p class="warn-warn" style="margin:8px 0 0">${noOpen} books account(s) have no opening balance in the file and none entered, so they start at nil. If the period does not start with a nil balance, enter the opening from the trial balance.</p>`
        : '') +
      '<p class="muted" style="margin:8px 0 0">Leave a field empty to use the figure from the file. Every balance you type goes to the Audit sheet.</p>';
    const box = $('flBal');
    const num = (v: string) => {
      const s = v.replace(/[,\s₹]/g, '');
      if (s === '') return undefined;
      const x = /^\(.*\)$/.test(s) ? -parseFloat(s.slice(1, -1)) : /cr$/i.test(s) ? -parseFloat(s) : parseFloat(s);
      return isFinite(x) ? x : undefined;
    };
    box.querySelectorAll('input[data-bo],input[data-bc]').forEach(
      (el: any) =>
        (el.onchange = () => {
          const name = el.dataset.bo || el.dataset.bc,
            kind = el.dataset.bo ? 'opening' : 'closing';
          const cur = (this.st.bal.books[name] ||= {}),
            old = (cur as any)[kind],
            v = num(el.value);
          if (v === undefined) delete (cur as any)[kind];
          else (cur as any)[kind] = v;
          this.log(
            `Books ${kind} balance`,
            name,
            old === undefined ? '(file / none)' : String(old),
            v === undefined ? '(file / none)' : String(v),
            'Entered in Balances',
          );
          this.refresh();
        }),
    );
    box.querySelectorAll('input[data-po]').forEach(
      (el: any) =>
        (el.onchange = () => {
          const [k, h] = el.dataset.po.split(':') as [PortalKind, Head];
          const kk = (this.st.bal.portal[k] ||= {}),
            cur = (kk[h] ||= {}),
            old = cur.opening,
            v = num(el.value);
          if (v === undefined) delete cur.opening;
          else cur.opening = v;
          this.log(
            'Portal opening balance',
            `${PORTAL_LABEL[k]} ${h}`,
            old === undefined ? '(file / none)' : String(old),
            v === undefined ? '(file / none)' : String(v),
            'Entered in Balances',
          );
          this.refresh();
        }),
    );
  }

  // ---------- 4. flow statements
  private renderFlow() {
    const r = this.res,
      inp = this.inp!;
    if (!r) {
      $('flFlow').innerHTML = '<p class="muted">Add the portal ledgers and the books GST ledgers to see the flow.</p>';
      return;
    }
    const months = monthsOf(inp.fy);
    const sel = (id: string, cur: Ym) =>
      `<select id="${id}">${months.map(m => `<option value="${m}" ${m === cur ? 'selected' : ''}>${ymLabel(m)}</option>`).join('')}</select>`;
    const useAll =
      HEAD_KEYS.includes('ALL') &&
      [r.flowBooks, r.flowPortal].some(
        st => Object.values(st.rows).some(v => Math.abs(v.ALL) > 0.004) || BLOCKS.some(b => Math.abs(st.opening[b].ALL) > 0.004),
      );
    const heads: HeadK[] = useAll ? HEAD_KEYS : [...HEADS];
    const unByRow = (b: Block, k: string) =>
      r.items
        .filter(i => !i.explained && i.block === b && i.bucket === k)
        .reduce((s, i) => s + HEAD_KEYS.reduce((t, h) => t + i.amt[h], 0), 0);
    const val = (which: 'books' | 'portal' | 'diff', get: (st: Result['flowBooks']) => Record<HeadK, number> | undefined) => {
      const b = get(r.flowBooks),
        p = get(r.flowPortal);
      return (h: HeadK) => (which === 'books' ? b?.[h] || 0 : which === 'portal' ? p?.[h] || 0 : (b?.[h] || 0) - (p?.[h] || 0));
    };
    const tbl = (b: Block) => {
      const keys = [...BUCKETS.filter(x => x.block === b).map(x => x.id), `${b}:${INTERNAL}`, `${b}:${UNMAPPED}`].filter(
        k => r.flowBooks.rows[k] || r.flowPortal.rows[k] || (bucketOf(k) && b !== 'fee'),
      );
      const line = (label: string, f: (h: HeadK) => number, cls = '', un?: number) => {
        const tot = heads.reduce((s, h) => s + f(h), 0);
        return `<tr class="${cls}"><td>${label}</td>${heads.map(h => `<td class="r">${fmt(f(h))}</td>`).join('')}<td class="r"><b>${fmt(tot)}</b></td>${this.view === 'diff' ? `<td class="r ${un && Math.abs(un) > 0.004 ? 'neg' : ''}">${un === undefined ? '' : fmt(un)}</td>` : ''}</tr>`;
      };
      let h = `<tr class="sec"><td colspan="${heads.length + 2 + (this.view === 'diff' ? 1 : 0)}">${BLOCK_LABEL[b]}</td></tr>`;
      if (b !== 'fee')
        h += line(
          'Opening balance',
          val(this.view, st => st.opening[b]),
          '',
          this.view === 'diff' ? unByRow(b, 'opening') : undefined,
        );
      for (const k of keys) {
        const s = bucketOf(k)?.sign ?? 1;
        h += line(
          `${b === 'fee' ? '' : s === 1 ? 'Add: ' : 'Less: '}${bucketLabel(k)}`,
          val(this.view, st => st.rows[k]),
          k.endsWith(UNMAPPED) ? 'warn-error' : '',
          this.view === 'diff' ? unByRow(b, k) : undefined,
        );
      }
      h += line(
        b === 'fee' ? 'Total' : 'Closing balance',
        val(this.view, st => st.closing[b]),
        'tot',
        this.view === 'diff'
          ? r.items
              .filter(i => !i.explained && i.block === b)
              .reduce(
                (s, i) =>
                  s +
                  HEAD_KEYS.reduce((t, hh) => t + i.amt[hh] * (i.bucket === 'opening' ? 1 : (bucketOf(i.bucket)?.sign ?? 1)), 0),
                0,
              )
          : undefined,
      );
      return h;
    };
    const tot = (st: Result['flowBooks'], b: Block) => HEAD_KEYS.reduce((s, h) => s + st.closing[b][h], 0);
    const unex = r.items.filter(i => !i.explained);
    const unTot = unex.reduce((s, i) => s + HEAD_KEYS.reduce((t, h) => t + Math.abs(i.amt[h]), 0), 0);
    const kpi = (label: string, b: Block) => {
      const bb = tot(r.flowBooks, b),
        pp = tot(r.flowPortal, b);
      return `<div class="kpi ${Math.abs(bb - pp) < 1 ? 'ok' : 'warn'}"><span>${label}: books / portal</span><b>${fmt(bb)}</b><em>portal ${fmt(pp)} · difference ${fmt(bb - pp)}</em></div>`;
    };
    $('flFlow').innerHTML =
      `<div class="rv-bar"><div class="row" style="gap:10px"><label>From${sel('flFrom', inp.from)}</label><label>To${sel('flTo', inp.to)}</label></div>
        <div class="seg">${(['books', 'portal', 'diff'] as const).map(v => `<button data-view="${v}" class="${this.view === v ? 'on' : ''}">${v === 'books' ? 'As per books' : v === 'portal' ? 'As per portal' : 'Difference'}</button>`).join('')}</div></div>
      <div class="kpis">${kpi('ITC closing', 'itc')}${kpi('Liability closing', 'liab')}${kpi('Cash ledger closing', 'cash')}<div class="kpi ${unex.length ? 'bad' : 'ok'}"><span>Unexplained</span><b>${unex.length}</b><em>${unex.length ? `item(s), ${fmt(unTot)} in total` : 'every difference is explained'}</em></div></div>
      <div class="tablewrap"><table class="fl"><tr><th>${this.view === 'books' ? 'Flow as per books' : this.view === 'portal' ? 'Flow as per GST portal' : 'Difference: books − portal'}</th>${heads.map(h => `<th class="r">${HK_TXT[h]}</th>`).join('')}<th class="r">Total</th>${this.view === 'diff' ? '<th class="r">Of which unexplained</th>' : ''}</tr>${BLOCKS.map(tbl).join('')}</table></div>
      ${useAll ? '<p class="muted" style="margin:8px 0 0">Books accounts that are not split by tax head (for example a single GST cash ledger account) are in "Not split", while the portal shows each head: compare the Total column for those rows.</p>' : ''}
      <p class="muted" style="margin:8px 0 0">${this.view === 'books' ? 'From the books ledgers only, by voucher date.' : this.view === 'portal' ? 'From the credit ledger, cash ledger and liability register only, by return period.' : 'The closing difference is the sum of the row differences. The Reconciliation below explains it item by item.'}
        ${r.warns.length ? ` <span class="warn-warn">${r.warns.length} message(s) under Cross-checks.</span>` : ''}</p>`;
    const box = $('flFlow');
    box.querySelectorAll('button[data-view]').forEach(
      (el: any) =>
        (el.onclick = () => {
          this.view = el.dataset.view;
          this.renderFlow();
        }),
    );
    ($('flFrom') as any).onchange = (e: any) => {
      this.st.from = e.target.value;
      this.refresh();
    };
    ($('flTo') as any).onchange = (e: any) => {
      this.st.to = e.target.value;
      this.refresh();
    };
  }

  // ---------- 7. books lines: auto flow row, set it by hand for one or many lines
  private renderLines() {
    const box = $('flLines');
    const r = this.res;
    if (!r || !r.books.some(e => e.block)) {
      box.innerHTML = '<p class="muted">Add the books GST ledgers to check their lines.</p>';
      return;
    }
    const rows = r.books.filter(e => e.where === 'in' && e.block);
    const months = [...new Set(rows.map(e => ymOfDate(e.line.date)))].sort();
    const accs = [...new Set(rows.map(e => e.line.account))].sort();
    const cats = [...new Set(rows.map(e => e.bucket))];
    const F = this.lineF;
    const parties = [...new Set(rows.map(e => e.line.party || '(no party)'))].sort();
    const vchs = [...new Set(rows.map(e => e.line.vchType).filter(Boolean))].sort();
    const M = (k: 'month' | 'acc' | 'cat' | 'party' | 'vch', label: string, opts: { v: string; t: string }[]) =>
      msHtml('l:' + k, label, opts, F[k], this.msUi.open.has('l:' + k));
    this.lineDefs = [
      { k: 'month', label: 'Month', opts: months.map(m => ({ v: m, t: ymLabel(m) })) },
      { k: 'acc', label: 'GST account', opts: accs.map(a => ({ v: a, t: a })) },
      { k: 'cat', label: 'Flow row', opts: cats.map(c => ({ v: c, t: bucketLabel(c) })) },
      { k: 'party', label: 'Party', opts: parties.map(p => ({ v: p, t: p })) },
      { k: 'vch', label: 'Voucher type', opts: vchs.map(v => ({ v, t: v })) },
    ];
    const D = (k: string) => this.lineDefs.find(d => d.k === k)!;
    const inner = `<div class="fgrid">${(['cat', 'month', 'acc', 'party', 'vch'] as const).map(k => M(k, D(k).label, D(k).opts)).join('')}
        <label>Narration has<input id="flLnar" value="${esc(F.nar)}" placeholder="all these words"/></label>
        <label>Narration does not have<input id="flLnot" value="${esc(F.narNot)}" placeholder="none of these words"/></label>
        <label>Date from<input id="flLfrom" type="date" value="${F.from}"/></label>
        <label>to<input id="flLto" type="date" value="${F.to}"/></label></div>
      <div class="fgrid amt"><span class="ms-lab" style="grid-column:1/-1">Amount, size without the sign</span>
        <label>is<select id="flLdir"><option value="">any sign</option><option value="pos" ${F.dir === 'pos' ? 'selected' : ''}>positive (adds to the row)</option><option value="neg" ${F.dir === 'neg' ? 'selected' : ''}>negative</option></select></label>
        <label>at least ₹<input id="flLmin" value="${esc(F.min)}" inputmode="decimal" placeholder="0"/></label>
        <label>at most ₹<input id="flLmax" value="${esc(F.max)}" inputmode="decimal" placeholder="no limit"/></label></div>`;
    const open = filtersOpen();
    box.innerHTML = `${this.staleBanner()}<div class="rv-filters"><div class="row">
      <label class="grow">Search<input id="flLq" type="search" value="${esc(F.q)}" placeholder="Party, voucher no., narration" style="min-width:0;width:100%"/></label>
      <span id="flLFt"></span>
      <button class="link" id="flLFClear" hidden>Clear</button></div>
      <div ${open ? '' : 'hidden'}>${inner}</div><div id="flLAct"></div></div>
      <div id="flLChips" class="row" style="gap:6px;margin:10px 0"></div>
      <div id="flLTbl"></div><div id="flLBar"></div><div id="flLHist"></div>`;
    wireMs(
      box,
      this.msUi,
      k => (F as any)[k.slice(2)],
      () => ((F.limit = 200), this.renderLines()),
    );
    wireFpop(box, this.msUi, (k, v) => {
      if (k === 'date') F.from = F.to = '';
      else if (k === 'amt') Object.assign(F, { dir: '', min: '', max: '' });
      else if (k === 'nar') F.nar = '';
      else if (k === 'narNot') F.narNot = '';
      else (F as any)[k].delete(v);
      F.limit = 200;
      this.renderLines();
    });
    const txt = (id: string, k: 'nar' | 'narNot' | 'min' | 'max') =>
      (($(id) as any).oninput = (e: any) => ((F[k] = e.target.value), (F.limit = 200), this.drawLines()));
    txt('flLnar', 'nar');
    txt('flLnot', 'narNot');
    txt('flLmin', 'min');
    txt('flLmax', 'max');
    ($('flLfrom') as any).onchange = (e: any) => ((F.from = e.target.value), (F.limit = 200), this.drawLines());
    ($('flLto') as any).onchange = (e: any) => ((F.to = e.target.value), (F.limit = 200), this.drawLines());
    ($('flLdir') as any).onchange = (e: any) => ((F.dir = e.target.value), (F.limit = 200), this.drawLines());
    ($('flLFClear') as any).onclick = () => {
      Object.assign(F, {
        month: new Set(),
        acc: new Set(),
        cat: new Set(),
        party: new Set(),
        vch: new Set(),
        q: '',
        nar: '',
        narNot: '',
        from: '',
        to: '',
        dir: '',
        min: '',
        max: '',
        status: 'all',
        limit: 200,
      });
      this.renderLines();
    };
    ($('flLq') as any).oninput = (e: any) => ((F.q = e.target.value), (F.limit = 200), this.drawLines());
    this.wireStale();
    this.drawLines();
  }

  /** changes made on an earlier ledger file: carry them over to the lines of the loaded ledger that match, or start fresh */
  private staleBanner() {
    const n = this.stale.length;
    if (!n && !this.carryReport) return '';
    if (!n) return `<div class="warn-info" style="margin:0 0 12px">${this.carryReport}</div>`;
    const sh = this.stale
      .slice(0, 8)
      .map(
        x =>
          `<li>${esc(x.id.replace(/^B:/, ''))}: ${esc(bucketLabel(x.o.bucket || ''))}${x.o.remark ? ` <span class="muted">(${esc(x.o.remark)})</span>` : ''}</li>`,
      )
      .join('');
    return `<div class="warn-warn" style="margin:0 0 12px">${this.carryReport ? `<p style="margin:0 0 6px">${this.carryReport}</p>` : ''}
      <b>${n} change${n === 1 ? '' : 's'} you made earlier no longer match${n === 1 ? 'es' : ''} a line of the loaded ledger</b> (a new or corrected ledger file replaced the old one). They are not applied for now.
      <p class="muted" style="margin:6px 0">Carry over finds the same voucher line (date, voucher type and number, account and amount) in the loaded ledger and moves your change to it. Start fresh drops them.</p>
      <ul style="margin:0 0 8px">${sh}${n > 8 ? `<li class="muted">and ${n - 8} more</li>` : ''}</ul>
      <button class="small" id="flStCarry">Carry over my changes</button> <button class="small ghost" id="flStFresh">Start fresh (drop them)</button></div>`;
  }

  private wireStale() {
    const carry = document.getElementById('flStCarry'),
      fresh = document.getElementById('flStFresh');
    if (carry)
      carry.onclick = () => {
        const r = this.res;
        if (!r) return;
        const pool = new Map<string, BEntry[]>();
        for (const e of r.books) {
          const k = lineSig(e.line);
          (pool.get(k) || pool.set(k, []).get(k)!).push(e);
        }
        let moved = 0;
        const left: { id: string; o: LineOverride }[] = [];
        const order = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id, undefined, { numeric: true });
        for (const x of [...this.stale].sort(order)) {
          const cands = x.o.sig ? pool.get(x.o.sig) : undefined;
          const hit = cands?.find(e => !this.st.ov[e.id] || e.id === x.id);
          if (!hit) {
            left.push(x);
            continue;
          }
          cands!.splice(cands!.indexOf(hit), 1);
          delete this.st.ov[x.id];
          this.st.ov[hit.id] = x.o;
          moved++;
          this.log(
            'Line change carried over',
            recTxt(hit),
            x.id.replace(/^B:/, ''),
            describeOv(x.o),
            x.o.remark || 'Matched to the same voucher line in the new ledger',
          );
        }
        this.carryReport = `Carried over ${moved} of ${moved + left.length} changes to the matching voucher lines.${left.length ? ` ${left.length} could not be matched (the line is not in the loaded ledger any more or was changed): redo them below or drop them.` : ''}`;
        this.refresh();
      };
    if (fresh)
      fresh.onclick = () => {
        for (const x of this.stale) {
          delete this.st.ov[x.id];
          this.log(
            'Line change dropped',
            x.id.replace(/^B:/, ''),
            describeOv(x.o),
            'tool classification',
            'New ledger loaded: started fresh',
          );
        }
        this.carryReport = `Started fresh: ${this.stale.length} earlier change(s) dropped (they stay in the Audit sheet).`;
        this.refresh();
      };
  }

  /** chips for the filters in use, and the count on the Filters button */
  private drawLineChips() {
    const F = this.lineF;
    const chips: { k: string; v: string; t: string }[] = [];
    for (const d of this.lineDefs)
      if (d.k !== 'cat')
        for (const v of F[d.k]) chips.push({ k: d.k, v, t: `${d.label}: ${d.opts.find(o => o.v === v)?.t || v}` });
    if (F.nar) chips.push({ k: 'nar', v: '', t: `Narration has: ${F.nar}` });
    if (F.narNot) chips.push({ k: 'narNot', v: '', t: `Narration without: ${F.narNot}` });
    if (F.from || F.to) chips.push({ k: 'date', v: '', t: `Date: ${F.from || '…'} to ${F.to || '…'}` });
    if (F.dir || F.min || F.max)
      chips.push({
        k: 'amt',
        v: '',
        t: `Amount${F.dir === 'pos' ? ' positive' : F.dir === 'neg' ? ' negative' : ''}${F.min ? ' ≥ ' + F.min : ''}${F.max ? ' ≤ ' + F.max : ''}`,
      });
    const act = document.getElementById('flLAct');
    if (!act) return;
    act.innerHTML = filtersOpen() ? '' : chipsHtml(chips);
    wireFpop(act, this.msUi, (k, v) => {
      if (k === 'date') F.from = F.to = '';
      else if (k === 'amt') Object.assign(F, { dir: '', min: '', max: '' });
      else if (k === 'nar') F.nar = '';
      else if (k === 'narNot') F.narNot = '';
      else (F as any)[k].delete(v);
      F.limit = 200;
      this.renderLines();
    });
    const ft = document.getElementById('flLFt');
    if (ft) {
      const n = chips.length + F.cat.size;
      ft.innerHTML = filtToggleHtml('flLFToggle', filtersOpen(), n);
      (document.getElementById('flLFToggle') as any).onclick = () => {
        setFiltersOpen(!filtersOpen());
        this.renderLines();
      };
    }
    const clr = document.getElementById('flLFClear');
    if (clr) clr.hidden = !(chips.length || F.cat.size || F.q);
  }

  /** the "Linked to" cell: type, invoice, the return check and the register check */
  private linkCell(id: string): string {
    const L = this.links.get(id);
    if (!L) return '';
    const cls = { ok: 'ok-text', diff: 'warn-warn', miss: 'warn-error', none: 'muted', res: 'muted' }[L.kind];
    return `<span class="tag">${esc(L.info.label)}</span> <span class="${cls}" style="font-size:11.5px">${esc(L.status)}</span>${L.key ? `<div style="font-size:11.5px">${esc(L.key)}</div>` : ''}${L.returnCheck ? `<div class="muted" style="font-size:11.5px">${esc(L.returnCheck)}</div>` : ''}${L.registerCheck ? `<div class="muted" style="font-size:11.5px">${esc(L.registerCheck)}</div>` : ''}`;
  }

  private renderTie() {
    const box = document.getElementById('flTie');
    if (!box) return;
    const t = this.tie;
    if (!t || !this.res) {
      box.innerHTML = '<p class="muted">Add the portal ledgers and the books GST ledgers first.</p>';
      return;
    }
    const c = t.counts;
    const cell = (v: number | null) => (v === null ? '<td class="r muted">–</td>' : `<td class="r">${fmt(v)}</td>`);
    const dif = (v: number | null) =>
      v === null
        ? '<td class="r muted">–</td>'
        : `<td class="r ${Math.abs(v) > 1 ? 'warn-warn' : 'ok-text'}">${Math.abs(v) > 1 ? fmt(v) : '✓'}</td>`;
    const blocks: [string, string, string, string][] = [
      ['ITC', 'ITC availed: books ledger, credit ledger and GSTR-2B', 'GSTR-2B', 'Purchase register'],
      ['Sales', 'Output tax: books ledger, liability register and GSTR-1', 'GSTR-1', 'Sales register'],
      [
        'Reversal',
        'ITC reversed: books ledger against the credit ledger (invoice level: Input Reco Reversals and GSTR-9 category)',
        '',
        '',
      ],
    ];
    const body = blocks
      .map(([sec, title, retN, regN]) => {
        const rows = t.rows.filter(x => x.section === sec);
        if (!rows.length) return '';
        const showOnlyDiff = this.open.has('tie:diff');
        const shown = showOnlyDiff
          ? rows.filter(x => (x.dPortalRet !== null && Math.abs(x.dPortalRet) > 1) || Math.abs(x.dBooksPortal) > 1)
          : rows;
        return `<p class="grp">${esc(title)}</p><div class="tablewrap"><table class="fl"><tr><th>Month</th><th>Head</th><th class="r">Books</th><th class="r">Portal</th>${retN ? `<th class="r">${retN}</th>` : ''}${regN ? `<th class="r">${regN}</th>` : ''}<th class="r">Books − portal</th>${retN ? `<th class="r">Portal − ${retN}</th><th class="r">Books − ${retN}</th>` : ''}</tr>${
          shown
            .map(
              x =>
                `<tr><td>${ymLabel(x.month)}</td><td>${x.head}</td>${cell(x.books)}${cell(x.portal)}${retN ? cell(x.ret) : ''}${regN ? cell(x.reg) : ''}${dif(x.dBooksPortal)}${retN ? dif(x.dPortalRet) + dif(x.dBooksRet) : ''}</tr>`,
            )
            .join('') || '<tr><td colspan="9" class="muted">Nothing differs.</td></tr>'
        }</table></div>`;
      })
      .join('');
    box.innerHTML = `<p>${c.linked} line(s) linked to an invoice or agreeing with the return · ${c.differs} with a difference · ${c.notFound} not found or not classified · ${c.residual} payment, set-off, refund, deposit or fee lines (no reco).</p>
      ${t.notes.map(n => `<p class="warn-warn">${esc(n)}</p>`).join('')}
      <p><button class="small ${this.open.has('tie:diff') ? '' : 'ghost'}" id="flTieDiff">${this.open.has('tie:diff') ? 'Showing only differences' : 'Show only differences'}</button></p>${body || '<p class="muted">No sales or ITC entries in the period.</p>'}`;
    $('flTieDiff').onclick = () => {
      this.open.has('tie:diff') ? this.open.delete('tie:diff') : this.open.add('tie:diff');
      this.renderTie();
    };
  }

  private drawLines() {
    this.drawLineChips();
    keepScroll(() => this.drawLinesNow());
  }
  private drawLinesNow() {
    const r = this.res;
    if (!r) return;
    const F = this.lineF,
      ov = this.st.ov;
    const all = r.books.filter(e => e.where === 'in' && e.block);
    const byId = new Map(all.map(e => [e.id, e]));
    for (const id of [...this.lineSel]) if (!byId.has(id)) this.lineSel.delete(id);
    const staleIds = new Set(this.stale.map(x => x.id));
    const changed = (e: BEntry) => !!ov[e.id]?.bucket && !staleIds.has(e.id);
    const q = F.q.trim().toLowerCase();
    const n = {
      all: all.length,
      un: all.filter(e => e.bucket === UNMAPPED).length,
      chg: all.filter(changed).length,
      auto: all.filter(e => !changed(e) && e.bucket !== UNMAPPED).length,
      'lk:ok': all.filter(e => this.links.get(e.id)?.kind === 'ok').length,
      'lk:diff': all.filter(e => this.links.get(e.id)?.kind === 'diff').length,
      'lk:miss': all.filter(e => this.links.get(e.id)?.kind === 'miss').length,
    };
    const chips: [string, string][] = [
      ['all', 'All'],
      ['un', 'Needs a flow row'],
      ['chg', 'Changed by you'],
      ['auto', 'Worked out by the Loader'],
      ['lk:ok', 'Linked to an invoice'],
      ['lk:diff', 'Link: tax differs'],
      ['lk:miss', 'Not found in 2B / GSTR-1'],
    ];
    $('flLChips').innerHTML = chips
      .map(
        ([k, t]) =>
          `<button class="small ${F.status === k ? '' : 'ghost'}" data-st="${k}">${t} (${n[k as keyof typeof n]})</button>`,
      )
      .join('');
    $('flLChips')
      .querySelectorAll('button')
      .forEach((b: any) => (b.onclick = () => ((F.status = b.dataset.st), (F.limit = 200), this.drawLines())));
    const dn = (d: string) => (d ? d.slice(6) + d.slice(3, 5) + d.slice(0, 2) : '');
    const words = (s: string) =>
      s
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
    const nar = words(F.nar),
      narNot = words(F.narNot);
    const mn = num(F.min),
      mx = num(F.max);
    const valOf = (e: BEntry) => (bucketOf(e.bucket)?.sign ?? 1) * e.effect;
    const list = all.filter(e => {
      if (F.month.size && !F.month.has(ymOfDate(e.line.date))) return false;
      if (F.acc.size && !F.acc.has(e.line.account)) return false;
      if (F.cat.size && !F.cat.has(e.bucket)) return false;
      if (F.party.size && !F.party.has(e.line.party || '(no party)')) return false;
      if (F.vch.size && !F.vch.has(e.line.vchType)) return false;
      if (F.from && dn(e.line.date) < F.from.replace(/-/g, '')) return false;
      if (F.to && dn(e.line.date) > F.to.replace(/-/g, '')) return false;
      if (nar.length || narNot.length) {
        const t = (e.line.narration || '').toLowerCase();
        if (!nar.every(w => t.includes(w)) || narNot.some(w => t.includes(w))) return false;
      }
      if (F.dir || mn !== null || mx !== null) {
        const v = valOf(e);
        if (F.dir === 'pos' && !(v > 0)) return false;
        if (F.dir === 'neg' && !(v < 0)) return false;
        if (mn !== null && Math.abs(v) < mn - 0.005) return false;
        if (mx !== null && Math.abs(v) > mx + 0.005) return false;
      }
      if (F.status.startsWith('lk:') && this.links.get(e.id)?.kind !== F.status.slice(3)) return false;
      if (F.status === 'un' && e.bucket !== UNMAPPED) return false;
      if (F.status === 'chg' && !changed(e)) return false;
      if (F.status === 'auto' && (changed(e) || e.bucket === UNMAPPED)) return false;
      if (
        q &&
        !`${e.line.party} ${e.line.vchType} ${e.line.vchNo} ${e.line.narration} ${e.line.ref || ''}`.toLowerCase().includes(q)
      )
        return false;
      return true;
    });
    const shown = list.slice(0, F.limit);
    const allSel = shown.length > 0 && shown.every(e => this.lineSel.has(e.id));
    const val = (e: BEntry) => (bucketOf(e.bucket)?.sign ?? 1) * e.effect;
    const rowH = (e: BEntry) => {
      const o = ov[e.id],
        l = e.line;
      const by = changed(e);
      return `<tr class="${this.lineSel.has(e.id) ? 'sel' : ''}"><td><input type="checkbox" data-sel="${esc(e.id)}" ${this.lineSel.has(e.id) ? 'checked' : ''} aria-label="Select this line"/></td>
        <td class="nw">${esc(l.date)}</td><td>${esc(l.vchType)} ${esc(l.vchNo)}</td><td>${esc(l.party) || '<span class="muted">(no party)</span>'}${l.narration ? `<div class="muted" style="font-size:12px">${esc(l.narration.slice(0, 90))}</div>` : ''}</td>
        <td>${esc(l.account)}</td><td>${e.head}</td><td class="r">${fmt(val(e))}</td>
        <td><span class="muted">${esc(bucketLabel(e.auto))}</span><div class="muted" style="font-size:11.5px">${esc(by ? 'worked out before your change' : e.rule)}</div></td>
        <td>${by ? `<span class="tag ok-tag">${esc(bucketLabel(e.bucket))}</span><div class="muted" style="font-size:11.5px">changed by you${o?.remark ? `: ${esc(o.remark)}` : ''}</div>` : e.bucket === UNMAPPED ? '<span class="tag" style="color:var(--err);background:var(--err-bg)">Not classified</span>' : `<span class="tag">${esc(bucketLabel(e.bucket))}</span>`}</td><td>${this.linkCell(e.id)}</td></tr>`;
    };
    $('flLTbl').innerHTML =
      `<div class="tablewrap" style="max-height:560px;overflow:auto"><table class="fl"><tr><th><input type="checkbox" id="flLAll" ${allSel ? 'checked' : ''} aria-label="Select all shown lines"/></th><th>Date</th><th>Voucher</th><th>Party and narration</th><th>Account</th><th>Head</th><th class="r">Amount</th><th>Worked out</th><th>Flow row now</th><th>Linked to</th></tr>${shown.map(rowH).join('') || '<tr><td colspan="10" class="muted">No lines match these filters.</td></tr>'}</table></div>
      <p class="muted" style="margin:6px 0">${list.length} line${list.length === 1 ? '' : 's'} · total ${fmt(r2(list.reduce((s, e) => s + val(e), 0)))}${list.length > shown.length ? ` · <button class="link" id="flLMore">show ${Math.min(200, list.length - shown.length)} more</button>` : ''}</p>`;
    const more = document.getElementById('flLMore');
    if (more)
      more.onclick = () => {
        F.limit += 200;
        this.drawLines();
      };
    ($('flLAll') as any).onchange = (ev: any) => {
      shown.forEach(e => (ev.target.checked ? this.lineSel.add(e.id) : this.lineSel.delete(e.id)));
      this.drawLines();
    };
    $('flLTbl')
      .querySelectorAll('input[data-sel]')
      .forEach(
        (c: any) =>
          (c.onchange = () => {
            c.checked ? this.lineSel.add(c.dataset.sel) : this.lineSel.delete(c.dataset.sel);
            this.drawLines();
          }),
      );
    // action bar
    const sel = [...this.lineSel].map(id => byId.get(id)!);
    if (!sel.length) $('flLBar').innerHTML = '';
    else {
      const types = [...new Set(sel.map(e => e.accType))];
      const opts = [...new Set(sel.flatMap(e => [...allowedBuckets(e.accType), UNMAPPED]))].filter(b =>
        sel.every(e => [...allowedBuckets(e.accType), UNMAPPED].includes(b)),
      );
      const accN = new Set(sel.map(e => e.line.account)).size;
      const canReset = sel.some(changed);
      $('flLBar').innerHTML =
        `<div class="rv-sel"><span><b>${sel.length}</b> selected · ${fmt(r2(sel.reduce((s, e) => s + val(e), 0)))}${accN > 1 ? ` · <span class="muted">${accN} accounts, so only flow rows valid for all are offered</span>` : ''}</span>
        <span class="acts"><select id="flLCat" aria-label="Flow row">${opts.map(b => `<option value="${b}">${esc(bucketLabel(b))}</option>`).join('')}</select>
        <input id="flLRem" placeholder="Remark (required)" style="min-width:0;width:240px"/>
        <button class="small" id="flLApply" ${opts.length ? '' : 'disabled'}>Set flow row</button>
        ${canReset ? '<button class="small ghost" id="flLReset">Back to worked-out</button>' : ''}<button class="link" id="flLClear">Clear</button></span>
        <span id="flLMsg" style="flex-basis:100%"></span></div>`;
      void types;
      const bar = $('flLBar');
      ($('flLClear') as any).onclick = () => (this.lineSel.clear(), this.drawLines());
      const apply = (reset: boolean) => {
        const rem = (($('flLRem') as any).value as string).trim();
        const cat = ($('flLCat') as any).value as string;
        if (!reset && !rem) {
          $('flLMsg').innerHTML =
            '<span class="warn-error" style="color:#ffd2cd">A remark is needed: say why these lines belong in this flow row.</span>';
          ($('flLRem') as any).focus();
          return;
        }
        const targets = reset ? sel.filter(changed) : sel;
        const before: { id: string; old?: LineOverride }[] = [];
        for (const e of targets) {
          const old = ov[e.id];
          before.push({ id: e.id, old: old ? { ...old } : undefined });
          const o: LineOverride = { ...(old || {}) };
          if (reset || cat === e.auto) delete o.bucket;
          else o.bucket = cat;
          if (o.bucket) o.remark = rem;
          o.sig = lineSig(e.line);
          if (o.bucket || o.head || o.period) {
            if (!o.bucket) delete o.remark;
            ov[e.id] = o;
          } else delete ov[e.id];
          this.log(
            reset ? 'Line change undone' : 'Line changed',
            recTxt(e),
            bucketLabel(e.bucket),
            reset ? bucketLabel(e.auto) : bucketLabel(cat),
            reset ? 'Back to worked-out' : rem,
          );
        }
        this.lineHist.push({
          label: reset
            ? `${targets.length} line(s) back to worked-out`
            : `${targets.length} line(s) → ${bucketLabel(cat)} (${rem})`,
          before,
        });
        this.lineSel.clear();
        this.carryReport = '';
        this.refresh();
      };
      ($('flLApply') as any).onclick = () => apply(false);
      const rs = document.getElementById('flLReset');
      if (rs) rs.onclick = () => apply(true);
      void bar;
    }
    // history
    const H = this.lineHist;
    $('flLHist').innerHTML = H.length
      ? `<details class="rv-hist" open><summary>Your changes here (${H.length}) - saved in the workpaper</summary><ol>${H.map((h, i) => `<li>${esc(h.label)} <button class="link" data-lu="${i}">undo${i < H.length - 1 ? ' (and later)' : ''}</button></li>`).join('')}</ol></details>`
      : '';
    $('flLHist')
      .querySelectorAll('button[data-lu]')
      .forEach(
        (b: any) =>
          (b.onclick = () => {
            while (this.lineHist.length > +b.dataset.lu) {
              const h = this.lineHist.pop()!;
              for (const x of h.before) {
                if (x.old) ov[x.id] = x.old;
                else delete ov[x.id];
                const e = byId.get(x.id);
                if (e)
                  this.log(
                    'Line change undone',
                    recTxt(e),
                    bucketLabel(e.bucket),
                    x.old?.bucket ? bucketLabel(x.old.bucket) : bucketLabel(e.auto),
                    'Undone in the Loader',
                  );
              }
            }
            this.refresh();
          }),
      );
  }

  // ---------- 8. reconciliation: set-up, year comparison, ITC three ways, journals, closing
  private renderReasons() {
    const r = this.res,
      y = this.year;
    if (!r || !y) {
      $('flReasons').innerHTML = '';
      return;
    }
    const byId = new Map(r.books.map(e => [e.id, e]));
    const months = monthsOf(this.inp!.fy),
      nextMonths = monthsOf(`${+this.inp!.fy.slice(0, 4) + 1}-${String(+this.inp!.fy.slice(2, 4) + 2).padStart(2, '0')}`).slice(
        0,
        3,
      ),
      prev = monthsOf(`${+this.inp!.fy.slice(0, 4) - 1}-${this.inp!.fy.slice(2, 4)}`).slice(-3);
    const periodOpts = [...prev, ...months, ...nextMonths];
    const bookRow = (e: BEntry) => {
      const ov = this.st.ov[e.id],
        editing = this.editing === e.id,
        l = e.line;
      const val = (bucketOf(e.bucket)?.sign ?? 1) * e.effect;
      let h = `<tr><td>${esc(l.date)}</td><td>${esc(l.vchType)} ${esc(l.vchNo)}</td><td>${esc(l.party)}</td><td>${esc(l.account)}</td><td>${e.head}</td><td class="r">${fmt(val)}</td><td>${esc(bucketLabel(e.bucket))}<div class="muted" style="font-size:11.5px">${ov ? 'changed by you' : esc(e.rule)}${e.month !== ymOfDate(l.date) ? ` · compared with ${ymLabel(e.month)}` : ''}</div></td><td>${this.linkCell(e.id)}</td>
        <td class="act"><button class="link" data-edit="${esc(e.id)}">${editing ? 'close' : 'change'}</button></td></tr>`;
      if (editing) {
        const allowed = allowedBuckets(e.accType);
        h += `<tr><td colspan="8"><div class="edit" data-for="${esc(e.id)}">
          <label>Flow row<select data-k="bucket">${[...allowed, UNMAPPED].map(b => `<option value="${b}" ${b === e.bucket ? 'selected' : ''}>${esc(bucketLabel(b))}</option>`).join('')}</select></label>
          <label>Tax head<select data-k="head">${[...HEADS, 'ALL'].map(x => `<option value="${x}" ${x === e.head ? 'selected' : ''}>${HK_TXT[x as HeadK]}</option>`).join('')}</select></label>
          <label>Compare with return period<select data-k="period">${periodOpts.map(m => `<option value="${m}" ${m === e.month ? 'selected' : ''}>${ymLabel(m)}</option>`).join('')}</select></label>
          <label class="remark" style="flex:1 1 260px">Remark (required)<input class="remark" data-k="remark" placeholder="why: e.g. invoice claimed in the April return (2B)"/></label>
          <button class="small" data-save="${esc(e.id)}">Save</button>${ov ? ` <button class="link" data-reset="${esc(e.id)}">undo my change</button>` : ''}</div></td></tr>`;
      }
      return h;
    };
    const keyOf = (blk: Block, b: string) => (b === UNMAPPED || b === INTERNAL ? `${blk}:${b}` : b);
    const lines = (c: Comp, m: Ym) => {
      const bl = r.books.filter(
        e => e.where === 'in' && e.block && e.month === m && c.buckets.includes(keyOf(e.block, e.bucket)),
      );
      const pl = r.portal.filter(
        p => p.where === 'in' && p.block && p.month === m && c.buckets.includes(keyOf(p.block, p.bucket)),
      );
      return `<div class="item-in">${bl.length ? `<p class="grp">Books lines</p><div class="tablewrap"><table class="fl"><tr><th>Date</th><th>Voucher</th><th>Party / particulars</th><th>Account</th><th>Head</th><th class="r">Amount</th><th>Flow row</th><th>Linked to</th><th></th></tr>${bl.slice(0, 200).map(bookRow).join('')}</table></div>${bl.length > 200 ? `<p class="muted">First 200 of ${bl.length}; all of them are in Books_Lines.</p>` : ''}` : '<p class="muted">No books lines in this month.</p>'}
        ${
          pl.length
            ? `<p class="grp">Portal lines</p><div class="tablewrap"><table class="fl"><tr><th>Ledger</th><th>Date</th><th>Reference</th><th>Description</th><th>Head</th><th>Part</th><th class="r">Amount</th><th>Linked to</th></tr>${pl
                .slice(0, 200)
                .map(
                  p =>
                    `<tr><td>${PORTAL_LABEL[p.kind]}</td><td>${esc(p.date)}</td><td>${esc(p.ref)}</td><td>${esc(p.desc)}${p.used && p.used !== '-' ? ` (${esc(p.used)})` : ''}</td><td>${p.head}</td><td>${p.comp}</td><td class="r">${fmt(p.amount)}</td><td>${this.linkCell(p.id)}</td></tr>`,
                )
                .join('')}</table></div>`
            : '<p class="muted">No portal lines in this month.</p>'
        }</div>`;
    };
    const T = (a: Record<HeadK, number>) => HEAD_KEYS.reduce((s, h) => s + a[h], 0);
    const btn = (k: string, show: string, hide: string) =>
      `<button class="link" data-tg="${esc(k)}">${this.open.has(k) ? hide : show}</button>`;
    // 1. set-up
    const lvl = {
      fix: ['Fix first', 'var(--err)', 'var(--err-bg)'],
      check: ['Check', 'var(--warn)', 'var(--warn-bg)'],
      note: ['Note', 'var(--muted)', 'var(--bg)'],
    } as const;
    const setup = y.setup.length
      ? `<ul class="warns" style="margin:0">${y.setup.map(s => `<li><span class="tag" style="color:${lvl[s.level][1]};background:${lvl[s.level][2]}">${lvl[s.level][0]}</span> <b>${esc(s.what)}</b><div class="muted" style="font-size:12.5px">${esc(s.action)}</div></li>`).join('')}</ul>`
      : '<p class="ok-text" style="margin:0">All three portal ledgers are loaded, the openings are in, and every books line is in a flow row.</p>';
    // 2. year comparison
    const yearRows = (blk: Block) =>
      y.comps
        .filter(c => c.block === blk)
        .map(c => {
          const d = T(c.diff),
            cut = T(c.cutoff),
            rest = T(c.rest),
            k = 'c:' + c.id,
            has = Math.abs(d) > 0.5;
          const kindTxt =
            c.kind === 'journal'
              ? 'Journal below'
              : c.kind === 'itc'
                ? 'ITC split below'
                : c.kind === 'setup'
                  ? 'Set-up'
                  : 'Invoice level';
          let h = `<tr class="${Math.abs(rest) > 0.5 && c.kind !== 'journal' ? 'unx' : ''}"><td><b>${esc(c.label)}</b>${has ? `<div class="muted" style="font-size:12.5px">${esc(c.action)}</div>` : ''}${btn(k, 'By month', 'Hide months')}</td>
        <td class="r">${fmt(T(c.books))}</td><td class="r">${fmt(T(c.portal))}</td><td class="r ${has ? 'neg' : ''}">${fmt(d)}</td><td class="r">${fmt(cut)}</td><td class="r"><b>${fmt(rest)}</b></td><td>${has ? esc(kindTxt) : '<span class="ok-text">Agrees</span>'}</td></tr>`;
          if (this.open.has(k)) {
            const heads = HEAD_KEYS.filter(hh => [c.books, c.portal, c.diff].some(a => Math.abs(a[hh]) > 0.004));
            h += `<tr><td colspan="7"><div class="item-in">${
              heads.length > 1
                ? `<p class="grp">By tax head</p><div class="tablewrap"><table class="fl"><tr><th></th>${heads.map(hh => `<th class="r">${HK_TXT[hh]}</th>`).join('')}</tr>
          ${(
            [
              ['Books', c.books],
              ['Portal', c.portal],
              ['Difference', c.diff],
              ['Of which cut-off', c.cutoff],
              ['To look at', c.rest],
            ] as const
          )
            .map(([n, a]) => `<tr><td>${n}</td>${heads.map(hh => `<td class="r">${fmt(a[hh])}</td>`).join('')}</tr>`)
            .join('')}</table></div>`
                : ''
            }
          <p class="grp">By month</p><div class="tablewrap"><table class="fl"><tr><th>Month</th><th class="r">Books</th><th class="r">Portal</th><th class="r">Difference</th><th class="r">Running difference</th><th></th></tr>
          ${c.months
            .map(x => {
              const mk = `m:${c.id}|${x.m}`;
              return `<tr class="${x.any ? 'unx' : ''}"><td>${ymLabel(x.m)}</td><td class="r">${fmt(x.b)}</td><td class="r">${fmt(x.p)}</td><td class="r ${x.any ? 'neg' : ''}">${fmt(x.d)}</td><td class="r">${fmt(x.run)}</td><td>${btn(mk, 'Show lines', 'Hide lines')}</td></tr>${this.open.has(mk) ? `<tr><td colspan="6">${lines(c, x.m)}</td></tr>` : ''}`;
            })
            .join('')}</table></div>
          <p class="muted" style="font-size:12.5px">A month in red differs in at least one tax head. The running difference shows where it starts and whether it clears later (a timing difference).</p></div></td></tr>`;
          }
          return h;
        })
        .join('');
    const yearTbl = (['itc', 'liab', 'cash', 'fee'] as Block[])
      .filter(b => y.comps.some(c => c.block === b))
      .map(
        b =>
          `<p class="grp">${esc(BLOCK_NAME[b])}</p><div class="tablewrap"><table class="fl rec"><tr><th></th><th class="r">Books</th><th class="r">Portal</th><th class="r">Difference</th><th class="r">Of which year-end cut-off</th><th class="r">To look at</th><th>Where</th></tr>${yearRows(b)}</table></div>`,
      )
      .join('');
    // 3. ITC three ways
    const it = this.itc;
    const h4 = (a: Record<string, number>) =>
      HEADS.map(h => `<td class="r">${fmt(a[h] || 0)}</td>`).join('') +
      `<td class="r"><b>${fmt(HEADS.reduce((s, h) => s + (a[h] || 0), 0))}</b></td>`;
    const bridge = (
      ls: BridgeLine[],
    ) => `<div class="tablewrap"><table class="fl rec"><tr><th></th>${HEADS.map(h => `<th class="r">${HK_TXT[h]}</th>`).join('')}<th class="r">Total</th></tr>
      ${ls
        .filter(l => l.kind === 'start' || l.kind === 'total' || HEADS.some(h => Math.abs(l.amt[h]) > 0.5))
        .map(
          l =>
            `<tr class="${l.kind === 'start' || l.kind === 'total' ? 'tot' : l.kind === 'check' ? 'unx' : ''}"><td>${l.kind === 'start' || l.kind === 'total' ? `<b>${esc(l.label)}</b>` : esc(l.label)}${l.action ? `<div class="muted" style="font-size:12.5px">${esc(l.action)}</div>` : ''}</td>${h4(l.amt)}</tr>`,
        )
        .join('')}</table></div>`;
    const itcHtml = !it
      ? `<p class="muted">Add the GSTR-2B JSON files of the period (the ones the Input Reco tab uses) to split the ITC difference invoice by invoice: what is in books but not in 2B, in 2B but not in books, and what was claimed in 3B.</p>`
      : `<p class="grp">Books to GSTR-2B (invoice by invoice)</p>${bridge(it.books)}
        ${
          it.invoices.length
            ? `<p style="margin:8px 0 4px">${btn('i3:inv', `Show the ${it.invoices.length} invoice(s) that differ`, 'Hide the invoices')}</p>${
                this.open.has('i3:inv')
                  ? `<div class="tablewrap" style="max-height:480px;overflow:auto"><table class="fl"><tr><th>Status</th><th>Supplier</th><th>GSTIN</th><th>Books no.</th><th>2B no.</th><th>Books date</th><th>2B period</th><th class="r">Tax in books</th><th class="r">Tax in 2B</th><th>What to do</th></tr>
          ${it.invoices
            .slice(0, 300)
            .map(
              v =>
                `<tr><td>${esc(v.status)}</td><td>${esc(v.supplier)}</td><td>${esc(v.gstin)}</td><td>${esc(v.bNo)}</td><td>${esc(v.rNo)}</td><td>${esc(v.bDate)}</td><td>${esc(v.period)}</td><td class="r">${fmt(v.bTax)}</td><td class="r">${fmt(v.rTax)}</td><td style="font-size:12.5px">${esc(v.note)}</td></tr>`,
            )
            .join(
              '',
            )}</table></div>${it.invoices.length > 300 ? `<p class="muted">First 300; all of them are in ITC_Invoices.</p>` : ''}`
                  : ''
              }`
            : ''
        }
        ${it.nonInvoice.length ? `<p style="margin:8px 0 4px">${btn('i3:ni', `Show the ${it.nonInvoice.length} ITC entries without a purchase invoice`, 'Hide them')}</p>${this.open.has('i3:ni') ? `<div class="tablewrap"><table class="fl"><tr><th>Date</th><th>Voucher</th><th>Account</th><th class="r">ITC</th></tr>${it.nonInvoice.map(n => `<tr><td>${esc(n.date)}</td><td>${esc(n.voucher)}</td><td>${esc(n.account)}</td><td class="r">${fmt(n.tax)}</td></tr>`).join('')}</table></div>` : ''}` : ''}
        <p class="grp">GSTR-2B to GSTR-3B (month by month)</p>${bridge(it.claim)}
        <div class="tablewrap"><table class="fl"><tr><th>Month</th><th class="r">ITC booked</th><th class="r">Available in 2B</th><th class="r">Claimed in 3B</th><th class="r">2B − 3B</th><th class="r">Running</th></tr>
          ${it.months.map(m => `<tr class="${Math.abs(m.diff) > 0.5 ? 'unx' : ''}"><td>${ymLabel(m.m)}</td><td class="r">${fmt(m.booked)}</td><td class="r">${fmt(m.b2b)}</td><td class="r">${fmt(m.claimed)}</td><td class="r ${Math.abs(m.diff) > 0.5 ? 'neg' : ''}">${fmt(m.diff)}</td><td class="r">${fmt(m.run)}</td></tr>`).join('')}</table></div>
        ${it.notes.length ? `<ul class="warns" style="margin:6px 0 0">${it.notes.map(n => `<li class="warn-info">${esc(n)}</li>`).join('')}</ul>` : ''}
        ${it.register ? `<p class="${Math.abs(it.register.register - it.register.books) > 1 ? 'warn-warn' : 'ok-text'}" style="margin:8px 0 0">Purchase register cross-check: tax in the register ${fmt(it.register.register)}, on the purchase invoices in the GL ${fmt(it.register.books)}${Math.abs(it.register.register - it.register.books) > 1 ? ` (differs by ${fmt(it.register.register - it.register.books)}: check the register's period and filters)` : ' (they agree)'}.</p>` : ''}`;
    // 4. journals
    const jHtml = this.journalsHtml(y);
    // 5. closing
    const clo = y.closing
      .map(c => {
        const hs = HEAD_KEYS.filter(h =>
          [c.books, c.portal, c.journals, ...c.lines.map(l => l.amt)].some(a => Math.abs(a[h]) > 0.004),
        );
        const H = hs.length ? hs : (['IGST', 'CGST', 'SGST'] as HeadK[]);
        const am = (a: Record<HeadK, number>, cls = '') =>
          H.map(h => `<td class="r ${cls}">${fmt(a[h])}</td>`).join('') +
          `<td class="r ${cls}"><b>${fmt(H.reduce((s, h) => s + a[h], 0))}</b></td>`;
        const neg = (a: Record<HeadK, number>) => Object.fromEntries(HEAD_KEYS.map(h => [h, -a[h]])) as Record<HeadK, number>;
        return `<p class="grp">${esc(BLOCK_NAME[c.block])}</p><div class="tablewrap"><table class="fl rec"><tr><th></th>${H.map(h => `<th class="r">${HK_TXT[h]}</th>`).join('')}<th class="r">Total</th></tr>
        <tr class="tot"><td>Closing as per books</td>${am(c.books)}</tr>
        ${HEAD_KEYS.some(h => Math.abs(c.journals[h]) > 0.004) ? `<tr><td>Add: suggested journals</td>${am(c.journals)}</tr><tr class="tot"><td>Adjusted closing as per books</td>${am(c.adjusted)}</tr>` : ''}
        ${c.lines.map(l => `<tr class="${l.kind === 'unexplained' ? 'unx' : ''}"><td>${l.kind === 'unexplained' ? '<span class="tag" style="color:var(--err);background:var(--err-bg)">Not explained</span> ' : ''}${esc(l.label)}<div class="muted" style="font-size:12.5px">${esc(l.action)}</div></td>${am(neg(l.amt))}</tr>`).join('')}
        <tr class="tot"><td>Closing as per portal</td>${am(c.portal)}</tr></table></div>`;
      })
      .join('');
    const sec = (n: string, t: string, sub: string, body: string) =>
      `<h3 style="margin:22px 0 2px;font-size:16px">${n}. ${t}</h3><p class="muted" style="margin:0 0 8px">${sub}</p>${body}`;
    $('flReasons').innerHTML =
      sec(
        '1',
        'Set-up checks',
        'Fix these first: a missing ledger, opening or flow row shows up as a difference everywhere below.',
        setup,
      ) +
      sec(
        '2',
        'Year comparison',
        'Each line compares the year as per books with the portal. The year-end cut-off clears in the next period; "To look at" is the rest. Open a line for the month where it arises.',
        yearTbl,
      ) +
      sec(
        '3',
        'ITC: books, GSTR-2B and GSTR-3B',
        'The ITC difference split three ways. Books to 2B is matched invoice by invoice from the purchase vouchers in the books; 2B to 3B is by month, because 3B is a total.',
        itcHtml,
      ) +
      sec(
        '4',
        'Suggested journals',
        'Entries that would bring set-off, payments and deposits in the books in line with the portal. Nothing is posted: review them and post them in your books.',
        jHtml,
      ) +
      sec(
        '5',
        'Closing statement',
        'Books closing plus the journals, against the portal closing. What is left is explained line by line.',
        clo,
      ) +
      (this.st.audit.length
        ? `<details class="rv-hist" style="margin-top:14px"><summary class="eyebrow" style="cursor:pointer">Your changes (${this.st.audit.length})</summary><ol>${this.st.audit
            .slice()
            .reverse()
            .map(
              a =>
                `<li>${esc(a.when)} · <b>${esc(a.change)}</b> · ${esc(a.record)}: ${esc(a.from)} → ${esc(a.to)}${a.remark ? ` · <i>${esc(a.remark)}</i>` : ''}</li>`,
            )
            .join('')}</ol></details>`
        : '');
    const box = $('flReasons');
    box.querySelectorAll('button[data-tg]').forEach(
      (el: any) =>
        (el.onclick = (ev: Event) => {
          ev.preventDefault();
          const k = el.dataset.tg;
          if (this.open.has(k)) this.open.delete(k);
          else this.open.add(k);
          this.renderReasons();
        }),
    );
    box.querySelectorAll('button[data-edit]').forEach(
      (el: any) =>
        (el.onclick = (ev: Event) => {
          ev.preventDefault();
          this.editing = this.editing === el.dataset.edit ? '' : el.dataset.edit;
          this.renderReasons();
        }),
    );
    this.wireJournals(box, y);
    box.querySelectorAll('button[data-reset]').forEach(
      (el: any) =>
        (el.onclick = () => {
          const e = byId.get(el.dataset.reset)!;
          const old = this.st.ov[e.id];
          delete this.st.ov[e.id];
          this.editing = '';
          this.log('Line change undone', recTxt(e), describeOv(old), 'tool classification', 'Undone in the Loader');
          this.refresh();
        }),
    );
    box.querySelectorAll('button[data-save]').forEach(
      (el: any) =>
        (el.onclick = () => {
          const id = el.dataset.save,
            e = byId.get(id)!,
            f = box.querySelector(`.edit[data-for="${CSS.escape(id)}"]`) as HTMLElement;
          const g = (k: string) => (f.querySelector(`[data-k="${k}"]`) as any).value as string;
          const remark = g('remark').trim();
          if (!remark) {
            (f.querySelector('[data-k="remark"]') as any).focus();
            alertBox(f, 'A remark is needed: say why this line belongs elsewhere.');
            return;
          }
          const ov: LineOverride = {};
          if (g('bucket') !== e.auto) ov.bucket = g('bucket');
          const accHead = this.inp!.accMap[e.line.account]?.head || 'ALL';
          if (g('head') !== accHead) ov.head = g('head') as AccHead;
          if (g('period') !== ymOfDate(e.line.date)) ov.period = g('period');
          if (Object.keys(ov).length) {
            ov.remark = remark;
            ov.sig = lineSig(e.line);
          }
          const before = `${bucketLabel(e.bucket)} · ${e.head} · ${ymLabel(e.month)}`;
          if (Object.keys(ov).length) this.st.ov[id] = ov;
          else delete this.st.ov[id];
          this.log(
            'Line changed',
            recTxt(e),
            before,
            `${bucketLabel(g('bucket'))} · ${g('head')} · ${ymLabel(g('period'))}`,
            remark,
          );
          this.editing = '';
          this.refresh();
        }),
    );
  }

  // ---------- 4. suggested journals: the user can change an entry, remove it, or add one of their own
  private journalsHtml(y: Year): string {
    const d = this.jDraft;
    const accNames = Object.entries(this.inp?.accMap || {})
      .filter(([, m]) => m.type !== 'ignore')
      .map(([n]) => n)
      .sort();
    const BL: [string, string][] = [
      ['itc', 'Input tax credit'],
      ['liab', 'Tax payable'],
      ['cash', 'Cash ledger'],
      ['fee', 'Interest, fee, penalty'],
      ['other', 'Not a GST balance'],
    ];
    const dIso = (s: string) => (/^\d\d-\d\d-\d{4}$/.test(s) ? `${s.slice(6)}-${s.slice(3, 5)}-${s.slice(0, 2)}` : '');
    const total = (legs: Leg[]) => [r2(legs.reduce((s, l) => s + l.dr, 0)), r2(legs.reduce((s, l) => s + l.cr, 0))];
    const editor = (title: string, extra: string) => {
      if (!d) return '';
      const [td, tc] = total(d.legs);
      return `<div class="edit jedit" style="display:block"><datalist id="jAcc">${accNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:8px"><label>Date<input type="date" data-j="date" value="${dIso(d.date)}"/></label>
        ${d.id === 'new' ? `<label style="flex:1 1 220px">Title<input data-j="title" value="${esc(d.title)}" placeholder="e.g. Interest on late payment"/></label>` : `<b>${esc(title)}</b>`}</div>
        <div class="tablewrap"><table class="fl"><tr><th>Account</th><th>Tax head</th><th class="r">Debit</th><th class="r">Credit</th><th>Counts towards</th><th></th></tr>
        ${d.legs
          .map(
            (
              l,
              i,
            ) => `<tr data-leg="${i}"><td><input list="jAcc" data-l="account" value="${esc(l.account)}" placeholder="Account in your books" style="width:220px"/></td>
          <td><select data-l="head">${(['IGST', 'CGST', 'SGST', 'CESS', 'ALL'] as HeadK[]).map(h => `<option value="${h}" ${h === l.head ? 'selected' : ''}>${HK_TXT[h]}</option>`).join('')}</select></td>
          <td class="r"><input type="number" step="0.01" min="0" data-l="dr" value="${l.dr || ''}" style="width:110px;text-align:right"/></td>
          <td class="r"><input type="number" step="0.01" min="0" data-l="cr" value="${l.cr || ''}" style="width:110px;text-align:right"/></td>
          <td><select data-l="block">${BL.map(([k, t]) => `<option value="${k}" ${k === l.block ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
          <td><button class="link" data-jdel="${i}">remove line</button></td></tr>`,
          )
          .join('')}
        <tr class="tot"><td>Total</td><td></td><td class="r" id="jTd">${fmt(td)}</td><td class="r" id="jTc">${fmt(tc)}</td><td colspan="2" id="jTx" class="${Math.abs(td - tc) > 0.5 ? 'neg' : ''}">${Math.abs(td - tc) > 0.5 ? 'Debit and credit differ' : ''}</td></tr></table></div>
        <p style="margin:6px 0"><button class="link" data-jadd>+ Add a line</button> <span class="muted" style="font-size:12px">"Counts towards" decides which closing balance (ITC, tax payable, cash ledger, interest and fees) the line moves in the Closing statement.</span></p>
        <label style="display:block;margin:6px 0">Narration<input data-j="narration" value="${esc(d.narration)}" style="width:100%"/></label>
        <label style="display:block;margin:6px 0">Remark (required)<input class="remark" data-j="remark" value="${esc(d.remark)}" placeholder="why: e.g. interest is booked to the finance cost account" style="width:100%"/></label>
        <div class="row" style="gap:8px;align-items:center"><button class="small" data-jsave>Save</button> <button class="link" data-jcancel>cancel</button>${extra}</div></div>`;
    };
    const one = (j: Journal) => {
      const editing = d?.id === j.id;
      const tag =
        j.origin === 'manual'
          ? ' <span class="tag">added by you</span>'
          : j.origin === 'edited'
            ? ' <span class="tag">edited by you</span>'
            : '';
      const table = `<div class="tablewrap"><table class="fl"><tr><th>Account</th><th>Head</th><th class="r">Debit</th><th class="r">Credit</th></tr>
        ${j.legs.map(l => `<tr><td>${esc(l.account)}${l.existing ? '' : ' <span class="muted" style="font-size:11.5px">(not in your books: pick the account)</span>'}</td><td>${HK_TXT[l.head]}</td><td class="r">${fmt(l.dr)}</td><td class="r">${fmt(l.cr)}</td></tr>`).join('')}
        <tr class="tot"><td>Total</td><td></td><td class="r">${fmt(j.legs.reduce((s, l) => s + l.dr, 0))}</td><td class="r">${fmt(j.legs.reduce((s, l) => s + l.cr, 0))}</td></tr></table></div>`;
      const btns = `<button class="link" data-jedit="${esc(j.id)}">${editing ? 'close' : 'edit'}</button>${j.origin === 'edited' ? ` · <button class="link" data-jreset="${esc(j.id)}">undo my edit (back to the suggestion)</button>` : ''}`;
      const note = j.stale
        ? '<p class="warn-warn" style="margin:4px 0;font-size:12.5px">The suggestion has changed since you edited this entry (the books or portal figures moved). Your version is still used: check it, or undo your edit.</p>'
        : '';
      return `<p class="grp">${esc(j.no)} · ${esc(j.date)} · ${esc(j.title)}${tag} <span style="font-weight:400;font-size:12.5px">${btns}</span></p>${editing ? editor(j.title, j.origin === 'manual' ? ' <button class="link" data-jrm>delete this entry</button>' : ' <button class="link" data-jrm>remove this suggestion</button>') : table}${note}
        <p class="muted" style="font-size:12.5px;margin:4px 0 0">${esc(j.narration)}${j.remark ? ` <i>Your remark: ${esc(j.remark)}</i>` : ''}</p>`;
    };
    const dropped = y.dropped.length
      ? `<p class="muted" style="margin:10px 0 0">Suggestions you removed: ${y.dropped.map(x => `${esc(x.title)} <i>(${esc(x.remark)})</i> <button class="link" data-jrestore="${esc(x.id)}">bring back</button>`).join(' · ')}</p>`
      : '';
    return `${y.journals.length ? y.journals.map(one).join('') : '<p class="ok-text" style="margin:0">None suggested: set-off, payments and deposits agree with the portal.</p>'}
      ${dropped}
      ${d?.id === 'new' ? `<p class="grp">New journal</p>${editor('New journal', '')}` : '<p style="margin:12px 0 0"><button class="small" data-jnew>+ Add a journal</button> <span class="muted" style="font-size:12.5px">For an entry the tool did not suggest (a reclass, a provision, a fee).</span></p>'}`;
  }
  private jDesc(legs: Leg[]) {
    return legs.map(l => `${l.dr ? 'Dr' : 'Cr'} ${l.account} ${l.head} ${fmt(l.dr || l.cr)}`).join('; ');
  }
  private wireJournals(box: HTMLElement, y: Year) {
    const q = (s: string) => box.querySelectorAll(s);
    const ed = () => box.querySelector('.jedit') as HTMLElement | null;
    const read = () => {
      const f = ed(),
        d = this.jDraft;
      if (!f || !d) return;
      const g = (k: string) => (f.querySelector(`[data-j="${k}"]`) as any)?.value as string | undefined;
      const dt = g('date');
      if (dt && /^\d{4}-\d\d-\d\d$/.test(dt)) d.date = `${dt.slice(8)}-${dt.slice(5, 7)}-${dt.slice(0, 4)}`;
      if (g('title') !== undefined) d.title = g('title')!;
      d.narration = g('narration') ?? d.narration;
      d.remark = g('remark') ?? d.remark;
      f.querySelectorAll('tr[data-leg]').forEach((tr: any) => {
        const l = d.legs[+tr.dataset.leg];
        const v = (k: string) => (tr.querySelector(`[data-l="${k}"]`) as any).value as string;
        l.account = v('account').trim();
        l.head = v('head') as any;
        l.dr = r2(Math.abs(+v('dr') || 0));
        l.cr = r2(Math.abs(+v('cr') || 0));
        l.block = v('block') as any;
      });
    };
    const newDraft = (j?: Journal) => {
      this.jDraft = j
        ? {
            id: j.id,
            date: j.date,
            title: j.title,
            narration: j.narration,
            legs: j.legs.map(l => ({ ...l, existing: true })),
            remark: j.remark || '',
          }
        : {
            id: 'new',
            date: this.inp ? this.endDate() : '',
            title: '',
            narration: '',
            legs: [
              { account: '', head: 'ALL', dr: 0, cr: 0, block: 'other', existing: true },
              { account: '', head: 'ALL', dr: 0, cr: 0, block: 'other', existing: true },
            ],
            remark: '',
          };
    };
    q('button[data-jedit]').forEach((el: any) => {
      el.onclick = () => {
        const id = el.dataset.jedit;
        if (this.jDraft?.id === id) this.jDraft = null;
        else newDraft(y.journals.find(j => j.id === id));
        this.renderReasons();
      };
    });
    q('button[data-jnew]').forEach((el: any) => {
      el.onclick = () => {
        newDraft();
        this.renderReasons();
      };
    });
    q('button[data-jcancel]').forEach((el: any) => {
      el.onclick = () => {
        this.jDraft = null;
        this.renderReasons();
      };
    });
    q('button[data-jadd]').forEach((el: any) => {
      el.onclick = () => {
        read();
        this.jDraft?.legs.push({ account: '', head: 'ALL', dr: 0, cr: 0, block: 'other', existing: true });
        this.renderReasons();
      };
    });
    q('button[data-jdel]').forEach((el: any) => {
      el.onclick = () => {
        read();
        this.jDraft?.legs.splice(+el.dataset.jdel, 1);
        this.renderReasons();
      };
    });
    // an account of the books: take its tax head and the balance it moves from the account's type
    q('input[data-l="account"]').forEach((el: any) => {
      el.onchange = () => {
        read();
        const tr = el.closest('tr') as HTMLElement,
          l = this.jDraft?.legs[+tr.dataset.leg!],
          m = l && this.inp?.accMap[l.account];
        if (l && m) {
          if (m.head) l.head = m.head as HeadK;
          l.block = blockOfType(m.type) || 'other';
        }
        this.renderReasons();
      };
    });
    q('.jedit input[type="number"]').forEach((el: any) => {
      el.oninput = () => {
        read();
        const [td, tc] = [
          r2(this.jDraft!.legs.reduce((s, l) => s + l.dr, 0)),
          r2(this.jDraft!.legs.reduce((s, l) => s + l.cr, 0)),
        ];
        $('jTd').textContent = fmt(td);
        $('jTc').textContent = fmt(tc);
        $('jTx').textContent = Math.abs(td - tc) > 0.5 ? 'Debit and credit differ' : '';
        $('jTx').className = Math.abs(td - tc) > 0.5 ? 'neg' : '';
      };
    });
    const fail = (m: string) => alertBox(ed()!, m);
    q('button[data-jsave]').forEach((el: any) => {
      el.onclick = () => {
        read();
        const d = this.jDraft;
        if (!d) return;
        const legs = d.legs.filter(l => l.account || l.dr || l.cr);
        if (!d.date) return fail('Pick the date of the entry.');
        if (d.id === 'new' && !d.title.trim()) return fail('Give the entry a title.');
        if (legs.length < 2) return fail('An entry needs at least two lines.');
        if (legs.some(l => !l.account)) return fail('Every line needs an account.');
        if (legs.some(l => l.dr > 0 === l.cr > 0)) return fail('Each line is either a debit or a credit: fill one of the two.');
        const dr = r2(legs.reduce((s, l) => s + l.dr, 0)),
          cr = r2(legs.reduce((s, l) => s + l.cr, 0));
        if (Math.abs(dr - cr) > 0.5) return fail(`Debit ${fmt(dr)} and credit ${fmt(cr)} differ: the entry must balance.`);
        if (!d.remark.trim()) {
          (ed()!.querySelector('[data-j="remark"]') as any).focus();
          return fail('A remark is needed: say why you changed or added this entry.');
        }
        const jed = this.st.jed,
          cur = y.journals.find(j => j.id === d.id);
        if (d.id === 'new') {
          const n = Math.max(0, ...jed.manual.map(m => +m.id.slice(1) || 0)) + 1;
          jed.manual.push({
            id: `M${n}`,
            date: d.date,
            title: d.title.trim(),
            narration: d.narration,
            legs,
            remark: d.remark.trim(),
          });
          this.log('Journal added', `M${n} ${d.title.trim()}`, '-', this.jDesc(legs), d.remark.trim());
        } else if (cur?.origin === 'manual') {
          const m = jed.manual.find(x => x.id === d.id)!;
          const before = this.jDesc(m.legs);
          Object.assign(m, { date: d.date, narration: d.narration, legs, remark: d.remark.trim() });
          this.log('Journal changed', `${m.id} ${m.title}`, before, this.jDesc(legs), d.remark.trim());
        } else if (cur) {
          const auto = cur.auto || cur.legs;
          jed.edits[d.id] = { date: d.date, narration: d.narration, legs, remark: d.remark.trim(), base: legSig(auto) };
          this.log('Journal changed', `${cur.no} ${cur.title}`, this.jDesc(cur.legs), this.jDesc(legs), d.remark.trim());
        }
        this.jDraft = null;
        this.refresh();
      };
    });
    q('button[data-jrm]').forEach((el: any) => {
      el.onclick = () => {
        read();
        const d = this.jDraft,
          cur = d && y.journals.find(j => j.id === d.id);
        if (!d || !cur) return;
        if (!d.remark.trim()) {
          (ed()!.querySelector('[data-j="remark"]') as any).focus();
          return fail('A remark is needed: say why this entry is not needed.');
        }
        if (cur.origin === 'manual') this.st.jed.manual = this.st.jed.manual.filter(m => m.id !== cur.id);
        else
          this.st.jed.edits[cur.id] = {
            date: cur.date,
            narration: cur.narration,
            legs: (cur.auto || cur.legs).map(l => ({ ...l })),
            remark: d.remark.trim(),
            base: legSig(cur.auto || cur.legs),
            removed: true,
          };
        this.log('Journal removed', `${cur.no} ${cur.title}`, this.jDesc(cur.legs), '-', d.remark.trim());
        this.jDraft = null;
        this.refresh();
      };
    });
    q('button[data-jreset]').forEach((el: any) => {
      el.onclick = () => {
        const id = el.dataset.jreset,
          cur = y.journals.find(j => j.id === id);
        delete this.st.jed.edits[id];
        this.log(
          'Journal edit undone',
          `${cur?.no || id} ${cur?.title || ''}`,
          cur ? this.jDesc(cur.legs) : '-',
          'suggested by the tool',
          'Undone in the Loader',
        );
        if (this.jDraft?.id === id) this.jDraft = null;
        this.refresh();
      };
    });
    q('button[data-jrestore]').forEach((el: any) => {
      el.onclick = () => {
        const id = el.dataset.jrestore;
        delete this.st.jed.edits[id];
        this.log('Journal brought back', id, 'removed by you', 'suggested by the tool', 'Undone in the Loader');
        this.refresh();
      };
    });
  }
  private endDate() {
    const [yy, mm] = this.inp!.to.split('-').map(Number);
    return `${String(new Date(Date.UTC(yy, mm, 0)).getUTCDate()).padStart(2, '0')}-${String(mm).padStart(2, '0')}-${yy}`;
  }

  // ---------- 6. checks
  private renderChecks() {
    const r = this.res;
    if (!r) {
      $('flChecks').innerHTML = '<p class="muted">Load at least two portal ledgers.</p>';
      return;
    }
    const bad = r.checks.filter(c => !c.ok),
      ok = r.checks.length - bad.length;
    const rows = [...bad, ...r.checks.filter(c => c.ok)]
      .slice(0, 400)
      .map(
        c =>
          `<tr><td>${esc(c.area)}</td><td>${ymLabel(c.period)}</td><td>${esc(c.head)}</td><td class="r">${fmt(c.a)}</td><td class="r">${fmt(c.b)}</td><td class="r ${c.ok ? '' : 'neg'}">${fmt(c.diff)}</td><td>${c.ok ? '<span class="ok-text">OK</span>' : '<span class="warn-error">Check</span>'}${c.note ? `<div class="muted" style="font-size:11.5px">${esc(c.note)}</div>` : ''}</td></tr>`,
      )
      .join('');
    $('flChecks').innerHTML =
      `${r.warns.length ? `<ul class="warns" style="margin:0 0 12px">${r.warns.map(w => `<li class="warn-${w.level}">${esc(w.msg)}</li>`).join('')}</ul>` : ''}
      ${
        r.checks.length
          ? `<p class="${bad.length ? 'warn-warn' : 'ok-text'}" style="margin:0 0 8px">${ok} of ${r.checks.length} checks agree${bad.length ? `; ${bad.length} to look at` : ''}.</p>
      <div class="tablewrap" style="max-height:480px;overflow:auto"><table class="fl"><tr><th>Check</th><th>Return period</th><th>Head</th><th class="r">A</th><th class="r">B</th><th class="r">A − B</th><th></th></tr>${rows}</table></div>
      <p class="muted" style="margin:8px 0 0">A and B: cash ledger debits vs liability paid in cash; credit ledger debits vs liability paid by ITC; credit ledger ITC vs GSTR-3B 4A − 4B; liability register vs GSTR-3B 6.1 (where the 3B PDFs are loaded).</p>`
          : '<p class="muted">No cross-checks yet: they need two of the portal ledgers, or a portal ledger and GSTR-3B PDFs.</p>'
      }`;
  }

  // ---------- 7. workbook
  private build() {
    return withProgress('Building the workbook…', () => this.buildInner());
  }
  private async buildInner() {
    const r = this.res,
      c = this.ctx();
    if (!r || !this.inp || !this.year) return;
    $('flStatus').textContent = 'Building…';
    try {
      this.save();
      const book = await flowWorkbook(r, {
        gstin: c.gstin,
        legalName: c.legal,
        fy: c.fy,
        from: this.inp.from,
        to: this.inp.to,
        builtAt: nowTxt(),
        audit: this.st.audit,
        notes: collectNotes('flow', c.gstin, c.fy),
        year: this.year,
        itc: this.itc,
        links: this.links,
        tie: this.tie,
        settings: c.settings ? describe('flow', c.settings()) : undefined,
        files: c.files
          .filter(f => ['Portal ledger', 'Books ledger', 'GSTR-3B'].includes(f.kind))
          .map(f => ({ name: f.name, kind: f.kind, note: f.note || '' })),
      });
      const bytes = await addStateSheets(book, packState('flow', c.gstin, c.fy, nowTxt()));
      const full = this.inp.from === monthsOf(c.fy)[0] && this.inp.to === monthsOf(c.fy)[11];
      const name = `GST_Flow_${c.gstin || 'client'}_${c.fy}${full ? '' : `_${ymLabel(this.inp.from)}_to_${ymLabel(this.inp.to)}`}.xlsx`;
      rememberWorkbook('flow', c.gstin, c.fy, name, bytes);
      const url = URL.createObjectURL(
        new Blob([bytes as any], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      const unx = this.year.closing.flatMap(x => x.lines).filter(l => l.kind === 'unexplained').length;
      $('flResult').innerHTML =
        `<p><b>Downloaded ${esc(name)}</b> · <a href="${url}" download="${esc(name)}">download again</a>.</p>
        <p class="muted">Year_Compare, the flow sheets and Closing are formulas over Books_Lines, Portal_Lines and Balances. ${this.year.journals.length} suggested journal(s)${unx ? `, ${unx} closing line(s) not explained` : ''}. ${this.st.audit.length} change(s) of yours in Audit.</p>`;
      $('flStatus').textContent = '';
    } catch (e: any) {
      $('flStatus').innerHTML = `<span class="warn-error">${esc(e.message)}</span>`;
    }
  }
}

const recTxt = (e: BEntry) =>
  `${e.line.file} row ${e.line.row} · ${e.line.date} · ${e.line.vchType} ${e.line.vchNo} · ${e.line.account}`;
const describeOv = (o?: LineOverride) =>
  o ? [o.bucket && bucketLabel(o.bucket), o.head, o.period && ymLabel(o.period)].filter(Boolean).join(' · ') : '-';
function alertBox(el: HTMLElement, msg: string) {
  let p = el.querySelector('.flmsg') as HTMLElement | null;
  if (!p) {
    p = document.createElement('p');
    p.className = 'flmsg warn-error';
    p.style.margin = '6px 0 0';
    el.appendChild(p);
  }
  p.textContent = msg;
}
