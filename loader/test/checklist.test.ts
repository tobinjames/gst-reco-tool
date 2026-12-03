// Client checklist: missing months between the first and last month loaded, missing required files, tabs that need attention.
import assert from 'assert/strict';
import { checklistHtml, periodsOfFy, todoOf } from '../src/checklist';

const ps = periodsOfFy('2025-26');
assert.equal(ps[0], '042025');
assert.equal(ps[11], '032026');
const f = (kind: string, ...periods: string[]) => ({ kind, name: kind + periods.join(), periods });
const none = { itc: null, flow: null, revenue: null, annual: null, filing: null };
const base = {
  gstin: '32AAAAA0000A1Z5',
  legal: 'Demo Co',
  fy: '2025-26',
  otherGstin: 0,
  status: none,
};
// 2B for Apr, Jun, Jul: May is missing; nothing else loaded
const a = todoOf({ ...base, files: [f('GSTR-2B', ps[0]), f('GSTR-2B', ps[2]), f('GSTR-2B', ps[3])] });
assert.ok(a.some(t => t.text === 'GSTR-2B: missing May'));
assert.ok(
  a.some(t => /Input Reco: add Purchase register/.test(t.text)),
  'a required file is not loaded',
);
assert.ok(!a.some(t => /GSTR-3B PDFs/.test(t.text)), 'optional files are not asked for');
// a quarterly GSTR-1 covers three months; a tab that needs attention is listed
const b = todoOf({
  ...base,
  files: [f('GSTR-1', ps[0], ps[1], ps[2])],
  status: { ...none, revenue: { level: 'bad', text: '3 statements unexplained' } },
});
assert.ok(!b.some(t => t.text.startsWith('GSTR-1: missing')));
assert.ok(b.some(t => t.tab === 'revenue' && /3 statements unexplained/.test(t.text)));
// everything in place: nothing to do
const full = todoOf({
  ...base,
  files: [
    f('GSTR-2B', ...ps),
    f('GSTR-1', ...ps),
    f('GSTR-3B', ...ps),
    f('Register'),
    f('Portal ledger'),
    f('Books ledger'),
    f('Workbook'),
  ],
  status: { itc: { level: 'ok', text: 'ok' }, flow: null, revenue: null, annual: null, filing: null },
});
assert.deepEqual(full, []);
const html = checklistHtml({ ...base, files: [f('GSTR-2B', ps[0]), f('GSTR-2B', ps[2])] });
assert.match(html, /Demo Co/);
assert.match(html, /1 of 12|2 of 12/);
assert.match(html, /cv miss/);
console.log('checklist ok');
