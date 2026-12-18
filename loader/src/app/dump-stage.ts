// The "Ledger dump" stage: one step, shared by Input Reco, GST ledger flow and Revenue reco, where the books dump
// (Tally / Zoho GL) is set up: file layout, ledger roles, voucher types, and what the dump became.
// Sub-tabs A–D here; the choices are the same saved ones the old panels used (glshared), so a change here changes all tabs.
import { esc, inr, r2 } from '../lib/util';
import type { InFile } from '../engine/annual/build';
import { readTable } from '../engine/parse/register';
import {
  MANUAL_FIELDS,
  layoutOf,
  manualLayoutOf,
  parseBooks,
  type ManualField,
  type ManualLayout,
} from '../engine/parse/flowbooks';
import { glApi, glVm } from '../engine/books/glshared';
import type { RevClass } from '../engine/books/revledgers';
import { ACC_TYPE_LABEL, HEADS, HEAD_LABEL, type AccHead, type AccType } from '../engine/ledgers/types';
import { blockOfType } from '../engine/ledgers/engine';
import { mountGlControl } from './glctl-ui';

type CellRow = (string | number | boolean | Date | null | undefined)[];
const txt = (v: unknown) => (v == null ? '' : String(v).trim());

export interface DumpDeps {
  files: () => InFile[];
  fy: () => string;
  gstin: () => string;
  /** the revenue tab's own ledger classes, when it is the open tab */
  cls: () => Record<string, RevClass> | undefined;
  /** the open tab: Revenue reco lists customers where the others list suppliers */
  tab: () => string;
  /** the books' GST accounts with their type and head, and the functions that change them (the flow tab keeps and logs them) */
  accounts: () => {
    name: string;
    lines: number;
    dr: number;
    cr: number;
    type: AccType;
    head: AccHead | '';
    confirmed?: boolean;
    /** a mixed account: the tool does not know whether it is input or output tax (text shows the counts) */
    unsure?: string;
  }[];
  setAccount: (name: string, patch: { type?: AccType; head?: AccHead | '' }) => void;
  confirmAccounts: (names: string[]) => void;
  /** mark suppliers unregistered by name (or clear), and read the mark of one: the same tags as Input Reco's supplier list */
  setUrd: (names: string[], mode: 'URD' | 'URDN' | '') => void;
  urdOf: (name: string) => string;
  /** the dump was read again or a choice was saved: refresh the tabs that use it */
  changed: () => void;
}

type Sub = 'file' | 'ledgers' | 'acc' | 'types' | 'sum' | 'sup' | 'reg';
const SUBS: [Sub, string][] = [
  ['file', 'A · File & layout'],
  ['ledgers', 'B · Ledgers & roles'],
  ['acc', 'C · GST accounts'],
  ['types', 'D · Voucher types'],
  ['sum', 'E · Summary'],
  ['sup', 'F · Suppliers found'],
  ['reg', 'G · Registers'],
];

export class DumpStage {
  private sub: Sub = 'file';
  private mode: 'purchase' | 'sales' | 'gst' = 'purchase';
  private lastTab = '';
  // column mapper state (one file at a time)
  private mapOpen = '';
  private mapRows: CellRow[] = [];
  private mapHead = 0;
  private mapCol: Partial<Record<ManualField, number>> = {};
  private mapErr = '';
  constructor(
    private host: HTMLElement,
    private d: DumpDeps,
  ) {}

  private dumps() {
    return this.d.files().filter(f => f.kind === 'Books ledger' && f.books);
  }
  /** is there a dump (a GL / voucher dump, not only single ledger exports)? */
  hasDump() {
    return this.dumps().some(f => f.books!.format !== 'ledger');
  }

