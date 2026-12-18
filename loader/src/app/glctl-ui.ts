// "Check the GL dump": one panel for Input Reco (purchases) and Revenue reco (sales).
// Four parts: ledgers and the role each has, voucher types, what became of every voucher (summary first, drill down, bulk choices),
// and the reconciliation dump → documents. The tab gives a view model and the functions that save the user's choices.
import { esc, inr, r2, MON3 } from '../lib/util';
import { simpleXlsx } from '../io/xlsxbook';

export interface VmLedger {
  name: string;
  group: string;
  vouchers: number;
  dr: number;
  cr: number;
  /** tax on the vouchers the ledger is in */
  gst: number;
  role: string;
  auto: string;
  why: string;
  overridden: boolean;
}
export interface VmVoucher {
  key: string;
  date: string; // dd-mm-yyyy
  vchType: string;
  vchNo: string;
  party: string;
  taxable: number;
  tax: number;
  outcome: string; // id from Vm.outcomes
  reason: string;
  candidates: string[];
  narration: string;
  /** the type the user gave this voucher ("change type"), if any */
  as?: string;
}
export interface VmType {
  type: string;
  vouchers: number;
  withGst: number;
  out: boolean;
  /** a purchase return (debit note): GST on any GST ledger reverses ITC */
  ret?: boolean;
}
export interface Vm {
  /** "purchase" / "sales" for the wording */
  noun: string;
  /** what the document is called, singular */
  doc: string;
  roles: { id: string; label: string }[];
  /** outcome ids with their label, pill class, and whether they are exceptions (open by default) */
  outcomes: { id: string; label: string; cls: string; exception: boolean }[];
  /** decisions for bulk action on vouchers: id → label */
  decisions: { id: string; label: string }[];
  ledgers: VmLedger[];
  types: VmType[];
  vouchers: VmVoucher[];
  recon: { label: string; value: number | string; strong?: boolean; ok?: boolean; note?: string }[];
  /** extra explanatory line for the voucher panel */
  note?: string;
  /** the types a voucher can be given on the registers */
  docKinds?: { id: string; label: string; side: string }[];
  /** every line that hits a GST account in the dump, for the GST ledger register */
  gstLines?: {
    key: string;
    date: string;
    vchType: string;
    vchNo: string;
    account: string;
    use: string;
    dr: number;
    cr: number;
  }[];
}
export interface Api {
  setRole(names: string[], role: string | null): void;
  setType(type: string, use: 'in' | 'out' | 'return' | null): void;
  setVoucher(keys: string[], decision: string | { supplier: string } | { as: string } | null): void;
  /** the period filter, dd-mm-yyyy; '' = none */
  period: { from: string; to: string };
  setPeriod(from: string, to: string): void;
  /** how many choices of each kind are saved, to show "reset" */
  saved: { roles: number; types: number; vouchers: number };
  resetAll(): void;
}

type Part = 'ledgers' | 'types' | 'vouchers' | 'recon';
interface UiState {
  part: Part;
  // ledgers
  lView: string;
  lQ: string;
  lRole: string;
  lGroup: string;
  lSort: string;
  lPage: number;
  lSel: Set<string>;
  // vouchers
  vOut: string; // outcome id or '' = all exceptions
  vReason: string;
  vQ: string;
  vGroup: string;
  vMonth: string;
  vMin: number;
  vPage: number;
  vSel: Set<string>;
}
const PAGE = 50;
const fresh = (): UiState => ({
  part: 'ledgers',
  lView: 'review',
  lQ: '',
  lRole: '',
  lGroup: '',
  lSort: 'gst',
  lPage: 0,
  lSel: new Set(),
  vOut: '',
  vReason: '',
  vQ: '',
  vGroup: '',
  vMonth: '',
  vMin: 0,
  vPage: 0,
  vSel: new Set(),
});
const states = new Map<string, UiState>();
const num = (v: number) => `<td class="gln">${v ? inr(v) : '–'}</td>`;
const ym = (d: string) => d.slice(6) + '-' + d.slice(3, 5);
const monLabel = (k: string) => `${MON3[+k.slice(5) - 1]} ${k.slice(0, 4)}`;

/** the ledgers the "Review needed" view lists: unmapped, several-role or odd ones, and ones the user changed */
const needsReview = (l: VmLedger) => l.overridden || l.role === 'unmapped' || (l.gst !== 0 && l.role === 'ignore');

