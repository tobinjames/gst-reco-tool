// The revenue statements on the Sales screen: what turns the sales register into GSTR-1 and GSTR-1 into GSTR-3B, the reason for
// each difference, the month small (B2C) sales were reported in, and customers named without a GSTIN. Pure: case and results in,
// HTML out. Choices are `data-dec` controls recorded as decisions by the shell.
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import { REV_CLASSES, REV_CLASS_LABEL } from '../../engine/books/revledgers';
import { CUST_HOW } from '../../engine/sales/customers';
import { CATS, REASONS, catLabel, type StLine } from '../../engine/sales/engine';
import type { SalesResult } from '../../engine/sales/section';
import { MON3, esc, inr } from '../../lib/util';

const monthName = (m: string) => (m ? `${MON3[+m.slice(5) - 1]} ${m.slice(2, 4)}` : '');
const attr = (d: { kind: string; key: string; wrap?: string }) => `data-dec='${esc(JSON.stringify({ section: 'sales', ...d }))}'`;
const stRows = (lines: StLine[]) =>
  lines
    .map(
      l =>
        `<tr class="${l.kind === 'unexplained' ? 'orphan' : ''}"><td>${l.kind === 'start' || l.kind === 'end' ? `<b>${esc(l.label)}</b>` : esc(l.label)}${l.hint ? `<div class="muted">${esc(l.hint)}</div>` : ''}${l.action && l.kind !== 'start' && l.kind !== 'end' ? `<div class="muted">${esc(l.action)}</div>` : ''}</td><td class="num">${esc(inr(l.amt[0]))}</td><td class="num">${esc(inr(l.amt[1]))}</td><td class="num">${l.count || ''}</td></tr>`,
    )
    .join('');
