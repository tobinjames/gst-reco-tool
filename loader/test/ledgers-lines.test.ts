// Moving a books line to another bucket from the lines panel: the decision is keyed by the line itself, the engine puts the line
// in the new bucket, and the change still lands on the same line after a re-export that reorders the rows.
import assert from 'node:assert/strict';
import { setDecision, newCase } from '../src/case/commands';
import { decisionsOf } from '../src/case/decisions';
import { linesPanel } from '../src/app/ledgers/panels';
import { ledgersSection, type LedgersParsed } from '../src/app/ledgers/section';
import { deriveLedgers, lineSigOf, linesBehind } from '../src/engine/ledgers/section';
import { BUCKETS } from '../src/engine/ledgers/types';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const files = await classifyDir(new URL('../src/app/demo/flow/', import.meta.url).pathname);
const parsed: LedgersParsed = {
  portal: files.filter(f => f.kind === 'Portal ledger' && f.portal).map(f => ({ file: f.name, ledger: f.portal! })),
  books: files.filter(f => f.kind === 'Books ledger' && f.books).map(f => f.books!),
  threeB: [],
};
let c = newCase({ gstin: '32AAACJ1234K1Z5', fy: '2025-26' }, '0.21', 'tobin', T);
const run = (p = parsed) => deriveLedgers(ledgersSection.inputs(c, p));
const r = run();
const lines = linesBehind(r);
assert.ok(lines.length, 'the demo has differences nothing explains, with books lines behind them');
const e = lines[0];
const key = r.lineKey[e.id];
assert.ok(key && !key.startsWith('B:'), 'the line has a stable key, not its row');
assert.match(linesPanel(c, r), /Lines behind the differences/);

// move it
const target = BUCKETS.find(b => b.block === e.block && b.id !== e.bucket)!;
c = setDecision(c, { section: 'ledgers', kind: 'line-change', key }, { bucket: target.id, sig: lineSigOf(e) }, 'tobin', T);
const moved = run().flow.books.find(x => x.id === e.id)!;
assert.equal(moved.bucket, target.id);
assert.equal(moved.rule, 'changed by user');
assert.match(linesPanel(c, run()), /changed/);

// the same after a re-export that moves the rows
const flipped: LedgersParsed = {
  ...parsed,
  books: parsed.books.map(b => ({ ...b, lines: [...b.lines].reverse().map((l, i) => ({ ...l, row: i + 2 })) })),
};
const again = run(flipped);
const same = again.flow.books.find(x => lineSigOf(x) === lineSigOf(e) && x.line.party === e.line.party)!;
assert.notEqual(same.id, e.id, 'the row moved');
assert.equal(same.bucket, target.id, 'the change followed the line');
assert.equal(decisionsOf(c, 'ledgers', 'line-change').length, 1);
// taken back
c = setDecision(c, { section: 'ledgers', kind: 'line-change', key }, null, 'tobin', T);
assert.equal(run().flow.books.find(x => x.id === e.id)!.bucket, e.bucket);
console.log('ledgers-lines ok');
