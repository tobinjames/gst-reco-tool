// filing/common: contract and MemoryStore rules (stable ids, no deletion, locked periods, append-only sign-off, doc in step)
// Run: npx tsx test/filing-store.test.ts (or npm test for all)
import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { LockedPeriodError, MemoryStore, TABLES, TABLE_NAMES, contractMarkdown } from '../src/filing/common';

const rejects = async (p: Promise<unknown>, re: RegExp | (new (...a: any[]) => Error)) =>
  p.then(
    () => assert.fail('expected a rejection'),
    e => (re instanceof RegExp ? assert.match(String(e.message), re) : assert.ok(e instanceof re)),
  );

// contract sanity: ids and period columns exist in their own table, no duplicate columns
for (const t of TABLE_NAMES) {
  const d = TABLES[t];
  assert.equal(new Set(d.columns).size, d.columns.length, `${t}: duplicate column`);
  for (const c of [d.idColumn, d.periodColumn, d.statusColumn])
    if (c) assert.ok(d.columns.includes(c), `${t}: ${c} is not a column`);
}

const s = new MemoryStore(() => '2026-12-01T00:00:00Z');
const [a, b] = await s.appendRows('Sales', [
  { 'Return Period': '112026', 'Section Code': 'b2b', 'Doc No': 'INV1', 'Taxable Value': 100 },
  { 'Return Period': '112026', 'Section Code': 'b2cs', 'Doc No': 'INV2', 'Taxable Value': 50 },
]);
assert.deepEqual([a['Row Id'], b['Row Id']], ['S000001', 'S000002']);
assert.equal(a.Status, 'Draft');
await rejects(s.appendRows('Sales', [{ 'Row Id': 'S000001', 'Return Period': '112026' }]), /already exists/);
await rejects(s.appendRows('Sales', [{ Nope: 1 }]), /unknown column/);
await rejects(s.updateRow('Sales', 'S000001', { 'Row Id': 'S9' }), /id of a row cannot change/);

// edit and void while open; void keeps the row
await s.updateRow('Sales', 'S000001', { 'Taxable Value': 120 });
await s.voidRow('Sales', 'S000002');
const rows = await s.readRows('Sales');
assert.equal(rows.length, 2);
assert.equal(rows[0]['Taxable Value'], 120);
assert.equal(rows[1].Status, 'Void');
await rejects(s.voidRow('Purchases', 'P1'), /cannot be voided/);

// reads are copies
rows[0]['Taxable Value'] = 1;
assert.equal((await s.readRows('Sales'))[0]['Taxable Value'], 120);

// filing GSTR-1 locks the period for good
await s.lockPeriod('112026', 'gstr1');
assert.ok(await s.isLocked('112026', 'gstr1'));
assert.ok(!(await s.isLocked('112026', 'gstr3b')));
await rejects(s.updateRow('Sales', 'S000001', { 'Taxable Value': 1 }), LockedPeriodError);
await rejects(s.voidRow('Sales', 'S000001'), LockedPeriodError);
await rejects(s.appendRows('Sales', [{ 'Return Period': '112026' }]), LockedPeriodError);
const [c] = await s.appendRows('Sales', [{ 'Return Period': '122026', 'Section Code': 'b2b' }]); // next period is open
await rejects(s.updateRow('Sales', c['Row Id'], { 'Return Period': '112026' }), LockedPeriodError); // cannot move into it
const locked = (await s.readRows('Sales', r => r['Return Period'] === '112026'))[0];
assert.equal(locked.Status, 'Filed');
assert.equal(locked.Locked, 'Y');
// the filed GSTR-1 does not lock 3B working of the same period
await s.appendRows('GSTR3B', [{ 'Return Period': '112026', Table: '3.1', 'Row Key': 'a', 'Prepared Value': 1 }]);
await s.lockPeriod('112026', 'gstr3b');
await rejects(s.appendRows('GSTR3B', [{ 'Return Period': '112026', Table: '3.1', 'Row Key': 'b' }]), LockedPeriodError);
assert.deepEqual(await s.listPeriods(), ['112026', '122026']);
const per = (await s.readRows('Periods'))[0];
assert.equal(per['GSTR-1 Status'], 'Filed');
assert.equal(per['GSTR-3B Status'], 'Filed');

// generated ids per table, supplied ids required where there is no prefix
const [m] = await s.appendRows('Match', [{ 'Purchase Row Ids': 'P000001', '2B Row Ids': 'B000001', Basis: 'invoice no.' }]);
assert.equal(m['Match Code'], 'M0001');
await rejects(s.appendRows('ITC', [{ Suggested: 'Blocked 17(5)' }]), /needs Row Id/);

// sign-off log: append-only, numbered, time set by the store
const e1 = await s.appendSignOff({ Person: 'A', Role: 'Preparer', Action: 'Marked prepared', Period: '112026' });
const e2 = await s.appendSignOff({ Person: 'B', Role: 'Reviewer', Action: 'Marked reviewed', Period: '112026' });
assert.deepEqual([e1.Seq, e2.Seq, e1['Date-Time']], [1, 2, '2026-12-01T00:00:00Z']);
await rejects(s.appendRows('SignOff', [{ Person: 'x' }]), /appendSignOff/);
await rejects(s.updateRow('SignOff', 1, { Person: 'x' }), /append-only/);

// snapshot carries the schema version and every table that has rows
const snap = await s.exportSnapshot();
assert.equal(snap.schema, '1.0');
assert.ok(snap.tables.Sales.length === 3 && snap.tables.SignOff.length === 2);

// the contract document in docs/ is generated from contract.ts: regenerate with scripts/filing-contract-doc.ts
const doc = readFileSync(new URL('../../docs/filing-tool/workbook-contract.md', import.meta.url), 'utf8');
assert.equal(
  doc,
  contractMarkdown(),
  'docs/filing-tool/workbook-contract.md is out of date: run npx tsx scripts/filing-contract-doc.ts',
);

console.log('filing-store tests passed');
