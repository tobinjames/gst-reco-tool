// The Case model: commands, undo, the case file's JSON, and migration of old workpaper state with a round trip back to the old keys.
import assert from 'node:assert/strict';
import { addFiles, addNote, decide, isReviewed, markReviewed, newCase, replaceFile, undo } from '../src/case/commands';
import { decisionsOf, effective, toEngineDecisions } from '../src/case/decisions';
import { CASE_FORMAT, NewerCaseError, caseFromJson, caseToJson } from '../src/case/format';
import type { DecisionKind } from '../src/case/types';
import { fromLegacyState, toLegacyKeys } from '../src/case/legacy';

const T = '2026-12-09T10:00:00Z';
const mk = () => newCase({ gstin: '27AABCS1234F1Z5', fy: '2025-26', name: 'Demo Traders' }, '0.21', 'tobin', T);

// ---- commands do not touch the case they are given, and record history
{
  const c0 = mk();
  const c1 = addFiles(
    c0,
    [{ name: 'a.json', kind: 'GSTR-2B', source: 'portal', periods: ['042025'], hash: 'h1', where: 'folder' }],
    'tobin',
    T,
  );
  assert.equal(c0.files.length, 0);
  assert.equal(c1.files.length, 1);
  assert.equal(c1.files[0].id, 'f1');
  assert.equal(
    addFiles(
      c1,
      [{ name: 'a-copy.json', kind: 'GSTR-2B', source: 'portal', periods: ['042025'], hash: 'h1', where: 'folder' }],
      'tobin',
      T,
    ).files.length,
    1,
    'same content is not added twice',
  );
  const c2 = replaceFile(
    c1,
    'f1',
    { name: 'a2.json', kind: 'GSTR-2B', source: 'portal', periods: ['042025'], hash: 'h2', where: 'folder' },
    'tobin',
    T,
  );
  assert.deepEqual(
    c2.files.map(f => [f.id, f.status]),
    [
      ['f1', 'replaced'],
      ['f2', 'confirmed'],
    ],
  );
  assert.ok(c2.history.length > c1.history.length);
  assert.throws(() => undo(c0, 'd9', 'x', T), /No decision d9/);
  const r = markReviewed(c0, 'purchases', '2025-04', true, 'tobin', T);
  assert.equal(isReviewed(r, 'purchases', '2025-04'), true);
  assert.equal(isReviewed(markReviewed(r, 'purchases', '2025-04', false, 'tobin', T), 'purchases', '2025-04'), false);
  assert.equal(addNote(c0, 'itc:review', 'check Mar', 'tobin', T).notes[0].id, 'n1');
}

// ---- undo: the last decision wins, an undone one is out, undoing the undo brings it back
{
  let c = mk();
  c = decide(c, { section: 'purchases', kind: 'keep-apart', key: 'B1' }, 'a', T); //   d1
  c = decide(c, { section: 'purchases', kind: 'category', key: 'B1', value: { nature: 'goods' } }, 'a', T); // d2
  c = decide(c, { section: 'purchases', kind: 'category', key: 'B1', value: { nature: 'services' } }, 'a', T); // d3 replaces d2
  assert.deepEqual(
    decisionsOf(c, 'purchases', 'category').map(d => d.value),
    [{ nature: 'services' }],
  );
  c = undo(c, 'd3', 'a', T); //                                                                    d4 undoes d3: d2 is the last again
  assert.deepEqual(
    decisionsOf(c, 'purchases', 'category').map(d => d.value),
    [{ nature: 'goods' }],
  );
  c = undo(c, 'd4', 'a', T); //                                                                    d5 undoes the undo: d3 is back
  assert.deepEqual(
    decisionsOf(c, 'purchases', 'category').map(d => d.value),
    [{ nature: 'services' }],
  );
  c = undo(c, 'd1', 'a', T);
  assert.equal(decisionsOf(c, 'purchases', 'keep-apart').length, 0);
  assert.equal(effective(c.decisions).length, 1);
  assert.equal(c.decisions[0].id, 'd1', 'ids are counters: the same commands give the same ids');
}

// ---- the adapter hands the engines what they take today
{
  let c = mk();
  const d = (kind: DecisionKind, key: string, value?: unknown) =>
    (c = decide(c, { section: 'purchases', kind, key, value }, 'a', T));
  d('match', 'M1', { b: ['B1', 'B2'], r: ['R1'] });
  d('keep-apart', 'B3');
  d('rcm', 'B4');
  d('ineligible', 'B5');
  d('blocked', 'B6');
  d('urd', 'SUP1', 'URD');
  d('urd', 'SUP2', 'URDN');
  d('category', 'B7', { treatment: 'x' });
  c = decide(c, { section: 'sales', kind: 'keep-apart', key: 'S1' }, 'a', T);
  const p = toEngineDecisions(c, 'purchases');
  assert.deepEqual([...p.manual.get('M1')!.b], ['B1', 'B2']);
  assert.deepEqual([...p.keepApart], ['B3']);
  assert.deepEqual([...p.rcm!].sort(), ['B4', 'BLOCKED:B6', 'INELIG:B5', 'URD:SUP1', 'URDN:SUP2']);
  assert.deepEqual(p.cat!.get('B7'), { treatment: 'x' });
  assert.deepEqual([...toEngineDecisions(c, 'sales').keepApart], ['S1']);
}