export function statementPanel(c: Case, r: SalesResult): string {
  const st = r.statement;
  if (!st) return '';
  const mine = new Map(decisionsOf(c, 'sales', 'reason').map(d => [d.key, (d.value as { r?: string }).r ?? '']));
  const b2cChoice = new Map(decisionsOf(c, 'sales', 'b2c-month').map(d => [d.key, String(d.value ?? '')]));
  const table = (t: string, lines: StLine[]) =>
    `<h3>${esc(t)}</h3><table class="cs-list"><tr><th>Line</th><th>Taxable value</th><th>Tax</th><th>Items</th></tr>${stRows(lines) || '<tr><td colspan="4" class="muted">Nothing to show.</td></tr>'}</table>`;
  const open = st.items.filter(i => i.status !== 'Matched' && i.kind !== 'excl').slice(0, 150);
  const reasonOpts = (cur: string) =>
    `<option value="">The tool's reason</option>${REASONS.filter(x => x.code !== 'MATCHED')
      .map(x => `<option value="${x.code}" ${cur === x.code ? 'selected' : ''}>${esc(x.label)}</option>`)
      .join('')}`;
  const itemRows = open.map(i => {
    const cur = mine.get(i.id) ?? '';
    const reason = `<select ${attr({ kind: 'reason', key: i.id, wrap: 'r' })}>${reasonOpts(cur)}</select>`;
    const b2c =
      i.kind === 'b2c' && i.hasB
        ? `<select ${attr({ kind: 'b2c-month', key: i.id.split('~')[0] })}><option value="">B2CS month: ${esc(monthName(i.b2cDefault) || 'none')} (tool)</option><option value="-" ${b2cChoice.get(i.id.split('~')[0]) === '' ? 'selected' : ''}>Not in B2CS</option>${st.months
            .map(
              m =>
                `<option value="${m.ym}" ${b2cChoice.get(i.id.split('~')[0]) === m.ym ? 'selected' : ''}>${esc(monthName(m.ym))}</option>`,
            )
            .join('')}</select>`
        : '';
    return `<tr><td>${esc(i.party)}<div class="muted">${esc(i.gstin)}</div></td><td>${esc(i.bNo || i.gNo)}</td><td>${esc(i.status)}</td><td class="num">${esc(inr(i.b[1]))}</td><td class="num">${esc(inr(i.g[1]))}</td><td>${reason}${b2c ? '<br>' + b2c : ''}</td></tr>`;
  });
  const chosen = new Map(decisionsOf(c, 'sales', 'customer-match').map(d => [d.key, String(d.value ?? '')]));
  const custRows = (r.customers ?? [])
    .filter(x => x.sug)
    .map(x => {
      const cur = chosen.get(x.key);
      const opts =
        `<option value="">${x.gstin === undefined ? 'Not decided' : "The tool's choice"}</option><option value="-" ${cur === '' ? 'selected' : ''}>Unregistered (B2C)</option>` +
        x
          .sug!.cands.map(
            k =>
              `<option value="${esc(k.gstin)}" ${cur === k.gstin ? 'selected' : ''}>${esc(k.name || k.gstin)} · ${esc(k.gstin)} · ${Math.round(k.score * 100)}%${k.invHits ? ` · ${k.invHits} invoice(s) agree` : ''}</option>`,
          )
          .join('');
      const now = x.gstin === undefined ? 'left for you' : x.gstin === '' ? 'unregistered' : x.gstin;
      return `<tr><td><b>${esc(x.name)}</b><div class="muted">${x.docs} invoice(s)</div></td><td>${esc(now)}${x.how ? `<div class="muted">${esc(CUST_HOW[x.how as keyof typeof CUST_HOW] ?? x.how)}${x.detail ? ': ' + esc(x.detail) : ''}</div>` : ''}</td><td><select ${attr({ kind: 'customer-match', key: x.key })}>${opts}</select></td></tr>`;
    });
  // books documents the tool did not take as ordinary B2B sales, or that the person re-categorised: where a wrong category is found
  const catChoice = new Map(decisionsOf(c, 'sales', 'sales-category').map(d => [d.key, d.value as { t?: string }]));
  const docs = st.docs.filter(d => d.changed || d.cat !== 'B2B').slice(0, 150);
  const docRows = docs.map(d => {
    const cur = catChoice.get(d.key)?.t ?? '';
    return `<tr><td>${esc(d.no)}</td><td>${esc(d.party)}<div class="muted">${esc(d.gstin)}</div></td><td class="num">${esc(inr(d.tax))}</td>
      <td>${esc(catLabel(d.cat))}${d.changed ? ' <span class="tag">yours</span>' : ''}<div class="muted">${esc(d.why)}</div></td>
      <td><select ${attr({ kind: 'sales-category', key: d.key, wrap: 't' })}><option value="">The tool's category</option>${CATS.map(x => `<option value="${x.code}" ${cur === x.code ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></td></tr>`;
  });
  const cats = docRows.length
    ? `<h3>Categories of books documents</h3><p class="muted">How the tool took each document that is not an ordinary B2B sale. Change it when the register's own category is wrong.</p>
  <table class="cs-list"><tr><th>Document</th><th>Customer</th><th>Tax</th><th>Category in use</th><th>Your choice</th></tr>${docRows.join('')}</table>`
    : '';
  const klass = new Map(decisionsOf(c, 'sales', 'revenue-class').map(d => [d.key, String(d.value)]));
  const ledgerRows = (r.gl?.ledgers ?? []).map(
    l => `<tr><td>${esc(l.name)}</td><td class="num">${esc(inr(l.dr))}</td><td class="num">${esc(inr(l.cr))}</td><td>${l.guess ? esc(REV_CLASS_LABEL[l.guess]) : '<span class="muted">no guess</span>'}</td>
      <td><select ${attr({ kind: 'revenue-class', key: l.name })}><option value="">${l.guess ? "The tool's class" : 'Not classed'}</option>${REV_CLASSES.map(k => `<option value="${k}" ${klass.get(l.name) === k ? 'selected' : ''}>${esc(REV_CLASS_LABEL[k])}</option>`).join('')}</select></td></tr>`,
  );
  const glNote = r.gl
    ? `<h3>Revenue ledgers (sales read from the ledger dump)</h3><p class="muted">No sales register is loaded, so the invoices are read from the ledger dump. Say which ledgers are sales and what kind. ${r.gl.unclassed ? `${r.gl.unclassed} invoice(s) are on a ledger not classed yet and are taken as taxable sales. ` : ''}${r.gl.noGstin ? `${r.gl.noGstin} taxable invoice(s) have a customer without a GSTIN in the dump. ` : ''}</p>
      <table class="cs-list"><tr><th>Ledger</th><th>Debit</th><th>Credit</th><th>Tool's guess</th><th>Your class</th></tr>${ledgerRows.join('')}</table>`
    : '';
  return `<h2>Revenue statements</h2>${glNote}
  ${st.checks.length ? st.checks.map(k => `<div class="cs-msg">${esc(k.msg)}</div>`).join('') : ''}
  ${table('Books to GSTR-1', st.st1)}${table('GSTR-1 to GSTR-3B', st.st2)}
  ${custRows.length ? `<h3>Customers without a GSTIN</h3><p class="muted">The tool names a customer from GSTR-1, your customer list and the same name elsewhere in the books. Change it here if it is wrong, or say the customer is unregistered.</p><table class="cs-list"><tr><th>Customer</th><th>GSTIN now</th><th>Your choice</th></tr>${custRows.join('')}</table>` : ''}
  ${cats}
  <h3>Differences and their reasons</h3><p class="muted">Pick the reason for a difference when the tool's is not right. Matched documents are not listed.</p>
  <table class="cs-list"><tr><th>Customer</th><th>Invoice</th><th>Status</th><th>Tax in books</th><th>Tax in GSTR-1</th><th>Reason</th></tr>${itemRows.join('') || '<tr><td colspan="6" class="muted">No differences.</td></tr>'}</table>`;
}
