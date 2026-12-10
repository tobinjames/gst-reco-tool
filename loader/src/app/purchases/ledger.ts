// Purchases built from a ledger dump (no purchase register): where the books come from, the roles the person gives to accounts
// (per chart-of-accounts category, then per account), and the screen that shows what was made of the dump.
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import {
  PUR_ROLE_LABEL,
  voucherKey,
  type GlCtl,
  type LedgerInfo,
  type PurRole,
  type VDecision,
} from '../../engine/books/glpurchases';
import type { BookFile } from '../../engine/ledgers/types';
import { esc, inr } from '../../lib/util';
import { decAttr } from '../dec';
import type { PurchasesResult } from '../../engine/purchases/section';

export const REGISTER_SLOT = 'purchase-register';
export const GL_SLOT = 'gl-dump';
export const CHART_SLOT = 'chart-of-accounts';
export type Source = 'register' | 'ledger';

/** the person's choice, else the register when there is one, else the ledger dump */
export function sourceOf(c: Case): Source {
  const chosen = c.setup.purchases?.source;
  if (chosen) return chosen;
  const has = (slot: string) => c.files.some(f => f.source === slot && f.status === 'confirmed');
  return has(REGISTER_SLOT) ? 'register' : has(GL_SLOT) ? 'ledger' : 'register';
}
const isRole = (v: unknown): v is PurRole => typeof v === 'string' && v in PUR_ROLE_LABEL;
const VD = ['include', 'exclude', 'rcm', 'blocked'];

/** the chart / dump categories and the decisions of the case as the engine's ledger settings */
export function glCtlOf(c: Case, books: BookFile[], master: LedgerInfo[]): GlCtl {
  const group = new Map<string, string>();
  for (const f of books)
    for (const l of f.lines) if (l.account && l.accGroup && !group.has(l.account)) group.set(l.account, l.accGroup);
  for (const m of master) if (m.group) group.set(m.name, m.group);
  const byCat = new Map(decisionsOf(c, 'purchases', 'category-role').map(d => [d.key, d.value]));
  const roles: Record<string, PurRole> = {};
  for (const [name, g] of group) {
    const r = byCat.get(g);
    if (isRole(r)) roles[name] = r;
  }
  for (const d of decisionsOf(c, 'purchases', 'ledger-role')) if (isRole(d.value)) roles[d.key] = d.value;
  const vouchers: Record<string, VDecision> = {};
  for (const d of decisionsOf(c, 'purchases', 'voucher')) {
    const v = d.value;
    if (typeof v === 'string' && VD.includes(v)) vouchers[d.key] = v as VDecision;
  }
  return { roles, vouchers };
}

/** the choice between a register and a ledger dump, with the reason for the default */
export function sourceHtml(c: Case): string {
  const cur = sourceOf(c);
  const has = (slot: string) => c.files.filter(f => f.source === slot && f.status === 'confirmed').length;
  const opt = (v: Source, title: string, text: string, n: number) =>
    `<button type="button" class="wp-option ${cur === v ? 'is-selected' : ''}" data-source="${v}" style="all:unset;box-sizing:border-box;display:block;width:100%;cursor:pointer"><span class="wp-card" style="${cur === v ? 'border:2px solid var(--brand)' : ''}"><b>${esc(title)}</b> <span class="wp-badge ${n ? 'wp-badge--success' : 'wp-badge--neutral'}">${n ? `${n} file(s) added` : 'none added'}</span><span class="muted">${esc(text)}</span></span></button>`;
  return `<div class="wp-card" id="srcCard"><h3 class="wp-card__title">Where do the purchase books come from?</h3>
  <p class="muted">Use the purchase register if you have one. If not, the tool can build the purchase invoices from a ledger dump (a GL export), using your chart of accounts to tell suppliers from expenses.</p>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
  ${opt('register', 'Purchase register', 'An export of purchase bills with one line per invoice. Add it with the slot Purchase register.', has(REGISTER_SLOT))}
  ${opt('ledger', 'Build from a ledger dump', 'A GL export with all ledgers. Add it with the slot Ledger / GL dump, and your chart of accounts with the slot Chart of accounts.', has(GL_SLOT))}
  </div></div>`;
}