  render() {
    if (this.sub !== 'reg' && this.mode === 'gst') this.mode = 'purchase';
    const dumps = this.dumps();
    const sales = this.d.tab() === 'revenue';
    // each tab opens on its own side: Revenue reco on sales, the others on purchases
    if (this.lastTab !== this.d.tab()) {
      this.lastTab = this.d.tab();
      this.mode = sales ? 'sales' : 'purchase';
    }
    const tab = (s: Sub, l: string) =>
      `<button type="button" class="${s === this.sub ? 'on' : ''}" data-sub="${s}">${s === 'sup' && sales ? 'F · Customers found' : l}</button>`;
    let body = '';
    if (!dumps.length)
      body = '<p class="muted">No ledger dump loaded. Add the Tally or Zoho GL dump under Add files, then come back here.</p>';
    else if (this.sub === 'file') body = this.fileHtml(dumps);
    else if (this.sub === 'sup') body = sales ? this.customersHtml() : this.suppliersHtml();
    else if (this.sub === 'acc') body = this.accountsHtml();
    else body = '<div id="dumpGl"></div>';
    this.host.innerHTML = `<div class="dump-sub" role="tablist">${SUBS.map(([s, l]) => tab(s, l)).join('')}</div>
      ${this.sub !== 'file' && this.sub !== 'sup' && this.sub !== 'acc' && dumps.length ? this.modeHtml() : ''}<div class="dump-body">${body}</div>`;
    this.host.querySelectorAll<HTMLElement>('button[data-sub]').forEach(b =>
      b.addEventListener('click', () => {
        this.sub = b.dataset.sub as Sub;
        this.render();
      }),
    );
    this.host.querySelectorAll<HTMLElement>('button[data-mode]').forEach(b =>
      b.addEventListener('click', () => {
        this.mode = b.dataset.mode as 'purchase' | 'sales' | 'gst';
        this.render();
      }),
    );
    if (!dumps.length) return;
    if (this.sub === 'file') this.bindFile();
    else if (this.sub === 'acc') this.bindAccounts();
    else if (this.sub !== 'sup') this.mountGl();
    else if (!sales)
      this.host
        .querySelectorAll<HTMLSelectElement>('select[data-urd]')
        .forEach(el => (el.onchange = () => this.d.setUrd([el.dataset.urd!], el.value as 'URD' | 'URDN' | '')));
  }

  private modeHtml() {
    const b = (m: string, l: string) =>
      `<button type="button" class="${this.mode === m ? 'on' : ''}" data-mode="${m}">${l}</button>`;
    return `<div class="dump-mode"><span class="muted">Show it for</span> ${b('purchase', 'Purchases (Input Reco)')}${b('sales', 'Sales (Revenue reco)')}${this.sub === 'reg' ? b('gst', 'GST ledger') : ''}<span class="muted">The roles and types are one set-up: a change applies to both.</span></div>`;
  }

  private mountGl() {
    const host = this.host.querySelector('#dumpGl') as HTMLElement | null;
    if (!host) return;
    const src = {
      gstin: this.d.gstin(),
      fy: this.d.fy(),
      books: this.dumps().map(f => f.books!),
      master: this.d.files().flatMap(f => f.master ?? []),
    };
    const gst = this.sub === 'reg' && this.mode === 'gst';
    const only =
      this.sub === 'ledgers' ? 'ledgers' : this.sub === 'types' ? 'types' : gst ? 'gst' : this.sub === 'reg' ? 'reg' : 'sum';
    mountGlControl(
      host,
      `stage-${this.mode}`,
      glVm(src, this.mode === 'sales' ? 'sales' : 'purchase', this.mode === 'sales' ? { cls: this.d.cls() } : {}),
      glApi(src, () => this.d.changed()),
      only,
    );
  }

