// The decision log of the Review & export screen: what became of each decision, and the screen escapes what people typed.
import assert from 'node:assert/strict';
import { addNote, decide, markReviewed, newCase, undo } from '../src/case/commands';
import { decisionLog, reviewHtml } from '../src/app/shell/review';

const T = '2026-12-09T10:00:00Z';
let c = newCase({ gstin: '27AABCS1234F1Z5', fy: '2025-26' }, '0.21', 'tobin', T);
c = decide(c, { section: 'purchases', kind: 'ineligible', key: 'a|1' }, 'tobin', T); // d1
c = decide(c, { section: 'purchases', kind: 'ineligible', key: 'a|1', value: 'second' }, 'tobin', T); // d2 replaces d1
c = decide(c, { section: 'purchases', kind: 'blocked', key: 'b|2' }, 'tobin', T); // d3
c = undo(c, 'd3', 'tobin', T); // d4
let st = decisionLog(c).map(x => `${x.d.id}:${x.state}:${x.undoable}`);
assert.deepEqual(st, ['d1:replaced:false', 'd2:in force:true', 'd3:undone:false', 'd4:undo:true']);
c = undo(c, 'd4', 'tobin', T); // d5: the undo is undone, so d3 is back
st = decisionLog(c).map(x => `${x.d.id}:${x.state}:${x.undoable}`);
assert.deepEqual(st, ['d1:replaced:false', 'd2:in force:true', 'd3:in force:true', 'd4:undo:false', 'd5:undo:true']);

c = addNote(c, 'purchases', '<script>alert(1)</script> & more', 'tobin', T);
c = markReviewed(c, 'purchases', undefined, true, 'tobin', T);
const html = reviewHtml(c);
assert.ok(!html.includes('<script>'), 'typed text is escaped');
assert.ok(html.includes('&lt;script&gt;'));
assert.match(html, /Reviewed/);
assert.equal((html.match(/data-undo=/g) ?? []).length, 3, 'd2, d3 and d5 can be undone');
console.log('review-log ok');
