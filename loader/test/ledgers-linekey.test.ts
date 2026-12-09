// Changes to ledger lines follow the line, not its row: after a corrected export reorders the rows, a change made under the old
// row-position key (`B:<file>#<row>`) is moved to the line's own key and still lands on the same line.
import assert from 'node:assert/strict';
import { decide, newCase } from '../src/case/commands';
import { decisionsOf } from '../src/case/decisions';
import { rekeyLineChanges } from '../src/app/ledgers/rekey';
import { ledgersSection, type LedgersParsed } from '../src/app/ledgers/section';
import { lineId, lineSig } from '../src/engine/ledgers/engine';
import { isLegacyLineKey, lineKeys } from '../src/engine/ledgers/linekey';
import type { BookFile } from '../src/engine/ledgers/types';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const files = await classifyDir(new URL('../src/app/demo/flow/', import.meta.url).pathname);
const books = files.find(f => f.kind === 'Books ledger')!.books!;
const mk = (b: BookFile, order: number[]): BookFile => ({
  ...b,
  lines: order.map((i, row) => ({ ...b.lines[i], row: row + 2 })), // a re-exported file: same lines, other positions
});
const n = books.lines.length;
const same = [...Array(n).keys()];
const target = same.find(i => books.lines[i].dr || books.lines[i].cr)!;
const line = books.lines[target];

// the stable key does not depend on the row, and two identical lines are told apart by their order
const k1 = lineKeys([books]).keyOf.get(lineId(line))!;
const flipped = mk(books, [...same].reverse());
const moved = flipped.lines.find(l => lineSig(l) === lineSig(line) && l.party === line.party)!;
assert.notEqual(lineId(moved), lineId(line), 'the row moved');
assert.equal(new Set([...lineKeys([books]).keyOf.values()]).size, n, 'every line has its own key');
const twin = { ...books, lines: [...books.lines, { ...line, row: 9999 }] };
assert.notEqual(lineKeys([twin]).keyOf.get(lineId(line)), lineKeys([twin]).keyOf.get('B:' + line.file + '#9999'));

// an old decision under the row key, with the signature an old workpaper stored beside it
let c = newCase({ gstin: '32AAACJ1234K1Z5', fy: '2025-26' }, '0.21', 'tobin', T);
const oldKey = lineId(line);
c = decide(c, { section: 'ledgers', kind: 'line-change', key: oldKey, value: { bucket: 'x', sig: lineSig(line) } }, 'tobin', T);
const out = rekeyLineChanges(c, [flipped], 'tobin', T);
const live = decisionsOf(out, 'ledgers', 'line-change');
assert.equal(live.length, 1);
assert.ok(!isLegacyLineKey(live[0].key), 'moved to a stable key');
assert.equal(live[0].key, lineKeys([flipped]).keyOf.get(lineId(moved)));
assert.equal(out.decisions.length, 3, 'the old decision is undone and a new one made: the history shows it');
const parsed = (b: BookFile): LedgersParsed => ({ books: [b], portal: [], threeB: [] });
assert.equal(ledgersSection.inputs(out, parsed(flipped)).overrides[lineId(moved)]?.bucket, 'x', 'the change is on the same line');
assert.equal(Object.keys(ledgersSection.inputs(out, parsed(books)).overrides).length, 1);
assert.equal(live[0].key, k1, 'and the key is the same in the original export');
// moving again changes nothing
assert.equal(rekeyLineChanges(out, [flipped], 'tobin', T), out);

// a line that is gone: the change stays and is not applied to whatever now sits at that row
const gone = { ...books, lines: books.lines.filter((_, i) => i !== target) };
const c2 = rekeyLineChanges(c, [gone], 'tobin', T);
assert.equal(c2, c, 'nothing moved');
assert.equal(Object.keys(ledgersSection.inputs(c2, parsed(gone)).overrides).length, 0, 'it does not land on a different line');
console.log('ledgers-linekey ok');