/** `only` shows one part without the panel's own tab bar (the Ledger dump stage has its own sub-tabs); 'sum' = reconcile + vouchers */
export type GlOnly = 'ledgers' | 'types' | 'sum' | 'reg' | 'gst';
export function mountGlControl(host: HTMLElement, id: string, vm: Vm, api: Api, only?: GlOnly) {
  const st = states.get(id) || states.set(id, fresh()).get(id)!;
  const rerender = () => mountGlControl(host, id, vm, api, only);
  const outById = new Map(vm.outcomes.map(o => [o.id, o]));
  const roleLabel = (r: string) =>
    vm.roles.find(x => x.id === r)?.label ?? (r === 'unmapped' ? 'Not sure (treated as cost or party)' : r);
  const exc = vm.vouchers.filter(v => outById.get(v.outcome)?.exception).length;
  const reviewN = vm.ledgers.filter(needsReview).length;
  const tab = (p: Part, label: string, n?: string) =>
    `<button class="gl-tab ${st.part === p ? 'on' : ''}" data-p="${p}">${label}${n ? ` <span class="gl-n">${n}</span>` : ''}</button>`;
  let body = '';
  if (only === 'ledgers') body = ledgersHtml();
  else if (only === 'types') body = typesHtml();
  else if (only === 'reg') body = regHtml();
  else if (only === 'gst') body = gstRegHtml();
  else if (only === 'sum') body = reconHtml() + `<h3>Where every voucher went</h3>` + vouchersHtml();
  else if (st.part === 'ledgers') body = ledgersHtml();
  else if (st.part === 'types') body = typesHtml();
  else if (st.part === 'vouchers') body = vouchersHtml();
  else body = reconHtml();
  host.innerHTML = `<div class="glc">
    <div class="gl-tabs" ${only ? 'hidden' : ''}>${tab('ledgers', '1 Ledgers', String(vm.ledgers.length))}${tab('types', '2 Voucher types', String(vm.types.length))}${tab('vouchers', `3 ${vm.noun === 'sales' ? 'Sales' : 'Purchase'} vouchers`, exc ? `${exc} to look at` : String(vm.vouchers.length))}${tab('recon', '4 Reconcile')}</div>
    <div class="gl-body">${body}</div></div>`;
  host.querySelectorAll<HTMLElement>('.gl-tab').forEach(b =>
    b.addEventListener('click', () => {
      st.part = b.dataset.p as Part;
      rerender();
    }),
  );
  bind();

  // ------------------------------------------------------------------ 1 ledgers
  function ledgerList() {
    let ls = vm.ledgers;
    if (st.lView === 'review') ls = ls.filter(needsReview);
    else if (st.lView === 'overridden') ls = ls.filter(l => l.overridden);
    else if (st.lView === 'unmapped') ls = ls.filter(l => l.role === 'unmapped');
    else if (st.lView === 'gst') ls = ls.filter(l => l.gst !== 0);
    else if (st.lView === 'unused') ls = ls.filter(l => l.vouchers === 0);
    if (st.lRole) ls = ls.filter(l => l.role === st.lRole);
    if (st.lGroup) ls = ls.filter(l => l.group === st.lGroup);
    const q = st.lQ.trim().toLowerCase();
    if (q) ls = ls.filter(l => l.name.toLowerCase().includes(q) || l.group.toLowerCase().includes(q));
    const by: Record<string, (a: VmLedger, b: VmLedger) => number> = {
      gst: (a, b) => Math.abs(b.gst) - Math.abs(a.gst),
      vouchers: (a, b) => b.vouchers - a.vouchers,
      net: (a, b) => Math.abs(b.dr - b.cr) - Math.abs(a.dr - a.cr),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...ls].sort(by[st.lSort] || by.gst);
  }
  function ledgersHtml() {
    const ls = ledgerList();
    const pages = Math.max(1, Math.ceil(ls.length / PAGE));
    st.lPage = Math.min(st.lPage, pages - 1);
    const groups = [...new Set(vm.ledgers.map(l => l.group).filter(Boolean))].sort();
    const roles = [...new Set(vm.ledgers.map(l => l.role))];
    const opt = (v: string, label: string, cur: string) =>
      `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(label)}</option>`;
    const rows = ls
      .slice(st.lPage * PAGE, (st.lPage + 1) * PAGE)
      .map(
        l => `<tr><td><input type="checkbox" data-lsel="${esc(l.name)}" ${st.lSel.has(l.name) ? 'checked' : ''}></td><td>${esc(l.name)}</td><td>${esc(l.group)}</td>
        <td class="gln">${l.vouchers}</td>${num(r2(l.dr - l.cr))}${num(l.gst)}
        <td><select class="small" data-lrole="${esc(l.name)}">${vm.roles.map(r => opt(r.id, r.label, l.role)).join('')}${l.role === 'unmapped' ? opt('unmapped', roleLabel('unmapped'), l.role) : ''}</select></td>
        <td><span class="pill ${l.overridden ? 'ok' : l.role === 'unmapped' ? 'warn' : 'grey'}">${esc(l.overridden ? `you set this (auto: ${roleLabel(l.auto)})` : l.why)}</span></td></tr>`,
      )
      .join('');
    const tot = ls.reduce((a, l) => ({ dr: a.dr + l.dr, cr: a.cr + l.cr, g: a.g + l.gst, v: a.v + l.vouchers }), {
      dr: 0,
      cr: 0,
      g: 0,
      v: 0,
    });
    return `<div class="muted">Every ledger in the dump and the role the tool gives it. It opens on <b>Review needed</b>; change a role and the choice is saved for this client.</div>
      <div class="gl-bar"><input data-lq placeholder="Search ledger or group" value="${esc(st.lQ)}">
      <select data-lview>${[
        ['review', `Review needed (${reviewN})`],
        ['all', `All ledgers (${vm.ledgers.length})`],
        ['overridden', `Changed by you (${vm.ledgers.filter(l => l.overridden).length})`],
        ['unmapped', `Not sure (${vm.ledgers.filter(l => l.role === 'unmapped').length})`],
        ['gst', `Has GST on its vouchers (${vm.ledgers.filter(l => l.gst !== 0).length})`],
      ]
        .map(([v, t]) => opt(v, t, st.lView))
        .join('')}</select>
      <select data-lrolef>${opt('', 'Role: any', st.lRole)}${roles.map(r => opt(r, roleLabel(r), st.lRole)).join('')}</select>
      <select data-lgroup>${opt('', 'Group: any', st.lGroup)}${groups.map(g => opt(g, g, st.lGroup)).join('')}</select>
      <select data-lsort>${[
        ['gst', 'Sort: GST amount'],
        ['vouchers', 'Sort: vouchers'],
        ['net', 'Sort: net amount'],
        ['name', 'Sort: name'],
      ]
        .map(([v, t]) => opt(v, t, st.lSort))
        .join('')}</select>
      <span class="muted">${ls.length} of ${vm.ledgers.length}</span></div>
      <table class="glt"><tr><th><input type="checkbox" data-lall></th><th>Ledger</th><th>Group</th><th class="gln">Vouchers</th><th class="gln">Net Dr − Cr</th><th class="gln">GST on its vouchers</th><th>Treated as</th><th>Why</th></tr>
      ${rows || `<tr><td colspan="8" class="muted">No ledgers in this view.</td></tr>`}
      <tr class="gl-tot"><td></td><td>Total of the ${ls.length} shown</td><td></td><td class="gln">${tot.v}</td>${num(r2(tot.dr - tot.cr))}${num(r2(tot.g))}<td></td><td></td></tr></table>
      ${pager('l', ls.length, pages, st.lPage)}
      <div class="gl-bar"><b>${st.lSel.size} selected</b> set role to <select data-lbulk>${vm.roles.map(r => opt(r.id, r.label, '')).join('')}</select>
        <button class="small" data-lapply ${st.lSel.size ? '' : 'disabled'}>Apply</button>
        <button class="small" data-lreset ${st.lSel.size ? '' : 'disabled'}>Back to automatic</button>
        <button class="small" data-lselall>Select all ${ls.length} shown</button>
        <button class="small" data-lxls>Download ledger list (Excel)</button></div>`;
  }

  // ------------------------------------------------------------------ 2 voucher types
  function typesHtml() {
    const rows = vm.types
      .map(
        t => `<tr><td>${esc(t.type)}</td><td class="gln">${t.vouchers}</td><td class="gln">${t.withGst}</td>
        <td><select class="small" data-ltype="${esc(t.type)}"><option value="in" ${t.out || t.ret ? '' : 'selected'}>Can make ${vm.doc}s</option>${vm.noun === 'sales' ? '' : `<option value="return" ${t.ret ? 'selected' : ''}>Purchase return: GST on any GST ledger reverses ITC (debit note)</option>`}<option value="out" ${t.out ? 'selected' : ''}>Exclude</option></select></td></tr>`,
      )
      .join('');
    return `<div class="muted">The voucher types found in the dump. A purchase return (Debit Note by default) turns the GST on any GST ledger, input or output, into ITC reversed. A voucher of an excluded type never becomes a ${vm.doc} (you can still bring one voucher in from the vouchers list).</div>
      <table class="glt"><tr><th>Voucher type</th><th class="gln">Vouchers</th><th class="gln">With ${vm.noun === 'sales' ? 'output' : 'input'} GST</th><th>Use</th></tr>${rows}</table>
      <div class="gl-bar"><b>Only vouchers dated</b> from <input data-pfrom value="${esc(api.period.from)}" placeholder="dd-mm-yyyy" size="10"> to <input data-pto value="${esc(api.period.to)}" placeholder="dd-mm-yyyy" size="10"> <button class="small" data-pset>Set</button>
      <span class="muted">Empty = every date in the dump. Vouchers outside are listed as "outside the period".</span></div>`;
  }

  // ------------------------------------------------------------------ 3 vouchers
  function groupsHtml() {
    const g = new Map<string, { o: string; reason: string; n: number; tx: number; tax: number }>();
    for (const v of vm.vouchers) {
      const k = `${v.outcome}|${v.reason}`;
      const x = g.get(k) || g.set(k, { o: v.outcome, reason: v.reason, n: 0, tx: 0, tax: 0 }).get(k)!;
      x.n++;
      x.tx += v.taxable;
      x.tax += v.tax;
    }
    const order = new Map(vm.outcomes.map((o, i) => [o.id, i + (o.exception ? 0 : 100)]));
    const rows = [...g.values()]
      .sort((a, b) => (order.get(a.o) ?? 0) - (order.get(b.o) ?? 0) || b.n - a.n)
      .map(x => {
        const o = outById.get(x.o)!;
        const on = st.vOut === x.o && st.vReason === x.reason;
        return `<tr class="${on ? 'gl-on' : ''}"><td><span class="pill ${o.cls}">${esc(o.label)}</span> ${esc(x.reason)}</td><td class="gln">${x.n}</td>${num(r2(x.tx))}${num(r2(x.tax))}
        <td><a href="#" data-gopen="${esc(x.o)}" data-greason="${esc(x.reason)}">${on ? 'Showing' : o.exception ? 'Open ▾' : 'Show ▸'}</a></td></tr>`;
      })
      .join('');
    return `<table class="glt"><tr><th>What became of it</th><th class="gln">Vouchers</th><th class="gln">Value</th><th class="gln">GST</th><th></th></tr>${rows || `<tr><td colspan="5" class="muted">No vouchers with GST in the dump.</td></tr>`}</table>`;
  }
  function voucherList() {
    let vs = vm.vouchers;
    if (st.vOut === '*') vs = vm.vouchers;
    else if (st.vOut) vs = vs.filter(v => v.outcome === st.vOut && (!st.vReason || v.reason === st.vReason));
    else vs = vs.filter(v => outById.get(v.outcome)?.exception);
    if (st.vMonth) vs = vs.filter(v => ym(v.date) === st.vMonth);
    if (st.vMin) vs = vs.filter(v => Math.abs(v.tax) >= st.vMin);
    const q = st.vQ.trim().toLowerCase();
    if (q) vs = vs.filter(v => `${v.vchType} ${v.vchNo} ${v.party} ${v.narration} ${v.reason}`.toLowerCase().includes(q));
    return vs;
  }
  function vouchersHtml() {
    const vs = voucherList();
    const months = [...new Set(vm.vouchers.map(v => ym(v.date)))].sort();
    const pages = Math.max(1, Math.ceil(vs.length / PAGE));
    st.vPage = Math.min(st.vPage, pages - 1);
    const grouped = st.vGroup ? new Map<string, VmVoucher[]>() : null;
    if (grouped)
      for (const v of vs)
        (
          grouped.get(st.vGroup === 'party' ? v.party || '(none)' : v.vchType) ||
          grouped
            .set(st.vGroup === 'party' ? v.party || '(none)' : v.vchType, [])
            .get(st.vGroup === 'party' ? v.party || '(none)' : v.vchType)!
        ).push(v);
    const row = (v: VmVoucher) => {
      const o = outById.get(v.outcome)!;
      const pick =
        v.candidates.length > 1
          ? `<select class="small" data-vpick="${esc(v.key)}"><option value="">${esc(v.party)} (used)</option>${v.candidates
              .filter(c => c !== v.party)
              .map(c => `<option>${esc(c)}</option>`)
              .join('')}</select>`
          : esc(v.party || '–');
      return `<tr><td><input type="checkbox" data-vsel="${esc(v.key)}" ${st.vSel.has(v.key) ? 'checked' : ''}></td><td style="white-space:nowrap">${esc(v.date)}</td><td>${esc(`${v.vchType} ${v.vchNo}`)}</td><td>${pick}</td>${num(v.taxable)}${num(v.tax)}<td><span class="pill ${o.cls}">${esc(v.reason)}</span></td><td class="muted">${esc(v.narration.slice(0, 60))}</td></tr>`;
    };
    let rowsHtml = '';
    if (grouped)
      for (const [k, arr] of [...grouped.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 200))
        rowsHtml += `<tr class="gl-grp"><td colspan="8"><b>${esc(k)}</b> · ${arr.length} vouchers · GST ${inr(r2(arr.reduce((a, v) => a + v.tax, 0)))}</td></tr>${arr.slice(0, 20).map(row).join('')}${arr.length > 20 ? `<tr><td colspan="8" class="muted">…and ${arr.length - 20} more: filter on this ${st.vGroup === 'party' ? 'name' : 'type'} to see them</td></tr>` : ''}`;
    else
      rowsHtml = vs
        .slice(st.vPage * PAGE, (st.vPage + 1) * PAGE)
        .map(row)
        .join('');
    const label =
      st.vOut === '*'
        ? 'all vouchers'
        : st.vOut
          ? `${outById.get(st.vOut)?.label}${st.vReason ? ': ' + st.vReason : ''}`
          : 'all that need a look';
    const opt = (v: string, t: string, cur: string) =>
      `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`;
    return `<div class="muted">${esc(vm.note || '')} Summary first: open a line to list its vouchers. ${exc ? '' : 'Nothing needs a look.'}</div>
      ${groupsHtml()}
      <div class="gl-list"><b>Showing: ${esc(label)}</b> <span class="muted">· ${vs.length} vouchers${grouped ? '' : `, page ${st.vPage + 1} of ${pages}`}</span>
      <div class="gl-bar"><input data-vq placeholder="Search voucher no, party, narration" value="${esc(st.vQ)}">
      <select data-vgroup>${opt('', 'Group by: none', st.vGroup)}${opt('party', `Group by: ${vm.noun === 'sales' ? 'customer' : 'supplier'}`, st.vGroup)}${opt('type', 'Group by: voucher type', st.vGroup)}</select>
      <select data-vmonth>${opt('', 'Month: all', st.vMonth)}${months.map(m => opt(m, monLabel(m), st.vMonth)).join('')}</select>
      <select data-vmin>${[0, 1000, 10000, 100000].map(n => opt(String(n), n ? `GST ≥ ${inr(n).replace('.00', '')}` : 'GST: any amount', String(st.vMin))).join('')}</select>
      <button class="small" data-vall>Show all ${vm.vouchers.length}</button> <button class="small" data-vxls>Download all vouchers (Excel)</button></div>
      <table class="glt"><tr><th><input type="checkbox" data-vallsel></th><th>Date</th><th>Voucher</th><th>${vm.noun === 'sales' ? 'Customer' : 'Supplier'}</th><th class="gln">Value</th><th class="gln">GST</th><th>What became of it</th><th>Narration</th></tr>${rowsHtml || `<tr><td colspan="8" class="muted">No vouchers match.</td></tr>`}</table>
      ${grouped ? '' : pager('v', vs.length, pages, st.vPage)}
      <div class="gl-bar"><b>${st.vSel.size} selected</b> <select data-vbulk>${vm.decisions.map(d => `<option value="${esc(d.id)}">${esc(d.label)}</option>`).join('')}</select>
      <button class="small" data-vapply ${st.vSel.size ? '' : 'disabled'}>Apply</button> <button class="small" data-vreset ${st.vSel.size ? '' : 'disabled'}>Back to automatic</button>
      <button class="small" data-vselall>Select all ${vs.length} listed</button></div></div>`;
  }

  // ------------------------------------------------------------------ registers: the documents built from the dump
  /** vouchers that became a document (invoice, debit/credit note, to-look-at invoice) */
  function madeDoc(v: VmVoucher) {
    // the documents of this register, and the vouchers the user moved out of it (so the move can be undone here)
    return ['invoice', 'review', 'debit', 'credit'].includes(v.outcome) || !!v.as;
  }
  function kindOptions(cur?: string) {
    return `<option value="">(as read by the tool)</option>${(vm.docKinds || []).map(k => `<option value="${esc(k.id)}" ${cur === k.id ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}`;
  }
  function regRows() {
    const q = st.vQ.trim().toLowerCase();
    return vm.vouchers
      .filter(madeDoc)
      .filter(v => !q || `${v.vchType} ${v.vchNo} ${v.party} ${v.narration}`.toLowerCase().includes(q))
      .sort((a, b) => ym(a.date).localeCompare(ym(b.date)) || a.date.localeCompare(b.date));
  }
  function regHtml() {
    const rs = regRows();
    const pages = Math.max(1, Math.ceil(rs.length / PAGE));
    st.vPage = Math.min(st.vPage, pages - 1);
    const doc = vm.noun === 'sales' ? 'Sales' : 'Purchase';
    const dec = (v: VmVoucher) => `<select class="small" data-rdec="${esc(v.key)}">${kindOptions(v.as)}</select>`;
    const rows = rs
      .slice(st.vPage * PAGE, (st.vPage + 1) * PAGE)
      .map(
        v =>
          `<tr><td style="white-space:nowrap">${esc(v.date)}</td><td>${esc(`${v.vchType} ${v.vchNo}`)}</td><td>${esc(v.party || '–')}</td>${num(v.taxable)}${num(v.tax)}<td><span class="pill ${outById.get(v.outcome)?.cls || 'grey'}">${esc(v.reason)}</span></td><td>${dec(v)}</td></tr>`,
      )
      .join('');
    return `<div class="muted">The ${doc.toLowerCase()} register the tool built from the dump: one line per document. Change what a voucher is in the last column (purchase, debit note, sale, credit note, export…); it applies to that voucher only and is saved in the workpaper. Vouchers you moved to the other register stay listed here so you can put them back.</div>
      <div class="gl-bar"><input data-vq placeholder="Search voucher, party, narration" value="${esc(st.vQ)}"> <span class="muted">${rs.length} documents</span> <button class="small" data-rxls>Download ${doc.toLowerCase()} register (Excel)</button></div>
      <table class="glt"><tr><th>Date</th><th>Voucher</th><th>${vm.noun === 'sales' ? 'Customer' : 'Supplier'}</th><th class="gln">Value</th><th class="gln">GST</th><th>What it is</th><th>Change</th></tr>${rows || '<tr><td colspan="7" class="muted">No documents built from this dump.</td></tr>'}</table>
      ${pager('v', rs.length, pages, st.vPage)}`;
  }

  // ------------------------------------------------------------------ GST ledger register: every line on a GST account
  function gstRegHtml() {
    const q = st.vQ.trim().toLowerCase();
    const byKey = new Map(vm.vouchers.map(v => [v.key, v]));
    const all = (vm.gstLines || []).filter(l => !q || `${l.vchType} ${l.vchNo} ${l.account}`.toLowerCase().includes(q));
    const pages = Math.max(1, Math.ceil(all.length / PAGE));
    st.vPage = Math.min(st.vPage, pages - 1);
    const rows = all
      .slice(st.vPage * PAGE, (st.vPage + 1) * PAGE)
      .map(l => {
        const v = byKey.get(l.key);
        return `<tr><td style="white-space:nowrap">${esc(l.date)}</td><td>${esc(`${l.vchType} ${l.vchNo}`)}</td><td>${esc(l.account)}</td><td>${esc(l.use)}</td>${num(l.dr)}${num(l.cr)}<td>${v ? `<span class="pill ${outById.get(v.outcome)?.cls || 'grey'}">${esc(v.reason)}</span>` : '<span class="muted">–</span>'}</td><td><select class="small" data-gdec="${esc(l.key)}">${kindOptions(v?.as)}</select></td></tr>`;
      })
      .join('');
    return `<div class="muted">Every line of the dump that hits a GST account, with what the tool made of its voucher. Changing the type changes the whole voucher, in the same way as on the purchase and sales registers.</div>
      <div class="gl-bar"><input data-vq placeholder="Search voucher or GST ledger" value="${esc(st.vQ)}"> <span class="muted">${all.length} lines</span> <button class="small" data-gxls>Download GST ledger register (Excel)</button></div>
      <table class="glt"><tr><th>Date</th><th>Voucher</th><th>GST ledger</th><th>Used as</th><th class="gln">Debit</th><th class="gln">Credit</th><th>What became of the voucher</th><th>Change</th></tr>${rows || '<tr><td colspan="8" class="muted">No GST ledger lines.</td></tr>'}</table>
      ${pager('v', all.length, pages, st.vPage)}`;
  }

  // ------------------------------------------------------------------ 4 reconcile
  function reconHtml() {
    const rows = vm.recon
      .map(
        r =>
          `<tr><td class="${r.strong ? 'gl-strong' : ''}">${esc(r.label)}${r.note ? `<div class="muted">${esc(r.note)}</div>` : ''}</td><td class="gln ${r.strong ? 'gl-strong' : ''}">${typeof r.value === 'number' ? inr(r.value) : esc(r.value)} ${r.ok === undefined ? '' : r.ok ? '<span class="pill ok">ties</span>' : '<span class="pill bad">difference</span>'}</td></tr>`,
      )
      .join('');
    const saved = api.saved.roles + api.saved.types + api.saved.vouchers;
    return `<div class="muted">The tax in the dump, what was left out and why, and what is in the ${vm.doc}s. They must tie before you rely on the reco.</div>
      <table class="glt recon"><tr><th>Line</th><th class="gln">₹</th></tr>${rows}</table>
      <div class="gl-bar muted">Your choices (${api.saved.roles} ledger role(s), ${api.saved.types} voucher type(s), ${api.saved.vouchers} voucher decision(s)) are saved in the workpaper and come back when it is loaded. ${saved ? '<button class="small" data-resetall>Back to all automatic</button>' : ''}</div>`;
  }

  // ------------------------------------------------------------------ common
  function pager(p: 'l' | 'v', n: number, pages: number, cur: number) {
    if (n <= PAGE) return '';
    return `<div class="gl-bar"><button class="small" data-${p}page="-1" ${cur ? '' : 'disabled'}>◀ Previous</button> page ${cur + 1} of ${pages} <button class="small" data-${p}page="1" ${cur < pages - 1 ? '' : 'disabled'}>Next ▶</button></div>`;
  }
  function bind() {
    const $$ = <T extends HTMLElement>(s: string) => [...host.querySelectorAll<T>(s)];
    const one = <T extends HTMLElement>(s: string) => host.querySelector<T>(s);
    const on = (s: string, ev: string, fn: (e: Event, el: HTMLElement) => void) =>
      $$(s).forEach(el => el.addEventListener(ev, e => fn(e, el)));
    // paging
    for (const p of ['l', 'v'] as const)
      on(`[data-${p}page]`, 'click', (_, el) => {
        if (p === 'l') st.lPage += +el.dataset[`${p}page`]!;
        else st.vPage += +el.dataset[`${p}page`]!;
        rerender();
      });
    // ledgers
    const lq = one<HTMLInputElement>('[data-lq]');
    lq?.addEventListener('change', () => {
      st.lQ = lq.value;
      st.lPage = 0;
      rerender();
    });
    const sel = (s: string, set: (v: string) => void) =>
      on(s, 'change', (_, el) => {
        set((el as HTMLSelectElement).value);
        rerender();
      });
    sel('[data-lview]', v => ((st.lView = v), (st.lPage = 0)));
    sel('[data-lrolef]', v => ((st.lRole = v), (st.lPage = 0)));
    sel('[data-lgroup]', v => ((st.lGroup = v), (st.lPage = 0)));
    sel('[data-lsort]', v => (st.lSort = v));
    on('[data-lsel]', 'change', (_, el) => {
      const n = (el as HTMLInputElement).dataset.lsel!;
      (el as HTMLInputElement).checked ? st.lSel.add(n) : st.lSel.delete(n);
      rerender();
    });
    on('[data-lall]', 'change', (_, el) => {
      const shown = ledgerList().slice(st.lPage * PAGE, (st.lPage + 1) * PAGE);
      shown.forEach(l => ((el as HTMLInputElement).checked ? st.lSel.add(l.name) : st.lSel.delete(l.name)));
      rerender();
    });
    on('[data-lselall]', 'click', () => {
      ledgerList().forEach(l => st.lSel.add(l.name));
      rerender();
    });
    on('[data-lrole]', 'change', (_, el) => {
      const s = el as HTMLSelectElement;
      api.setRole([s.dataset.lrole!], s.value === 'unmapped' ? null : s.value);
    });
    on('[data-lapply]', 'click', () => {
      const names = [...st.lSel];
      st.lSel.clear();
      api.setRole(names, one<HTMLSelectElement>('[data-lbulk]')!.value);
    });
    on('[data-lreset]', 'click', () => {
      const names = [...st.lSel];
      st.lSel.clear();
      api.setRole(names, null);
    });
    on('[data-lxls]', 'click', () =>
      download('GL_ledgers.xlsx', 'Ledgers', [
        ['Ledger', 'Group', 'Vouchers', 'Debit', 'Credit', 'GST on its vouchers', 'Treated as', 'Why', 'Changed by you'],
        ...ledgerList().map(l => [
          l.name,
          l.group,
          l.vouchers,
          l.dr,
          l.cr,
          l.gst,
          roleLabel(l.role),
          l.why,
          l.overridden ? 'yes' : '',
        ]),
      ]),
    );
    on('[data-rdec]', 'change', (_, el) => {
      const sel2 = el as HTMLSelectElement;
      api.setVoucher([sel2.dataset.rdec!], sel2.value ? { as: sel2.value } : null);
    });
    on('[data-gdec]', 'change', (_, el) => {
      const sel3 = el as HTMLSelectElement;
      api.setVoucher([sel3.dataset.gdec!], sel3.value ? { as: sel3.value } : null);
    });
    on('[data-rxls]', 'click', () =>
      download(`${vm.noun === 'sales' ? 'Sales' : 'Purchase'}_register_from_GL.xlsx`, 'Register', [
        [
          'Date',
          'Voucher type',
          'Voucher no',
          vm.noun === 'sales' ? 'Customer' : 'Supplier',
          'Value',
          'GST',
          'What became of it',
          'Narration',
        ],
        ...regRows().map(v => [v.date, v.vchType, v.vchNo, v.party, v.taxable, v.tax, v.reason, v.narration]),
      ]),
    );
    on('[data-gxls]', 'click', () =>
      download('GST_ledger_register_from_GL.xlsx', 'GST ledger', [
        ['Date', 'Voucher type', 'Voucher no', 'GST ledger', 'Used as', 'Debit', 'Credit'],
        ...(vm.gstLines || []).map(l => [l.date, l.vchType, l.vchNo, l.account, l.use, l.dr, l.cr]),
      ]),
    );
    // voucher types, period
    on('[data-ltype]', 'change', (_, el) =>
      api.setType((el as HTMLSelectElement).dataset.ltype!, (el as HTMLSelectElement).value as 'in' | 'out' | 'return'),
    );
    on('[data-pset]', 'click', () =>
      api.setPeriod(one<HTMLInputElement>('[data-pfrom]')!.value.trim(), one<HTMLInputElement>('[data-pto]')!.value.trim()),
    );
    // vouchers
    on('[data-gopen]', 'click', (e, el) => {
      e.preventDefault();
      st.vOut = el.dataset.gopen!;
      st.vReason = el.dataset.greason!;
      st.vPage = 0;
      st.vSel.clear();
      rerender();
    });
    const vq = one<HTMLInputElement>('[data-vq]');
    vq?.addEventListener('change', () => {
      st.vQ = vq.value;
      st.vPage = 0;
      rerender();
    });
    sel('[data-vgroup]', v => (st.vGroup = v));
    sel('[data-vmonth]', v => ((st.vMonth = v), (st.vPage = 0)));
    sel('[data-vmin]', v => ((st.vMin = +v), (st.vPage = 0)));
    on('[data-vall]', 'click', () => {
      st.vReason = '';
      st.vPage = 0;
      st.vOut = '*';
      rerender();
    });
    on('[data-vsel]', 'change', (_, el) => {
      const k = (el as HTMLInputElement).dataset.vsel!;
      (el as HTMLInputElement).checked ? st.vSel.add(k) : st.vSel.delete(k);
      rerender();
    });
    on('[data-vallsel]', 'change', (_, el) => {
      voucherList()
        .slice(st.vPage * PAGE, (st.vPage + 1) * PAGE)
        .forEach(v => ((el as HTMLInputElement).checked ? st.vSel.add(v.key) : st.vSel.delete(v.key)));
      rerender();
    });
    on('[data-vselall]', 'click', () => {
      voucherList().forEach(v => st.vSel.add(v.key));
      rerender();
    });
    on('[data-vpick]', 'change', (_, el) => {
      const s = el as HTMLSelectElement;
      api.setVoucher([s.dataset.vpick!], s.value ? { supplier: s.value } : null);
    });
    on('[data-vapply]', 'click', () => {
      const keys = [...st.vSel];
      st.vSel.clear();
      api.setVoucher(keys, one<HTMLSelectElement>('[data-vbulk]')!.value);
    });
    on('[data-vreset]', 'click', () => {
      const keys = [...st.vSel];
      st.vSel.clear();
      api.setVoucher(keys, null);
    });
    on('[data-vxls]', 'click', () =>
      download('GL_vouchers.xlsx', 'Vouchers', [
        [
          'Date',
          'Voucher type',
          'Voucher no',
          vm.noun === 'sales' ? 'Customer' : 'Supplier',
          'Value',
          'GST',
          'What became of it',
          'Reason',
          'Narration',
        ],
        ...vm.vouchers.map(v => [
          v.date,
          v.vchType,
          v.vchNo,
          v.party,
          v.taxable,
          v.tax,
          outById.get(v.outcome)?.label ?? v.outcome,
          v.reason,
          v.narration,
        ]),
      ]),
    );
    on('[data-resetall]', 'click', () => api.resetAll());
  }
}
async function download(name: string, sheet: string, rows: any[][]) {
  const bytes = await simpleXlsx(sheet, rows, [`${sheet} from the GL dump`, 'prepared by James & James LLP']);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([bytes as any], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