// ---- the case file round trips; a newer file is refused; an older one is migrated
{
  let c = mk();
  c = decide(c, { section: 'sales', kind: 'reason', key: 'k', value: 'timing' }, 'a', T);
  assert.deepEqual(caseFromJson(caseToJson(c)), c);
  assert.throws(() => caseFromJson(JSON.stringify({ ...c, format: CASE_FORMAT + 1, app: '9.9' })), NewerCaseError);
  assert.equal(caseFromJson(JSON.stringify({ ...c, format: 1 }), { 1: x => ({ ...x, migrated: true }) }, 2).format, 2);
  assert.throws(() => caseFromJson(JSON.stringify({ ...c, format: 1 }), {}, 2), /No migration from case format 1/);
}

// ---- old workpaper state: every key family comes into the case and goes back out unchanged
{
  const g = '27AABCS1234F1Z5';
  const fy = '2025-26';
  const keys: Record<string, unknown> = {
    'jjset:itc': { tol: 1, preset: 'strict' },
    'jjign:itc': { 'old.json': true },
    'jjnote:itc:review:27AABCS1234F1Z5:2025-26': 'check March',
    jjalias: { 'ABC TRADERS': '29AAAAA0000A1Z5', XYZ: '' },
    [`jjurd:${g}`]: { SUP1: 'URD', SUP2: 'URDN' },
    [`jjrev:cls:${g}`]: { 'Sales A/c': 'sales' },
    [`jjrev:cust:${g}`]: { 'Cust Ltd': 'Customer Limited' },
    [`jjflow:acc:${g}`]: { 'Input CGST': 'itc-cgst' },
    [`jjrev:${g}:${fy}`]: {
      user: { reasons: { r1: 'timing' }, b2c: { '2025-04': 100 }, cat: { s1: 'exempt' }, other: 1 },
      audit: [{ a: 1 }],
      imported: ['x.xlsx'],
    },
    [`jjflow:${g}:${fy}`]: {
      ov: { 'B:f#2': { to: '2025-05' } },
      bal: { books: { a: 1 }, portal: {} },
      from: '2025-04',
      to: '2026-03',
      audit: [],
    },
    [`jjgl:${g}`]: { roles: { 'Input CGST': 'itc' }, types: {}, vouchers: { v1: 'skip' }, from: '', to: '' },
    'jjmap:purchases:abc': { date: 'Date' },
    jjftype: { 'x.pdf': 'GSTR-3B' },
    'jjrev:empty': { whatever: [] }, // not a family: kept exactly
  };
  const st = { tab: 'revenue' as const, gstin: g, fy, legal: 'Demo Traders', savedAt: T, keys, app: '0.20' };
  const c = fromLegacyState(st);
  assert.equal(c.client.name, 'Demo Traders');
  assert.equal(decisionsOf(c, 'sales', 'reason')[0].value, 'timing');
  assert.equal(decisionsOf(c, 'ledgers', 'line-change')[0].key, 'B:f#2'); // positional key, kept as it was (listed in case-decisions.md)
  assert.equal(c.notes[0].scope, 'itc:review');
  assert.deepEqual(toLegacyKeys(c), keys, 'nothing lost on the way in and out');
  // undo of an imported decision shows in the keys, and a second workpaper adds to the same case
  const c2 = undo(c, decisionsOf(c, 'sales', 'reason')[0].id, 'tobin', T);
  assert.deepEqual((toLegacyKeys(c2)[`jjrev:${g}:${fy}`] as { user: { reasons: unknown } }).user.reasons, {});
  const c3 = fromLegacyState(
    { ...st, tab: 'itc', keys: { jjalias: { 'ABC TRADERS': '29BBBBB0000B1Z5', NEW: '07CCCCC0000C1Z5' } } },
    c,
  );
  assert.deepEqual(
    toLegacyKeys(c3).jjalias,
    { 'ABC TRADERS': '29BBBBB0000B1Z5', XYZ: '', NEW: '07CCCCC0000C1Z5' },
    'later workpaper wins, entry by entry',
  );
  assert.throws(() => fromLegacyState({ ...st, fy: '2024-25' }, c), /is for/);
}
console.log('  case: ok');
