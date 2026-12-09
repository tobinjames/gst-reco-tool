// The Suppliers panel of the Purchases screen: confirm which GSTIN a supplier name in the books is (so it can be matched with 2B),
// and tag a supplier as unregistered. Pure: case and results in, HTML out (every value escaped). A choice is a decision the shell
// records when an element with `data-dec` changes or is clicked (see shell.ts).
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import type { PurchasesResult } from '../../engine/purchases/section';
import { urdKeys } from '../../engine/purchases/recon';
import { NATURES, POSITIONS, TREATMENTS, type CatChoice } from '../../engine/purchases/gstr9cat';
import { esc, inr } from '../../lib/util';

/** what a control records: the decision made when it changes (an empty value takes the decision back) */
export const decAttr = (d: { section: string; kind: string; key: string; value?: unknown }) =>
  `data-dec='${esc(JSON.stringify(d))}'`;

/** the GSTR-9 category of one item: what the engine decided (and why), and a form to change nature, treatment or correct position */
export function categoryPanel(c: Case, r: PurchasesResult): string {
  const chosen = new Map(decisionsOf(c, 'purchases', 'category').map(d => [d.key, d.value as CatChoice]));
  const opt = (label: string, cur: string | undefined, text = label) =>
    `<option value="${esc(label)}" ${label === cur ? 'selected' : ''}>${esc(text)}</option>`;
  const items = r.items
    .map(i => {
      const ct = i.category;
      const tag = ct ? ` — ${ct.nature} / ${ct.treatment}${chosen.has(i.key) ? ' (yours)' : ''}` : '';
      return `<option value="${esc(i.key)}">${esc(`${i.supplier || i.gstin} · ${i.booksNo || i.twoBNo}${tag}`)}</option>`;
    })
    .join('');
  const list = [...chosen].map(
    ([k, v]) =>
      `<tr><td>${esc(k)}</td><td>${esc(v.nature ?? '')}</td><td>${esc(v.treatment ?? '')}</td><td>${esc(v.position ?? '')}</td></tr>`,
  );
  return `<h3>GSTR-9 category</h3><p class="muted">Which GSTR-9 row an item belongs to and what happened to its credit. The tool chooses from the register, keywords in the supplier name and the 2B; change an item here. Leave a part empty to keep what the tool chose.</p>
  <div class="cs-drop"><label>Item <select id="catItem"><option value="">Choose an item…</option>${items}</select></label>
  <label>Nature <select id="catNature"><option value="">Keep</option>${NATURES.map(n => opt(n.label, undefined)).join('')}</select></label>
  <label>Treatment <select id="catTreat"><option value="">Keep</option>${TREATMENTS.map(t => opt(t.label, undefined, `${t.group}: ${t.label}`)).join('')}</select></label>
  <label>Correct position <select id="catPos"><option value="">Keep</option>${POSITIONS.map(p => opt(p.label, undefined)).join('')}</select></label>
  <button id="catSet">Save category</button> <button id="catClear" class="ghost">Back to the tool's choice</button></div>
  ${list.length ? `<table class="cs-list"><tr><th>Item</th><th>Nature</th><th>Treatment</th><th>Position</th></tr>${list.join('')}</table>` : ''}`;
}
export function suppliersPanel(c: Case, r: PurchasesResult): string {
  const alias = new Map(decisionsOf(c, 'purchases', 'supplier-alias').map(d => [d.key, String(d.value ?? '')]));
  const approx = r.names.filter(n => !n.exact);
  const exact = r.names.length - approx.length;
  const nameRows = approx.map(x => {
    const conf = alias.get(x.key);
    const cur = conf || x.cands[0]?.gstin || '';
    const cand = new Set(x.cands.map(k => k.gstin));
    const opts =
      `<option value="">${conf === '' ? 'Not in 2B' : 'Pick the supplier in 2B…'}</option>` +
      (x.cands.length
        ? `<optgroup label="Suggested">${x.cands.map(k => `<option value="${esc(k.gstin)}" ${k.gstin === cur ? 'selected' : ''}>${esc(k.name || k.gstin)} · ${esc(k.gstin)} · ${Math.round(k.score * 100)}%${k.invHits ? ` · ${k.invHits} invoice no. match` : ''}</option>`).join('')}</optgroup>`
        : '') +
      `<optgroup label="All suppliers in 2B">${r.suppliers2b
        .filter(k => !cand.has(k.gstin))
        .map(
          k =>
            `<option value="${esc(k.gstin)}" ${k.gstin === cur ? 'selected' : ''}>${esc(k.name || k.gstin)} · ${esc(k.gstin)}</option>`,
        )
        .join('')}</optgroup>`;
    const state = conf
      ? `<span class="tag">Confirmed: ${esc(conf)}</span> <button class="link" data-dec='${esc(JSON.stringify({ section: 'purchases', kind: 'supplier-alias', key: x.key, value: null }))}'>undo</button>`
      : conf === ''
        ? `<span class="tag">Not in 2B</span> <button class="link" data-dec='${esc(JSON.stringify({ section: 'purchases', kind: 'supplier-alias', key: x.key, value: null }))}'>undo</button>`
        : `<button data-alias-ok="${esc(x.key)}">Confirm</button> <button class="link" data-dec='${esc(JSON.stringify({ section: 'purchases', kind: 'supplier-alias', key: x.key, value: '' }))}'>${x.cands.length ? 'Not this supplier' : 'Not in 2B'}</button>`;
    return `<tr><td><b>${esc(x.name)}</b><div class="muted">${x.docs} invoice(s) · ITC ${esc(inr(x.tax))}</div></td>
      <td><select data-alias-pick="${esc(x.key)}" ${conf !== undefined ? 'disabled' : ''}>${opts}</select></td><td>${state}</td></tr>`;
  });
  const names = approx.length
    ? `<h3>Supplier names without a GSTIN</h3><p class="muted">${exact ? `${exact} name(s) match a 2B supplier exactly and need nothing. ` : ''}Pick the supplier these names are in GSTR-2B and confirm; the GSTIN is then used when matching.</p>
      <table class="cs-list"><tr><th>Name in the books</th><th>Supplier in GSTR-2B</th><th></th></tr>${nameRows.join('')}</table>`
    : '';
  // unregistered suppliers: one row per supplier of the register
  const marks = new Map(decisionsOf(c, 'purchases', 'urd').map(d => [d.key, String(d.value ?? 'URD')]));
  const sups = r.suppliers.map(s => ({ gstin: String(s[0]).startsWith('(') ? '' : String(s[0]), name: String(s[1] ?? '') }));
  const urdRows = sups.map(s => {
    const keys = urdKeys(s.gstin, s.name);
    const key = keys[0] ?? '';
    if (!key) return '';
    const cur = keys.map(k => marks.get(k)).find(Boolean) ?? '';
    const sel = (v: string, t: string) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t}</option>`;
    return `<tr><td>${esc(s.name)}</td><td>${esc(s.gstin || 'no GSTIN')}</td><td><select ${decAttr({ section: 'purchases', kind: 'urd', key: keys.find(k => marks.has(k)) ?? key })}>${sel('', 'Registered')}${sel('URD', 'Unregistered: reverse charge applies')}${sel('URDN', 'Unregistered: no reverse charge, no ITC')}</select></td></tr>`;
  });
  const urd = `<h3>Unregistered suppliers</h3><p class="muted">Tag a supplier that is not registered: its invoices are then not compared with 2B.</p>
    <table class="cs-list"><tr><th>Supplier</th><th>GSTIN</th><th>Registration</th></tr>${urdRows.join('') || '<tr><td colspan="3" class="muted">No suppliers yet.</td></tr>'}</table>`;
  return names + urd + categoryPanel(c, r);
}