  // ---------------------------------------------------------------- C: GST accounts (type and tax head of each books GST account)
  private accountsHtml() {
    const rows = this.d.accounts();
    const unconf = rows.filter(a => !a.confirmed && a.type !== 'ignore' && !a.unsure);
    const unsure = rows.filter(a => !a.confirmed && a.type !== 'ignore' && a.unsure);
    const fmt = (v: number) => (v ? inr(v) : '–');
    const opt = (v: string, l: string, cur: string) =>
      `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
    const body = rows
      .map(a => {
        const needHead = (a.type === 'input' || a.type === 'output' || a.type === 'rcm_payable') && !a.head;
        return `<tr><td><b>${esc(a.name)}</b></td><td class="r">${a.lines}</td><td class="r">${fmt(a.dr)}</td><td class="r">${fmt(a.cr)}</td>
        <td><select data-acct="${esc(a.name)}">${(Object.keys(ACC_TYPE_LABEL) as AccType[]).map(t => opt(t, ACC_TYPE_LABEL[t], a.type)).join('')}</select></td>
        <td><select data-acch="${esc(a.name)}" ${a.type === 'ignore' ? 'disabled' : ''}>${opt('', '— pick —', a.head)}${HEADS.map(h => opt(h, `${h} (${HEAD_LABEL[h]})`, a.head)).join('')}${opt('ALL', 'Not split by head', a.head)}</select>${needHead ? '<div class="warn-error" style="font-size:12px">pick the tax head</div>' : ''}</td>
        <td>${a.type === 'ignore' ? '<span class="pill grey">Not GST</span>' : a.confirmed ? '<span class="pill ok">Confirmed</span>' : a.unsure ? `<span class="pill bad">Not sure</span><div class="muted" style="font-size:12px">${esc(a.unsure)}. Pick what it is.</div>` : '<span class="pill warn">Suggested</span>'}</td></tr>`;
      })
      .join('');
    return `<p class="muted">What each GST account of the books is (input tax, output tax, cash, interest…) and its tax head. The tool suggests them from the names; change any that is wrong. Rate-wise ledgers (Output CGST 6%, 9%) are added up under their tax head. This is the same set-up GST ledger flow uses.</p>
      <p>${unconf.length ? `<b>${unconf.length}</b> account(s) are still only suggested. <button type="button" class="small" data-accall>Confirm all ${unconf.length} as shown</button>` : unsure.length ? '' : 'All accounts confirmed.'}${unsure.length ? ` <b>${unsure.length}</b> account(s) are used both ways (debited on purchases, credited on sales): say for each whether it is input or output tax. "Confirm all" leaves them out.` : ''}</p>
      <div class="tablewrap"><table class="fl"><tr><th>Account</th><th class="r">Lines</th><th class="r">Debit</th><th class="r">Credit</th><th>What it is</th><th>Tax head</th><th></th></tr>${body || '<tr><td colspan="7" class="muted">No GST accounts found in the books.</td></tr>'}</table></div>`;
  }
  private bindAccounts() {
    const act = (fn: () => void) => {
      fn();
      this.d.changed();
    };
    this.host.querySelectorAll<HTMLSelectElement>('select[data-acct]').forEach(
      el =>
        (el.onchange = () =>
          act(() => {
            const cur = this.d.accounts().find(a => a.name === el.dataset.acct);
            const t = el.value as AccType;
            // a cash, fee or interest account is not split by head; a tax account keeps (or guesses) one
            const head = cur?.head || (blockOfType(t) === 'cash' || blockOfType(t) === 'fee' ? 'ALL' : '');
            this.d.setAccount(el.dataset.acct!, { type: t, head });
          })),
    );
    this.host
      .querySelectorAll<HTMLSelectElement>('select[data-acch]')
      .forEach(el => (el.onchange = () => act(() => this.d.setAccount(el.dataset.acch!, { head: el.value as AccHead | '' }))));
    this.host.querySelector<HTMLElement>('button[data-accall]')?.addEventListener('click', () =>
      act(() =>
        this.d.confirmAccounts(
          this.d
            .accounts()
            .filter(a => !a.confirmed && a.type !== 'ignore' && !a.unsure)
            .map(a => a.name),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- F on Revenue reco: customers found in the dump
  private customersHtml() {
    const src = {
      gstin: this.d.gstin(),
      fy: this.d.fy(),
      books: this.dumps().map(f => f.books!),
      master: this.d.files().flatMap(f => f.master ?? []),
    };
    const vm = glVm(src, 'sales', { cls: this.d.cls() });
    const gst = new Map(src.master.map(m => [m.name, m.gstin || '']));
    const by = new Map<string, { n: number; tax: number; taxable: number; gstin: string }>();
    for (const v of vm.vouchers.filter(v => ['invoice', 'review', 'credit'].includes(v.outcome) && v.party)) {
      const r = by.get(v.party) ?? { n: 0, tax: 0, taxable: 0, gstin: gst.get(v.party) || '' };
      r.n++;
      r.tax += v.tax;
      r.taxable += v.taxable;
      by.set(v.party, r);
    }
    const rows = [...by.entries()]
      .sort((a, b) => Math.abs(b[1].taxable) - Math.abs(a[1].taxable))
      .map(
        ([n, r]) =>
          `<tr><td>${esc(n)}</td><td class="r">${r.n}</td><td class="r">${inr(r2(r.taxable))}</td><td class="r">${inr(r2(r.tax))}</td><td>${r.gstin ? esc(r.gstin) : '<span class="pill warn">none (counted as B2C)</span>'}</td></tr>`,
      )
      .join('');
    const noGstin = [...by.values()].filter(r => !r.gstin).length;
    return `<p class="muted">Every customer on a sales voucher built from the dump. A customer without a GSTIN is treated as unregistered (B2C); add the ledger master to give customers their GSTIN. Customers' names are confirmed on the Books step of Revenue reco.</p>
      <p><b>${by.size}</b> customers on sales invoices and credit notes · <b>${noGstin}</b> without a GSTIN</p>
      <div class="tablewrap"><table class="fl"><tr><th>Customer (books)</th><th class="r">Documents</th><th class="r">Taxable value</th><th class="r">GST</th><th>GSTIN</th></tr>${rows || '<tr><td colspan="5" class="muted">No sales found in the dump: no voucher with output GST or a revenue ledger.</td></tr>'}</table></div>`;
  }

  // ---------------------------------------------------------------- E: suppliers found in the dump
  private suppliersHtml() {
    const src = {
      gstin: this.d.gstin(),
      fy: this.d.fy(),
      books: this.dumps().map(f => f.books!),
      master: this.d.files().flatMap(f => f.master ?? []),
    };
    const vm = glVm(src, 'purchase');
    const gst = new Map(src.master.map(m => [m.name, m.gstin || '']));
    const by = new Map<string, { n: number; tax: number; gstin: string }>();
    for (const v of vm.vouchers.filter(v => ['invoice', 'review', 'debit'].includes(v.outcome) && v.party)) {
      const r = by.get(v.party) ?? { n: 0, tax: 0, gstin: gst.get(v.party) || '' };
      r.n++;
      r.tax += v.tax;
      by.set(v.party, r);
    }
    const asSupplier = vm.ledgers.filter(l => l.role === 'supplier' && !by.has(l.name));
    const rows = [...by.entries()]
      .sort((a, b) => Number(!!a[1].gstin) - Number(!!b[1].gstin) || Math.abs(b[1].tax) - Math.abs(a[1].tax))
      .map(
        ([n, r]) =>
          `<tr><td>${esc(n)}</td><td class="r">${r.n}</td><td class="r">${inr(r2(r.tax))}</td><td>${r.gstin ? esc(r.gstin) : '<span class="pill warn">none</span>'}</td><td>${
            r.gstin
              ? '<span class="muted">registered</span>'
              : `<select class="small" data-urd="${esc(n)}">${[
                  ['', 'Decide later (match to 2B by name)'],
                  ['URD', 'Unregistered (reverse charge applies)'],
                  ['URDN', 'Unregistered (no reverse charge, no ITC)'],
                ]
                  .map(([v, l]) => `<option value="${v}" ${this.d.urdOf(n) === v ? 'selected' : ''}>${l}</option>`)
                  .join('')}</select>`
          }</td></tr>`,
      )
      .join('');
    const noGstin = [...by.values()].filter(r => !r.gstin).length;
    return `<p class="muted">Every party on a voucher with input GST, and every ledger you marked as a supplier. The ones without a GSTIN are matched to 2B by name. Mark an unregistered supplier here, or later on the supplier list of Input Reco: it is the same tag.</p>
      <p><b>${by.size}</b> suppliers on invoices · <b>${noGstin}</b> without a GSTIN${asSupplier.length ? ` · <b>${asSupplier.length}</b> more ledgers marked as supplier with no invoice` : ''}</p>
      <div class="tablewrap"><table class="fl"><tr><th>Supplier (books)</th><th class="r">Documents</th><th class="r">GST</th><th>GSTIN</th><th>Registration</th></tr>${rows || '<tr><td colspan="5" class="muted">No suppliers found: no voucher with input GST.</td></tr>'}</table></div>`;
  }

  // ---------------------------------------------------------------- A: file and layout
  private fileHtml(dumps: InFile[]) {
    const fmt = (f: InFile) =>
      f.books!.format === 'tally-dump'
        ? 'Tally voucher dump'
        : f.books!.format === 'zoho-gl'
          ? 'Zoho detailed general ledger'
          : `single ledger ${esc(f.books!.ledger)}`;
    const rows = dumps
      .map(
        f =>
          `<tr><td><b>${esc(f.name)}</b></td><td>${fmt(f)}</td><td class="r">${f.books!.lines.length}</td><td>${f.bookLayout ? '<span class="pill ok">mapped by you</span>' : '<span class="pill ok">read automatically</span>'}${f.books!.problems.map(p => ` <span class="pill warn">${esc(p)}</span>`).join('')}</td><td><button type="button" class="small" data-map="${esc(f.name)}">${f.bookLayout ? 'Change columns' : 'Check columns'}</button></td></tr>`,
      )
      .join('');
    const master = this.d.files().filter(f => f.master?.length);
    return `<p class="muted">The dump is read automatically. If a heading row or column is wrong, open the file here and tell the tool where the data starts and what each column is.</p>
      <div class="tablewrap"><table class="fl"><tr><th>File</th><th>Read as</th><th class="r">Lines</th><th>Layout</th><th></th></tr>${rows}</table></div>
      ${master.length ? `<p class="muted">Ledger master: ${master.map(f => `${esc(f.name)} (${f.master!.length} ledgers)`).join(', ')}.</p>` : '<p class="muted">No ledger master added: ledgers have no GSTIN or group, so suppliers are matched to 2B by name.</p>'}
      <div id="dumpMap">${this.mapperHtml()}</div>`;
  }

  private seed(f: InFile, rows: unknown[][]) {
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

  private mapperHtml(): string {
    const f = this.d.files().find(x => x.name === this.mapOpen);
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
          `<tr><td>${esc(label[k] ?? k)}${k === 'date' || k === 'account' ? ' <span class="muted">(needed)</span>' : ''}</td><td><select data-mapcol="${k}">${colOpts(this.mapCol[k])}</select></td></tr>`,
      )
      .join('');
    return `<div class="dump-map"><b>Columns of ${esc(f.name)}</b> <span class="muted">Pick the heading row, then the column of each field. Needed: date, ledger name, and debit and credit (or one amount column).</span>
      <div style="margin:8px 0"><label>Heading row <select data-maphead>${rowOpts}</select></label></div>
      <div class="tablewrap"><table class="fl"><tr><th>Field</th><th>Column in this file</th></tr>${fields}</table></div>
      <div style="margin-top:10px"><button type="button" class="small" data-mapapply ${ok ? '' : 'disabled'}>Read the file with these columns</button> <button type="button" class="small ghost" data-mapreset>Back to automatic</button> <button type="button" class="link" data-mapcancel>cancel</button>
      ${ok ? '' : '<span class="warn-warn"> Pick date, ledger name, and debit and credit (or amount).</span>'}${this.mapErr ? `<div class="warn-error">${esc(this.mapErr)}</div>` : ''}</div></div>`;
  }

  private bindFile() {
    const box = this.host;
    box.querySelectorAll<HTMLElement>('button[data-map]').forEach(
      el =>
        (el.onclick = async () => {
          const f = this.d.files().find(x => x.name === el.dataset.map);
          if (!f?.bytes) return;
          this.seed(f, (await readTable(f.name, f.bytes))[0]?.rows ?? []);
          this.render();
        }),
    );
    const m = box.querySelector('.dump-map');
    if (!m) return;
    (m.querySelector('select[data-maphead]') as HTMLSelectElement).onchange = e => {
      this.mapHead = Number((e.target as HTMLSelectElement).value);
      this.mapCol = {};
      this.render();
    };
    m.querySelectorAll<HTMLSelectElement>('select[data-mapcol]').forEach(
      el =>
        (el.onchange = () => {
          if (el.value === '') delete this.mapCol[el.dataset.mapcol as ManualField];
          else this.mapCol[el.dataset.mapcol as ManualField] = Number(el.value);
          this.render();
        }),
    );
    (m.querySelector('button[data-mapcancel]') as HTMLButtonElement).onclick = () => {
      this.mapOpen = '';
      this.render();
    };
    (m.querySelector('button[data-mapreset]') as HTMLButtonElement).onclick = () => {
      const f = this.d.files().find(x => x.name === this.mapOpen);
      if (f) {
        delete f.bookLayout;
        try {
          f.books = parseBooks(f.name, this.mapRows);
        } catch (e) {
          this.mapErr = e instanceof Error ? e.message : String(e);
        }
      }
      if (!this.mapErr) this.mapOpen = '';
      this.render();
      this.d.changed();
    };
    (m.querySelector('button[data-mapapply]') as HTMLButtonElement).onclick = () => {
      const f = this.d.files().find(x => x.name === this.mapOpen);
      const layout: ManualLayout = { header: this.mapHead, col: { ...this.mapCol } };
      if (!f || !manualLayoutOf(layout)) return;
      try {
        f.books = parseBooks(f.name, this.mapRows, f.books?.format === 'ledger' ? f.books.ledger : undefined, layout);
        f.bookLayout = layout;
        f.note = `Columns mapped by you · ${f.books.lines.length} lines`;
        this.mapOpen = '';
        this.mapErr = '';
        this.render();
        this.d.changed();
      } catch (e) {
        this.mapErr = e instanceof Error ? e.message : String(e);
        this.render();
      }
    };
  }
}
