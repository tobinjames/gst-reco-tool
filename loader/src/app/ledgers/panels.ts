// The lines panel of the GST ledgers screen: the books lines behind the differences nothing explains, each with the bucket and the
// month the engine put it in, and controls to move it. A change is a `line-change` decision keyed by the line itself (its date,
// voucher, account, party and amounts), so it still applies to the same line when the ledger is exported again.
import { decisionsOf } from '../../case/decisions';
import type { Case } from '../../case/types';
import { bucketLabel, type LineOverride } from '../../engine/ledgers/engine';
import { linesBehind, lineSigOf, type LedgersResult } from '../../engine/ledgers/section';
import { BUCKETS, monthsOf } from '../../engine/ledgers/types';
import { MON3, esc, inr } from '../../lib/util';

const monthName = (m: string) => `${MON3[+m.slice(5) - 1]} ${m.slice(2, 4)}`;
const MAX = 150;
export function linesPanel(c: Case, r: LedgersResult): string {
  const lines = linesBehind(r);
  if (!lines.length) return '';
  const changes = new Map(decisionsOf(c, 'ledgers', 'line-change').map(d => [d.key, d.value as LineOverride]));
  const months = monthsOf(c.client.fy);
  const rows = lines.slice(0, MAX).map(e => {
    const key = r.lineKey[e.id];
    if (!key) return '';
    const ov = changes.get(key);
    const l = e.line;
    const buckets = BUCKETS.filter(b => b.block === e.block);
    const meta = JSON.stringify({ key, sig: lineSigOf(e) });
    return `<tr data-line='${esc(meta)}'><td>${esc(l.date)}</td><td>${esc(l.vchType)} ${esc(l.vchNo)}</td><td>${esc(l.account)}${l.party ? `<div class="muted">${esc(l.party)}</div>` : ''}<div class="muted">${esc(l.narration)}</div></td>
      <td class="num">${l.dr ? esc(inr(l.dr)) : ''}</td><td class="num">${l.cr ? esc(inr(l.cr)) : ''}</td>
      <td><select class="lnBucket"><option value="">${esc(bucketLabel(e.auto))}</option>${buckets.map(b => `<option value="${b.id}" ${ov?.bucket === b.id ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}</select>${ov ? ' <span class="tag">changed</span>' : ''}</td>
      <td><select class="lnMonth"><option value="">${esc(monthName(e.line.date ? e.month : e.month))}</option>${months.map(m => `<option value="${m}" ${ov?.period === m ? 'selected' : ''}>${esc(monthName(m))}</option>`).join('')}</select></td>
      <td><input class="lnRemark" placeholder="Why" value="${esc(ov?.remark ?? '')}"></td></tr>`;
  });
  return `<h3>Lines behind the differences</h3><p class="muted">The books lines that nothing explains. Move a line to the bucket or month it belongs in; the first choice in each list is what the tool decided.</p>
  <table class="cs-list"><tr><th>Date</th><th>Voucher</th><th>Account</th><th>Debit</th><th>Credit</th><th>Bucket</th><th>Counted in</th><th>Remark</th></tr>${rows.join('')}</table>
  ${lines.length > MAX ? `<p class="muted">${lines.length - MAX} more lines not shown.</p>` : ''}`;
}