const roleSel = (c: Case, key: string, kind: 'ledger-role' | 'category-role', now: string, auto: string) => {
  const mine = decisionsOf(c, 'purchases', kind).find(d => d.key === key)?.value;
  return `<select class="wp-select" ${decAttr({ section: 'purchases', kind, key })}><option value="">${esc(auto)}</option>${(
    Object.keys(PUR_ROLE_LABEL) as PurRole[]
  )
    .map(r => `<option value="${r}" ${mine === r ? 'selected' : ''}>${esc(PUR_ROLE_LABEL[r])}</option>`)
    .join('')}</select><span class="muted"> ${esc(now)}</span>`;
};
/** what was made of the ledger dump: categories and accounts with their roles, vouchers that need a look, and the limits */
export function ledgerPanel(c: Case, r: PurchasesResult): string {
  const gl = r.gl;
  if (!gl) return '';
  const cats = new Map<string, number>();
  for (const l of gl.ledgers) if (l.group) cats.set(l.group, (cats.get(l.group) ?? 0) + 1);
  const roleName = (g: string) => (g in PUR_ROLE_LABEL ? PUR_ROLE_LABEL[g as PurRole] : g);
  const look = gl.list.filter(v => v.outcome === 'review' || v.outcome === 'skip').slice(0, 100);
  const vdec = (key: string) => String(decisionsOf(c, 'purchases', 'voucher').find(d => d.key === key)?.value ?? '');
  return `<div class="wp-card" id="glCard"><h3 class="wp-card__title">Purchases built from the ledger dump</h3>
  <p>${gl.rows.length} line(s) from ${gl.vouchers} voucher(s) with input GST; ${gl.noGstin} invoice(s) have no supplier GSTIN and are matched to 2B by name${gl.nonInvoice.length ? `; ${gl.nonInvoice.length} voucher(s) with input GST have no supplier and are not invoices` : ''}.</p>
  <div class="wp-alert wp-alert--info">A ledger dump has limits. The invoice number is the supplier's reference only if the export carries one; otherwise it is the voucher number, which will not match 2B. The invoice date is the voucher date. There is no rate or HSN, and each voucher has one ITC type and status. Matching leans on supplier name and amount.</div>
  ${
    cats.size
      ? `<h4>Category of accounts</h4><p class="muted">Give every account of a category the same role. Any single account can still be changed below.</p>
  <div class="wp-table-wrap"><table class="wp-table"><tr><th>Category</th><th class="is-num">Accounts</th><th>Role</th></tr>${[
    ...cats,
  ]
    .map(
      ([g, n]) =>
        `<tr><td>${esc(g)}</td><td class="is-num">${n}</td><td>${roleSel(c, g, 'category-role', '', 'Automatic')}</td></tr>`,
    )
    .join('')}</table></div>`
      : '<p class="muted">The dump has no categories. Add your chart of accounts (slot Chart of accounts) to give accounts a category.</p>'
  }
  <h4>Accounts</h4>
  <div class="wp-table-wrap"><table class="wp-table" id="glLedgers"><tr><th>Account</th><th>Category</th><th class="is-num">Vouchers</th><th class="is-num">Input GST (₹)</th><th>Role</th></tr>${gl.ledgers
    .filter(l => !l.gstAccount)
    .slice(0, 200)
    .map(
      l =>
        `<tr><td>${esc(l.name)}</td><td>${esc(l.group)}</td><td class="is-num">${l.vouchers}</td><td class="is-num">${esc(inr(l.gst))}</td><td>${roleSel(c, l.name, 'ledger-role', `now: ${roleName(l.role)}${l.overridden ? ' (set by you)' : ''}`, `Automatic: ${roleName(l.auto)}`)}</td></tr>`,
    )
    .join('')}</table></div>
  ${
    look.length
      ? `<h4>Vouchers that need a look</h4><div class="wp-table-wrap"><table class="wp-table"><tr><th>Date</th><th>Voucher</th><th>Party</th><th class="is-num">Tax (₹)</th><th>What happened</th><th>Your decision</th></tr>${look
          .map(
            v =>
              `<tr><td>${esc(v.date)}</td><td>${esc(v.vchType)} ${esc(v.vchNo)}</td><td>${esc(v.supplier || v.candidates.join(', '))}</td><td class="is-num">${esc(inr(v.tax))}</td><td>${esc(v.reason)}</td><td><select class="wp-select" ${decAttr({ section: 'purchases', kind: 'voucher', key: v.key })}><option value="">No decision</option>${VD.map(x => `<option value="${x}" ${vdec(v.key) === x ? 'selected' : ''}>${{ include: 'Include as an invoice', exclude: 'Leave out', rcm: 'Reverse charge', blocked: 'Blocked credit' }[x]}</option>`).join('')}</select></td></tr>`,
          )
          .join('')}</table></div>`
      : ''
  }</div>`;
}
export { voucherKey };
