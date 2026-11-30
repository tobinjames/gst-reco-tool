// The Filing tab: puts the filing modules on screen (workbook, sales, check and JSON, sign-off, save). This shell holds the
// ClientStore in memory, calls the modules and draws their results; the rules live in the modules, not here.
// Files directly in filing/ are the shell: the import-boundary test lets them use every module.
import { detectHeader, guessMappingFull, pickRegister, readTable, SALES_FIELDS, Mapping, colsOf, isMapped } from '../register';
import { esc, inr } from '../util';
import { ExcelStore, Row, SchemaError, SECTION_CODES, gstinOk, stateOk, STATES, recordStep, SignOffError } from './common';
import { generateGstr1, markPrepared, GenerateResult } from './gstr1';
import {
  buildSalesPack,
  clientConfirmation,
  recordClientConfirmed,
  recordPack,
  rs,
  SalesPack,
  Variant,
  ConfirmHow,
} from './clientpack';
import { LOADER_VERSION } from '../version';
import {
  applySales,
  manualRows,
  planSales,
  salesFromRegister,
  SalesPlan,
  validateSales,
  blocking,
  Issue,
  ManualInvoice,
} from './sales';

const $ = (id: string) => document.getElementById(id) as any;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const todayIso = () => new Date().toISOString().slice(0, 10);
const fyLabel = (iso: string) => {
  const y = +iso.slice(0, 4),
    m = +iso.slice(5, 7);
  const s = m >= 4 ? y : y - 1;
  return `${s}-${String(s + 1).slice(2)}`;
};
const fmtP = (p: string) => (p.length === 6 ? `${p.slice(0, 2)}/${p.slice(2)}` : p);
const download = (name: string, data: BlobPart, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
const getWho = () => {
  try {
    return localStorage.getItem('jjwho') || '';
  } catch {
    return '';
  }
};
const setWho = (v: string) => {
  try {
    localStorage.setItem('jjwho', v);
  } catch {
    /* ignore */
  }
};

export interface FilingHooks {
  /** the workbook has changes that are not downloaded yet (or none) */
  onDirty: (dirty: boolean) => void;
  goTo: (stepId: string) => void;
}

export class FilingTab {
  private store: ExcelStore | null = null;
  private warnings: string[] = [];
  private period = '';
  private dirty = false;
  private msg: Record<string, string> = {};
  private upload: { name: string; rows: Row[]; plan: SalesPlan; issues: Issue[]; extras: string[]; stats: any } | null = null;
  private pickMap: { name: string; rows: any[][]; header: number; map: Mapping } | null = null;
  private gen: GenerateResult | null = null;
  private manualIssues: Issue[] = [];
  private closing = false;
  private pack: { period: string; pack: SalesPack; recorded: boolean } | null = null;
  private packVariant: Variant | '' = '';

  constructor(private h: FilingHooks) {}

  private touch() {
    this.dirty = true;
    this.h.onDirty(true);
  }
  private say(card: string, html: string) {
    this.msg[card] = html;
  }
  private get gstin() {
    return this.store?.client('GSTIN') ?? '';
  }
  private get freq() {
    return (this.store?.client('Filing Frequency') === 'QRMP' ? 'QRMP' : 'Monthly') as 'Monthly' | 'QRMP';
  }
  private fail(card: string, e: any) {
    this.say(card, `<p class="warn-error">${esc(e?.message ?? String(e))}</p>`);
  }
  /** the line of status text of a card */
  private msgOf = (card: string) => this.msg[card] ?? '';

  /** a file dropped anywhere on the page while this tab is open: a workbook when none is open, else a sales register */
  async dropped(file: File) {
    if (!this.store) {
      await this.openWorkbook(file);
      this.h.goTo('client');
    } else {
      await this.readRegister(file);
      this.h.goTo('sales');
    }
  }

  /** the status line of the Check step of the wizard */
  summary(): { level: 'ok' | 'warn' | 'bad'; text: string } | null {
    if (!this.gen) return null;
    const blocks = this.gen.check.issues.filter(i => i.level === 'block').length;
    const warns = this.gen.check.issues.length - blocks;
    if (blocks) return { level: 'bad', text: `${blocks} problem(s) stop the JSON for ${fmtP(this.period)}.` };
    return warns
      ? { level: 'warn', text: `${warns} point(s) to look at before filing.` }
      : { level: 'ok', text: 'Ready: no problems found.' };
  }

  refresh() {
    if (!$('fiClient')) return;
    this.drawClient();
    this.drawSales();
    this.drawJson();
    this.drawPack();
    this.drawSign();
    this.drawSave();
  }

  // ------------------------------------------------------------------ 1. client workbook
  private needStore(card: string): boolean {
    if (this.store) return false;
    $(card).innerHTML = `<p class="muted">Open or start the client's workbook first (step 1).</p>`;
    return true;
  }
  private async openWorkbook(file: File) {
    try {
      const { store, warnings } = await ExcelStore.open(new Uint8Array(await file.arrayBuffer()));
      this.store = store;
      this.warnings = warnings;
      this.dirty = false;
      this.h.onDirty(false);
      this.gen = null;
      this.upload = null;
      const periods = await store.listPeriods();
      this.period = periods[periods.length - 1] ?? this.defaultPeriod();
      this.say('client', `<p class="ok">Opened ${esc(file.name)}.</p>`);
    } catch (e: any) {
      this.fail('client', e instanceof SchemaError ? e : new Error('This file could not be opened: ' + e.message));
    }
    this.refresh();
  }
  private defaultPeriod() {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 1); // last month: the one being filed
    return `${String(d.getUTCMonth() + 1).padStart(2, '0')}${d.getUTCFullYear()}`;
  }
  private drawClient() {
    const box = $('fiClient');
    const s = this.store;
    if (!s) {
      const today = todayIso();
      box.innerHTML = `<div class="grid2">
        <div><h3>Open an existing workbook</h3><p class="muted">The file you saved from this tab last time (Filing_&lt;GSTIN&gt;.xlsx). Every month adds to it.</p>
          <input type="file" id="fiOpen" accept=".xlsx"></div>
        <div><h3>Start a new client</h3>
          <label>GSTIN <input id="fiNewGstin" maxlength="15" placeholder="32AAAAA0000A1Z5" style="text-transform:uppercase"></label>
          <label>Legal name <input id="fiNewName"></label>
          <label>Return filing <select id="fiNewFreq"><option>Monthly</option><option value="QRMP">Quarterly (QRMP)</option></select></label>
          <label>Financial year starting <input id="fiNewFy" value="${fyLabel(today).slice(0, 4)}-04-01" size="10"></label>
          <button id="fiCreate">Create workbook</button></div></div>${this.msgOf('client')}`;
      $('fiOpen').onchange = (e: any) => e.target.files[0] && this.openWorkbook(e.target.files[0]);
      $('fiCreate').onclick = () => {
        const g = $('fiNewGstin').value.trim().toUpperCase(),
          name = $('fiNewName').value.trim();
        if (!gstinOk(g))
          return (
            this.fail(
              'client',
              new Error('The GSTIN is not valid (format or check digit). Check it against the registration certificate.'),
            ),
            this.drawClient()
          );
        if (!name) return this.fail('client', new Error('Enter the legal name.')), this.drawClient();
        this.store = ExcelStore.create({
          gstin: g,
          legalName: name,
          frequency: $('fiNewFreq').value,
          fyStart: $('fiNewFy').value.trim(),
        });
        this.period = this.defaultPeriod();
        this.say('client', '<p class="ok">New workbook started. Load the sales next.</p>');
        this.touch();
        this.refresh();
      };
      return;
    }
    s.readRows('Sales').then(async sales => {
      const periods = await s.listPeriods();
      const filed = (await s.readRows('Periods')).filter(r => r['GSTR-1 Status'] === 'Filed').length;
      box.innerHTML = `<p><b>${esc(s.client('Legal Name'))}</b> · ${esc(this.gstin)} · ${this.freq === 'QRMP' ? 'quarterly (QRMP)' : 'monthly'} · state ${esc(STATES[this.gstin.slice(0, 2)] ?? this.gstin.slice(0, 2))}</p>
        <p class="muted">${sales.filter(r => r['Status'] !== 'Void').length} sales rows in ${periods.length} period(s); ${filed} GSTR-1 filed and locked.</p>
        <label>Your name (written to the sign-off log) <input id="fiWho" value="${esc(getWho())}" placeholder="e.g. Anu"></label>
        ${this.warnings.length ? `<ul class="warns">${this.warnings.map(w => `<li class="warn-warn">${esc(w)}</li>`).join('')}</ul>` : ''}
        ${this.msgOf('client')}
        <p>${this.closing ? `<span class="warn-error">There are changes not downloaded yet.</span> <button class="small" id="fiCloseYes">Close without saving</button> <button class="small ghost" id="fiCloseNo">Keep working</button>` : `<button class="small ghost" id="fiClose">Close this workbook</button>`}</p>`;
      $('fiWho').oninput = (e: any) => setWho(e.target.value.trim());
      const close = () => {
        this.store = null;
        this.closing = false;
        this.gen = null;
        this.upload = null;
        this.dirty = false;
        this.h.onDirty(false);
        this.msg = {};
        this.refresh();
      };
      if ($('fiClose')) $('fiClose').onclick = () => (this.dirty ? ((this.closing = true), this.drawClient()) : close());
      if ($('fiCloseYes')) $('fiCloseYes').onclick = close;
      if ($('fiCloseNo')) $('fiCloseNo').onclick = () => ((this.closing = false), this.drawClient());
    });
  }

  // ------------------------------------------------------------------ 2. sales
  private periodPicker(id: string, periods: string[]) {
    const list = [...new Set([...periods, this.period])].filter(Boolean);
    return `<label>Return period <input id="${id}" list="${id}L" value="${esc(this.period)}" size="8" maxlength="6" placeholder="MMYYYY"><datalist id="${id}L">${list.map(p => `<option value="${p}">${fmtP(p)}</option>`).join('')}</datalist></label>`;
  }
  private async drawSales() {
    const box = $('fiSales');
    if (this.needStore('fiSales')) return;
    const s = this.store!;
    const rows = (await s.readRows('Sales')).filter(r => r['Return Period'] === this.period);
    const live = rows.filter(r => r['Status'] !== 'Void');
    const locked = await s.isLocked(this.period, 'gstr1');
    const periods = await s.listPeriods();
    box.innerHTML = `${this.periodPicker('fiPeriod', periods)}
      <span class="muted">${locked ? 'GSTR-1 filed: this period is locked.' : `${live.length} row(s) in ${fmtP(this.period) || 'this period'}.`}</span>
      <h3>Load a sales register</h3>
      <p class="muted">Any Excel or CSV sales register (Tally, Zoho, other). Rows go to the return period given in the register, else the month of the invoice date. Nothing is saved until you press Save.</p>
      <input type="file" id="fiReg" accept=".xlsx,.csv">
      ${this.pickMap ? this.mappingHtml() : ''}
      ${this.upload ? this.uploadHtml() : ''}
      ${this.msgOf('sales')}
      <details class="guide" ${this.manualIssues.length ? 'open' : ''}><summary>Type an invoice in by hand</summary>${this.manualHtml()}</details>
      <h3>Rows in ${fmtP(this.period) || 'this period'}</h3>${this.rowsHtml(rows)}`;
    const per = $('fiPeriod');
    per.onchange = () => {
      this.period = per.value.trim();
      this.gen = null;
      this.refresh();
    };
    $('fiReg').onchange = (e: any) => e.target.files[0] && this.readRegister(e.target.files[0]);
    this.bindMapping();
    this.bindUpload();
    this.bindManual();
    box.querySelectorAll('button[data-void]').forEach(
      (b: any) =>
        (b.onclick = async () => {
          try {
            await s.voidRow('Sales', b.dataset.void);
            this.touch();
            this.say(
              'sales',
              `<p class="ok">Row ${esc(b.dataset.void)} voided (kept in the workbook, left out of the JSON).</p>`,
            );
          } catch (e: any) {
            this.fail('sales', e);
          }
          this.refresh();
        }),
    );
  }
  private rowsHtml(rows: Row[]) {
    if (!rows.length) return '<p class="muted">None yet.</p>';
    const show = rows.slice(0, 200);
    return `<div class="tablewrap"><table><tr><th>Row</th><th>Doc</th><th>Date</th><th>Customer</th><th>Section</th><th class="r">Taxable</th><th class="r">Tax</th><th>Status</th><th></th></tr>${show
      .map(r => {
        const tax = ['IGST', 'CGST', 'SGST/UTGST', 'Cess'].reduce((a, c) => a + (Number(r[c]) || 0), 0);
        const v = r['Status'] === 'Void';
        return `<tr${v ? ' style="opacity:.5"' : ''}><td>${esc(r['Row Id'])}</td><td>${esc(r['Doc Type'])} ${esc(r['Doc No'])}</td><td>${esc(r['Doc Date'])}</td><td>${esc(r['Party Name'] || r['Party GSTIN'])}</td><td>${esc(r['Section Code'])}</td><td class="r">${inr(Number(r['Taxable Value']) || 0)}</td><td class="r">${inr(tax)}</td><td>${esc(r['Status'])}</td><td>${v || r['Locked'] === 'Y' ? '' : `<button class="link" data-void="${esc(r['Row Id'])}">void</button>`}</td></tr>`;
      })
      .join(
        '',
      )}</table></div>${rows.length > show.length ? `<p class="muted">First ${show.length} of ${rows.length}; the rest are in the workbook.</p>` : ''}`;
  }

  // ---- register upload
  private async readRegister(file: File) {
    try {
      const sheets = await readTable(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!sheets.length) throw new Error('No sheet with data found in this file.');
      const pick = pickRegister(file.name, sheets);
      const rows = sheets[pick.sheet].rows;
      const header = detectHeader(rows, SALES_FIELDS);
      this.pickMap = { name: file.name, rows, header, map: guessMappingFull(rows, header, SALES_FIELDS) };
      this.upload = null;
      this.say('sales', '');
      await this.runUpload();
    } catch (e: any) {
      this.fail('sales', e);
    }
    this.refresh();
  }
  private mappingHtml() {
    const m = this.pickMap!;
    const heads = (m.rows[m.header] || []).map((h: any) => String(h ?? '').trim());
    const opt = (cur: number) =>
      `<option value="-1">(none)</option>` +
      heads
        .map(
          (h: string, j: number) =>
            `<option value="${j}" ${j === cur ? 'selected' : ''}>${esc(h || 'column ' + (j + 1))}</option>`,
        )
        .join('');
    return `<details class="guide"><summary>Columns found in ${esc(m.name)} (change if wrong)</summary><div class="tablewrap"><table>${SALES_FIELDS.map(
      f => {
        const c = colsOf(m.map[f.id]);
        const multi = c.length > 1;
        return `<tr><td>${esc(f.label)}${f.required ? ' *' : ''}</td><td>${multi ? `<span class="muted">${c.map(j => esc(heads[j])).join(' + ')} (summed)</span>` : `<select data-map="${f.id}">${opt(c[0] ?? -1)}</select>`}</td></tr>`;
      },
    ).join('')}</table></div></details>`;
  }
  private bindMapping() {
    $('fiSales')
      .querySelectorAll('select[data-map]')
      .forEach(
        (el: any) =>
          (el.onchange = async () => {
            const m = this.pickMap!;
            const j = +el.value;
            if (j < 0) delete m.map[el.dataset.map];
            else m.map[el.dataset.map] = j;
            await this.runUpload();
            this.refresh();
          }),
      );
  }
  private async runUpload() {
    const m = this.pickMap!;
    const s = this.store!;
    const missing = SALES_FIELDS.filter(f => f.required && !isMapped(m.map[f.id]));
    if (missing.length) {
      this.upload = null;
      return this.fail(
        'sales',
        new Error(`Could not find the column for: ${missing.map(f => f.label).join(', ')}. Choose it under "Columns found".`),
      );
    }
    const res = salesFromRegister(m.rows, m.header, m.map, {
      gstin: this.gstin,
      frequency: this.freq,
      fy: fyLabel(todayIso()),
      source: m.name,
    });
    const existing = await s.readRows('Sales');
    const issues = validateSales(res.rows, { gstin: this.gstin, frequency: this.freq, today: todayIso(), existing });
    const plan = await planSales(s, res.rows);
    this.upload = { name: m.name, rows: res.rows, plan, issues, extras: res.extras, stats: res.stats };
    this.say('sales', '');
  }
  private issuesHtml(issues: Issue[], limit = 40) {
    if (!issues.length) return '<p class="ok">No problems found.</p>';
    const order = [...issues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'block' ? -1 : 1));
    return `<ul class="warns">${order
      .slice(0, limit)
      .map(
        i =>
          `<li class="warn-${i.level === 'block' ? 'error' : 'warn'}"><b>${i.level === 'block' ? 'Fix' : 'Check'}:</b> ${esc(i.msg)} <span class="muted">${esc(i.fix)}</span></li>`,
      )
      .join('')}${issues.length > limit ? `<li class="muted">…and ${issues.length - limit} more.</li>` : ''}</ul>`;
  }
  private uploadHtml() {
    const u = this.upload!;
    const p = u.plan;
    const blocks = blocking(u.issues).length;
    const periods = [...new Set(u.rows.map(r => String(r['Return Period'])))].sort();
    return `<div class="tablewrap"><table><tr><th>${esc(u.name)}</th><th class="r">Rows</th></tr>
      <tr><td>Read from the register (periods: ${periods.map(fmtP).join(', ')})</td><td class="r">${u.rows.length}</td></tr>
      <tr><td>New</td><td class="r">${p.added.length}</td></tr>
      <tr><td>Already in the workbook, same values</td><td class="r">${p.unchanged}</td></tr>
      <tr><td>Already in the workbook, values differ</td><td class="r">${p.changed.length}</td></tr>
      <tr><td>In the workbook from this file earlier, not in this file now</td><td class="r">${p.missing.length}</td></tr>
      <tr><td>In a filed period (cannot be saved)</td><td class="r">${p.locked.length}</td></tr></table></div>
      ${u.extras.length ? `<p class="muted">Columns used as given: ${u.extras.map(esc).join(', ')}.</p>` : ''}
      ${this.issuesHtml(u.issues)}
      ${p.changed.length ? `<label><input type="checkbox" id="fiApplyChanges"> Replace the ${p.changed.length} rows whose values differ</label><br>` : ''}
      ${p.missing.length ? `<label><input type="checkbox" id="fiVoidMissing"> Void the ${p.missing.length} rows this file no longer has (they stay in the workbook as void)</label><br>` : ''}
      <button id="fiSaveRows" ${blocks || (!p.added.length && !p.changed.length && !p.missing.length) ? 'disabled' : ''}>Save ${p.added.length} new row(s) to the workbook</button>
      ${blocks ? `<span class="warn-error"> ${blocks} problem(s) to fix in the register first; then load it again.</span>` : ''}`;
  }
  private bindUpload() {
    const b = $('fiSaveRows');
    if (!b) return;
    b.onclick = async () => {
      try {
        const who = getWho();
        if (!who) throw new Error('Enter your name in step 1 first: it is written to the sign-off log.');
        const u = this.upload!;
        const res = await applySales(this.store!, u.plan, {
          who,
          source: u.name,
          applyChanges: !!$('fiApplyChanges')?.checked,
          voidMissing: !!$('fiVoidMissing')?.checked,
        });
        this.touch();
        this.upload = null;
        this.pickMap = null;
        this.say('sales', `<p class="ok">Saved: ${res.added} added, ${res.changed} replaced, ${res.voided} voided.</p>`);
      } catch (e: any) {
        this.fail('sales', e);
      }
      this.refresh();
    };
  }

  // ---- manual entry
  private manualHtml() {
    const own = this.gstin.slice(0, 2);
    const state = (v: string) => `<option value="${v}" ${v === own ? 'selected' : ''}>${v} ${esc(STATES[v])}</option>`;
    const line = (i: number) =>
      `<tr><td><input data-l="rate" data-i="${i}" size="4" placeholder="18"></td><td><input data-l="taxable" data-i="${i}" size="10" placeholder="0.00"></td><td><input data-l="hsn" data-i="${i}" size="8"></td></tr>`;
    return `<div class="grid2">
      <label>Type <select id="mType"><option>Invoice</option><option>Credit note</option><option>Debit note</option><option>Advance</option><option>Advance adjustment</option></select></label>
      <label>Number <input id="mNo" maxlength="16"></label>
      <label>Date <input id="mDate" type="date" value="${todayIso()}"></label>
      <label>Customer name <input id="mName"></label>
      <label>Customer GSTIN (blank if unregistered) <input id="mGstin" maxlength="15" style="text-transform:uppercase"></label>
      <label>Place of supply <select id="mPos">${Object.keys(STATES)
        .filter(k => k !== '96' && k !== '97')
        .map(state)
        .join('')}<option value="96">96 Foreign country (export)</option></select></label>
      <label>Section (blank: the tool proposes) <select id="mSec"><option value="">(propose)</option>${SECTION_CODES.map(c => `<option>${c}</option>`).join('')}</select></label>
      <label>Original invoice no. (credit/debit note) <input id="mOrig"></label></div>
      <table><tr><th>Rate %</th><th>Taxable value</th><th>HSN/SAC</th></tr>${[0, 1, 2].map(line).join('')}</table>
      <p class="muted">Tax is worked out from the rate and the place of supply: IGST for another state, CGST+SGST for the client's own state.</p>
      ${this.manualIssues.length ? this.issuesHtml(this.manualIssues) : ''}
      <button id="mAdd">Add invoice</button>`;
  }
  private bindManual() {
    const b = $('mAdd');
    if (!b) return;
    b.onclick = async () => {
      try {
        const who = getWho();
        if (!who) throw new Error('Enter your name in step 1 first.');
        const val = (id: string) => ($(id) as HTMLInputElement).value.trim();
        const lines = [0, 1, 2]
          .map(i => {
            const g = (k: string) =>
              ($('fiSales').querySelector(`[data-l="${k}"][data-i="${i}"]`) as HTMLInputElement).value.trim();
            return { rate: parseFloat(g('rate')), taxable: parseFloat(g('taxable').replace(/,/g, '')), hsn: g('hsn') };
          })
          .filter(l => !isNaN(l.taxable) && l.taxable !== 0);
        if (!lines.length) throw new Error('Enter at least one line with a taxable value.');
        if (lines.some(l => isNaN(l.rate))) throw new Error('Enter the rate for every line (0 for nil rated).');
        const date = val('mDate');
        const inv: ManualInvoice = {
          docType: val('mType') as any,
          docNo: val('mNo'),
          docDate: date,
          partyName: val('mName'),
          partyGstin: val('mGstin'),
          pos: val('mPos'),
          section: val('mSec') || undefined,
          originalDocNo: val('mOrig') || undefined,
          lines,
        };
        const rows = manualRows(inv, { gstin: this.gstin, frequency: this.freq }, who, new Date().toISOString());
        if (!stateOk(rows[0]['POS'] as string)) throw new Error('Choose the place of supply.');
        const existing = await this.store!.readRows('Sales');
        this.manualIssues = validateSales(rows, { gstin: this.gstin, frequency: this.freq, today: todayIso(), existing });
        if (blocking(this.manualIssues).length) return this.refresh();
        const plan = await planSales(this.store!, rows);
        if (plan.locked.length)
          throw new Error(
            `Period ${rows[0]['Return Period']} is filed and locked. Report this invoice in a later period (set the period) or as an amendment.`,
          );
        await applySales(this.store!, plan, { who, source: 'manual' });
        this.touch();
        this.period = String(rows[0]['Return Period']);
        this.manualIssues = [];
        this.say('sales', `<p class="ok">Added ${esc(inv.docType)} ${esc(inv.docNo)} to ${fmtP(this.period)}.</p>`);
      } catch (e: any) {
        this.fail('sales', e);
      }
      this.refresh();
    };
  }

  // ------------------------------------------------------------------ 3. check and JSON
  private async drawJson() {
    const box = $('fiJson');
    if (this.needStore('fiJson')) return;
    const periods = await this.store!.listPeriods();
    box.innerHTML = `${this.periodPicker('fiJPeriod', periods)} <button id="fiCheck">Check ${fmtP(this.period)}</button>${this.msgOf('json')}${this.gen ? this.genHtml() : ''}`;
    const per = $('fiJPeriod');
    per.onchange = () => {
      this.period = per.value.trim();
      this.gen = null;
      this.refresh();
    };
    $('fiCheck').onclick = async () => {
      try {
        this.say('json', '');
        this.gen = await generateGstr1(this.store!, this.gstin, this.period, this.freq, todayIso());
      } catch (e: any) {
        this.fail('json', e);
      }
      this.refresh();
    };
    const d = $('fiJsonGo');
    if (d)
      d.onclick = async () => {
        try {
          const who = getWho();
          if (!who) throw new Error('Enter your name in step 1 first.');
          const g = this.gen!;
          const st = (await this.store!.readRows('Periods', r => r['Return Period'] === this.period))[0];
          if (st?.['GSTR-1 Status'] === 'Filed') throw new Error('This period is filed and locked.');
          for (const f of g.files) download(f.name, f.text, 'application/json');
          await markPrepared(this.store!, this.period, g, who);
          this.touch();
          this.say(
            'json',
            `<p class="ok">Downloaded ${g.files.map(f => esc(f.name)).join(', ')}. The period is marked prepared by ${esc(who)}. Upload the file on the GST portal, then ask someone to review in step 5.</p>`,
          );
          this.gen = null;
        } catch (e: any) {
          this.fail('json', e);
        }
        this.refresh();
      };
  }
  private genHtml() {
    const g = this.gen!;
    const issues = g.check.issues as Issue[];
    const sum = g.summary;
    return `${this.issuesHtml(issues)}
      ${
        sum.length
          ? `<h3>Section totals (compare with the portal)</h3><div class="tablewrap"><table><tr><th>Section</th><th class="r">Documents</th><th class="r">Taxable</th><th class="r">IGST</th><th class="r">CGST</th><th class="r">SGST/UTGST</th><th class="r">Cess</th></tr>${sum
              .map(
                t =>
                  `<tr><td>${esc(t.label)}</td><td class="r">${t.count}</td><td class="r">${inr(t.taxable)}</td><td class="r">${inr(t.igst)}</td><td class="r">${inr(t.cgst)}</td><td class="r">${inr(t.sgst)}</td><td class="r">${inr(t.cess)}</td></tr>`,
              )
              .join('')}</table></div>`
          : ''
      }
      ${g.files.length ? `<button id="fiJsonGo">Download JSON${g.files.length > 1 ? ` (${g.files.length} files)` : ''} and mark prepared</button>` : '<p class="warn-error">Fix the problems above to get the JSON.</p>'}`;
  }

  // ------------------------------------------------------------------ 4. client pack
  private async drawPack() {
    const box = $('fiPack');
    if (this.needStore('fiPack')) return;
    const periods = await this.store!.listPeriods();
    const conf = await clientConfirmation(this.store!, this.period);
    const pk = this.pack && this.pack.period === this.period ? this.pack : null;
    const word: Record<string, string> = {
      b2b: 'business customers (B2B)',
      b2c: 'retail customers (B2C)',
      mixed: 'both business and retail customers',
    };
    box.innerHTML = `<p class="muted">Before GSTR-1 is filed, send the client a short summary of the sales and GST to confirm, with the detailed workings in Excel. Made here from the workbook; nothing leaves this computer.</p>
      ${this.periodPicker('fiPPeriod', periods)}
      <label>Kind of client <select id="fiPVariant"><option value="">Choose from the sales</option><option value="b2b">Business customers only</option><option value="b2c">Retail customers only</option><option value="mixed">Both</option></select></label>
      <label>Ask the client to reply by <input id="fiPReply" placeholder="dd-mm-yyyy" size="10"></label>
      <button id="fiPMake">Make the client pack for ${fmtP(this.period)}</button>${this.msgOf('pack')}
      ${
        pk
          ? `<h3>${esc(pk.pack.ref)}: sales to ${word[pk.pack.analysis.variant]}</h3>
        <p>Sales <b>${rs(pk.pack.analysis.total.taxable)}</b> · GST <b>${rs(pk.pack.analysis.total.tax)}</b> · ${pk.pack.analysis.documents} documents${pk.pack.analysis.confirm.length ? ` · ${pk.pack.analysis.confirm.length} point(s) for the client to look at` : ''}</p>
        <p><button id="fiPPdf">Download the summary (PDF)</button> <button id="fiPXls" class="ghost">Download the workings (Excel)</button></p>
        ${pk.pack.ref.includes('DRAFT') ? '<p class="muted">The JSON is not made yet, so this pack is a DRAFT. Make the pack again after Check &amp; JSON to tie it to the JSON.</p>' : ''}`
          : ''
      }
      <h3>Client's confirmation</h3>
      ${
        conf.confirmed
          ? conf.current
            ? `<p class="ok">Confirmed: ${esc(conf.by)} (pack ${esc(conf.ref)}).</p>`
            : `<p class="warn-error">The client confirmed pack ${esc(conf.ref)}, but a newer pack ${esc(conf.lastPackRef)} was made since. Send the new one.</p>`
          : '<p class="muted">Not recorded yet. Filing is not blocked, but the sign-off step will remind you.</p>'
      }
      <label>Confirmed by (at the client) <input id="fiCBy" size="18"></label>
      <label>How <select id="fiCHow"><option>Mail</option><option>Signed copy</option><option>Phone</option><option>Other</option></select></label>
      <button id="fiCGo" class="small">Record: client confirmed</button>`;
    const per = $('fiPPeriod');
    per.onchange = () => {
      this.period = per.value.trim();
      this.gen = null;
      this.refresh();
    };
    const vsel = $('fiPVariant');
    vsel.value = this.packVariant;
    vsel.onchange = () => (this.packVariant = vsel.value);
    $('fiPMake').onclick = async () => {
      try {
        this.say('pack', '');
        const s = this.store!;
        const row = (await s.readRows('Periods', r => r['Return Period'] === this.period))[0];
        const sha = this.gen?.files.length ? this.gen.files[0].sha : String(row?.['JSON SHA-256'] ?? '').split(',')[0];
        const checks = (this.gen?.check.issues ?? []).map(i => `${i.msg}`);
        const pack = await buildSalesPack(s, this.period, {
          gstin: this.gstin,
          legalName: s.client('Legal Name'),
          frequency: this.freq,
          who: getWho() || 'James & James LLP',
          jsonSha: sha || undefined,
          today: todayIso(),
          version: LOADER_VERSION,
          fy: fyLabel(todayIso()),
          checks,
          replyBy: $('fiPReply').value.trim() || undefined,
          variant: (this.packVariant || undefined) as Variant | undefined,
        });
        if (!pack.analysis.rows) throw new Error(`There are no sales rows for ${fmtP(this.period)}.`);
        this.pack = { period: this.period, pack, recorded: false };
      } catch (e: any) {
        this.fail('pack', e);
      }
      this.refresh();
    };
    const get = async (kind: 'pdf' | 'xlsx') => {
      try {
        const p = this.pack!.pack;
        if (kind === 'pdf') download(p.pdfName, p.pdf as unknown as BlobPart, 'application/pdf');
        else download(p.xlsxName, p.xlsx as unknown as BlobPart, XLSX);
        if (!this.pack!.recorded) {
          this.pack!.recorded = true;
          await recordPack(this.store!, this.period, getWho() || 'James & James LLP', p.ref);
          this.touch();
        }
      } catch (e: any) {
        this.fail('pack', e);
      }
      this.refresh();
    };
    if ($('fiPPdf')) {
      $('fiPPdf').onclick = () => get('pdf');
      $('fiPXls').onclick = () => get('xlsx');
    }
    $('fiCGo').onclick = async () => {
      try {
        const ref = this.pack && this.pack.period === this.period ? this.pack.pack.ref : conf.lastPackRef;
        if (!ref) throw new Error('Make and download the client pack first, so the confirmation is tied to it.');
        await recordClientConfirmed(this.store!, {
          period: this.period,
          who: getWho() || 'James & James LLP',
          client: $('fiCBy').value,
          how: $('fiCHow').value as ConfirmHow,
          ref,
        });
        this.touch();
        this.say('pack', '<p class="ok">Recorded in the sign-off log.</p>');
      } catch (e: any) {
        this.fail('pack', e);
      }
      this.refresh();
    };
  }

  // ------------------------------------------------------------------ 5. sign-off
  private async drawSign() {
    const box = $('fiSign');
    if (this.needStore('fiSign')) return;
    const s = this.store!;
    const periods = await s.readRows('Periods');
    const log = await s.readRows('SignOff');
    const clientOk = new Set(log.filter(r => r['Action'] === 'Client confirmed').map(r => String(r['Period'])));
    box.innerHTML = `${this.msgOf('sign')}${
      periods.length
        ? `<div class="tablewrap"><table><tr><th>Period</th><th>GSTR-1</th><th>Prepared</th><th>Reviewed</th><th>ARN</th><th></th></tr>${periods
            .map(r => {
              const st = String(r['GSTR-1 Status']);
              const p = String(r['Return Period']);
              const act =
                st === 'Prepared'
                  ? `<button class="small" data-act="reviewed" data-p="${p}">Mark reviewed</button>`
                  : st === 'Reviewed'
                    ? `<input data-arn="${p}" placeholder="ARN" size="14"> <button class="small" data-act="filed" data-p="${p}">Mark filed</button>`
                    : '';
              return `<tr><td>${fmtP(p)}</td><td>${esc(st)}</td><td>${esc(r['Prepared By'] ?? '')} <span class="muted">${esc(
                String(r['Prepared At'] ?? '')
                  .slice(0, 16)
                  .replace('T', ' '),
              )}</span></td><td>${esc(r['Reviewed By'] ?? '')} <span class="muted">${esc(
                String(r['Reviewed At'] ?? '')
                  .slice(0, 16)
                  .replace('T', ' '),
              )}</span></td><td>${esc(r['ARN'] ?? '')}</td><td>${act}${st !== 'Filed' && !clientOk.has(p) ? ' <span class="muted">client confirmation not recorded (step 4)</span>' : ''}</td></tr>`;
            })
            .join(
              '',
            )}</table></div><label><input type="checkbox" id="fiSame"> I am also the preparer (small office): allow review by the same person (noted in the log)</label>`
        : '<p class="muted">No return prepared yet.</p>'
    }
      <h3>Log</h3>${
        log.length
          ? `<div class="tablewrap"><table><tr><th>#</th><th>When</th><th>Who</th><th>What</th><th>Period</th><th>Remark</th></tr>${[
              ...log,
            ]
              .reverse()
              .slice(0, 60)
              .map(
                r =>
                  `<tr><td>${esc(r['Seq'])}</td><td>${esc(String(r['Date-Time']).slice(0, 16).replace('T', ' '))}</td><td>${esc(r['Person'])}</td><td>${esc(r['Action'])}${r['Object'] ? ` (${esc(r['Object'])})` : ''}</td><td>${fmtP(String(r['Period'] ?? ''))}</td><td>${esc(r['Remark'] ?? '')}</td></tr>`,
              )
              .join('')}</table></div>`
          : '<p class="muted">Empty.</p>'
      }<p class="muted">The log only grows. It is protected by the sheet password in the workbook, which stops accidental changes; it is not tamper-proof.</p>`;
    box.querySelectorAll('button[data-act]').forEach(
      (b: any) =>
        (b.onclick = async () => {
          try {
            const who = getWho();
            if (!who) throw new Error('Enter your name in step 1 first.');
            const p = b.dataset.p;
            await recordStep(s, {
              period: p,
              kind: 'gstr1',
              step: b.dataset.act,
              who,
              arn:
                b.dataset.act === 'filed' ? (box.querySelector(`[data-arn="${p}"]`) as HTMLInputElement).value.trim() : undefined,
              allowSamePerson: !!$('fiSame')?.checked,
            });
            this.touch();
            this.say(
              'sign',
              `<p class="ok">${b.dataset.act === 'filed' ? `Filed: ${fmtP(p)} is locked for good. Correct it with an amendment in a later period.` : 'Marked reviewed.'}</p>`,
            );
          } catch (e: any) {
            this.fail('sign', e instanceof SignOffError ? e : e);
          }
          this.refresh();
        }),
    );
  }

  // ------------------------------------------------------------------ 6. save
  private drawSave() {
    const box = $('fiSave');
    if (this.needStore('fiSave')) return;
    box.innerHTML = `<p>${this.dirty ? '<span class="warn-warn">There are changes that are not saved yet.</span>' : 'No unsaved changes.'}</p>
      <button id="fiDl">Download Filing_${esc(this.gstin)}.xlsx</button>
      <p class="muted">Keep this file safe and open it again next month. It holds every period of this client: sales, JSON fingerprints and the sign-off log.</p>${this.msgOf('save')}`;
    $('fiDl').onclick = async () => {
      try {
        const bytes = await this.store!.save();
        download(`Filing_${this.gstin}.xlsx`, bytes as unknown as BlobPart, XLSX);
        this.dirty = false;
        this.h.onDirty(false);
        this.say('save', '<p class="ok">Downloaded.</p>');
      } catch (e: any) {
        this.fail('save', e);
      }
      this.refresh();
    };
  }
}
