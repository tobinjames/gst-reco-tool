// Input Reco fixes from a Tally client (FY 2025-26):
// 1. Debit Note vouchers that reverse GST through the plain "CGST"/"SGST" ledgers (Output tax) become debit-note documents
// 2. GST ledgers are guessed from how they are used (CGST 18% debited on purchases = input), a mixed one is "not sure"
// 4. "Strong" supplier matches need a close name AND an invoice no.; control / bank / round-off ledgers are never suppliers
import assert from 'assert/strict';
import { accountsOf, guessByUse, parseBooks } from '../src/engine/parse/flowbooks';
import { GlCtl, effectiveAccMap, purchasesFromGl, typeUse } from '../src/engine/books/glpurchases';
import { isQrmp, isQuarterEnd } from '../src/engine/purchases/qrmp';
import { NOT_A_SUPPLIER, isStrong, supplierSuggestions } from '../src/engine/purchases/suppliers';

const H = ['voucher_id', 'vch_type', 'date', 'vouchernumber', 'partyname', 'gl_account', 'amount', 'narration'];
// Tally: debit negative, credit positive
const L: [string, string, string, string, string, string, number][] = [
  // purchase with rate-wise ledgers
  ['p1', 'Purchase', '2025-04-02', 'P1', 'Alpha', 'Alpha', 1180],
  ['p1', 'Purchase', '2025-04-02', 'P1', 'Alpha', 'Purchase GST 18%', -1000],
  ['p1', 'Purchase', '2025-04-02', 'P1', 'Alpha', 'CGST 18%', -90],
  ['p1', 'Purchase', '2025-04-02', 'P1', 'Alpha', 'SGST 18%', -90],
  ['p2', 'Purchase', '2025-04-03', 'P2', 'Beta', 'Beta', 2360],
  ['p2', 'Purchase', '2025-04-03', 'P2', 'Beta', 'Purchase GST 18%', -2000],
  ['p2', 'Purchase', '2025-04-03', 'P2', 'Beta', 'CGST 18%', -180],
  ['p2', 'Purchase', '2025-04-03', 'P2', 'Beta', 'SGST 18%', -180],
  // sales through the plain CGST / SGST ledgers
  ['s1', 'Sales', '2025-04-04', 'S1', 'Buyer', 'Buyer', -1180],
  ['s1', 'Sales', '2025-04-04', 'S1', 'Buyer', 'Sales GST 18%', 1000],
  ['s1', 'Sales', '2025-04-04', 'S1', 'Buyer', 'CGST', 90],
  ['s1', 'Sales', '2025-04-04', 'S1', 'Buyer', 'SGST', 90],
  ['s2', 'Sales', '2025-04-05', 'S2', 'Buyer', 'Buyer', -1180],
  ['s2', 'Sales', '2025-04-05', 'S2', 'Buyer', 'Sales GST 18%', 1000],
  ['s2', 'Sales', '2025-04-05', 'S2', 'Buyer', 'CGST', 90],
  ['s2', 'Sales', '2025-04-05', 'S2', 'Buyer', 'SGST', 90],
  // a set-off journal debits the plain ledgers too
  ['j1', 'Journal', '2025-04-30', '1', '', 'CGST', -180],
  ['j1', 'Journal', '2025-04-30', '1', '', 'SGST', -180],
  ['j1', 'Journal', '2025-04-30', '1', '', 'CGST Receivable', 360],
  // a purchase return booked as a Debit Note: Dr supplier, Cr purchase returns, Cr plain CGST / SGST (Output tax)
  ['d1', 'Debit Note', '2025-04-10', 'D1', 'Alpha', 'Alpha', -118],
  ['d1', 'Debit Note', '2025-04-10', 'D1', 'Alpha', 'Purchase GST Returns', 100],
  ['d1', 'Debit Note', '2025-04-10', 'D1', 'Alpha', 'CGST', 9],
  ['d1', 'Debit Note', '2025-04-10', 'D1', 'Alpha', 'SGST', 9],
];
const bf = parseBooks('gl.csv', [H, ...L.map(l => [...l, ''])]);

// --- 2. the guess from use
const stat = (n: string) => accountsOf([bf]).find(a => a.name === n)!;
assert.equal(guessByUse(stat('CGST 18%')).type, 'input', 'debited on purchase vouchers');
assert.equal(guessByUse(stat('SGST 18%')).head, 'SGST');
assert.equal(guessByUse(stat('CGST')).type, 'output', 'on sales vouchers, a set-off journal debits it');
assert.equal(guessByUse(stat('CGST')).unsure, undefined);
assert.equal(guessByUse(stat('CGST Receivable')).type, 'input', 'the name already says input');
// used both ways: not sure
const mixed = { name: 'IGST 18%', lines: 20, dr: 5000, cr: 4000, pur: 9, sal: 9 };
assert.match(guessByUse(mixed).unsure ?? '', /Not sure: 9 lines on purchase vouchers, 9 on sales vouchers, 2 on others/);
const acc = effectiveAccMap([bf]);
assert.equal(acc['CGST 18%'].type, 'input', 'no saved choice: the use decides');
assert.equal(acc['CGST'].type, 'output');

// --- 1. debit notes
const D1 = 'Debit Note|D1|10-04-2025';
const run = (ctl: GlCtl = {}) => purchasesFromGl([bf], '2025-26', [], acc, ctl);
const p = run();
assert.equal(typeUse({}, 'Debit Note'), 'return');
assert.equal(typeUse({}, 'Purchase'), 'in');
assert.equal(typeUse({}, 'Sales'), 'out');
assert.equal(p.rows.length, 3, 'two purchases and the debit note');
const d = p.rows.find(r => r[1] === 'D1')!;
assert.equal(d[2], 'Alpha', 'the party on the debit side');
assert.equal(d[12], -100, 'taxable is negative');
assert.equal(d[13], -9, 'CGST');
assert.equal(d[14], -9, 'SGST');
const v = p.list.find(x => x.key === D1)!;
assert.equal(v.outcome, 'debit');
assert.equal(v.reason, 'Debit note (purchase return)');
// the sales vouchers and the set-off journal are not documents
assert.equal(p.list.filter(x => x.outcome === 'invoice').length, 2);
assert.ok(!p.rows.some(r => r[1] === 'S1' || r[1] === '1'));
// books ITC is net of returns
const itc = p.rows.reduce((a, r) => a + r[13] + r[14] + r[15] + r[16], 0);
assert.equal(itc, 90 + 90 + 180 + 180 - 18);
// the user can say a voucher type is not a purchase return: the old rule (input ledgers only) applies and nothing is built
assert.equal(run({ types: { 'Debit Note': 'in' } }).rows.length, 2);
// the per-voucher choice "Debit note" also works on a voucher whose GST sits on output ledgers
assert.equal(run({ types: { 'Debit Note': 'in' }, vouchers: { [D1]: { as: 'debit_note' } } }).rows.length, 3);
// old workpapers: types of 'in' / 'out' and no 'return' read as before
assert.deepEqual(
  p.types.filter(t => t.ret).map(t => t.type),
  ['Debit Note'],
);

// --- 4. supplier suggestions
for (const n of [
  'Debtor Control Account',
  'Creditors Control A/c',
  'Round Off',
  'Auto Round Off',
  'Cash',
  'HDFC Bank A/c',
  'Petty Cash',
])
  assert.ok(NOT_A_SUPPLIER.test(n), n);
for (const n of ['Idfc First Bank Limited', 'Face Book', 'Bajaj Finance Ltd.', 'Cashew Traders'])
  assert.ok(!NOT_A_SUPPLIER.test(n), n);
assert.ok(isStrong({ score: 0.8, invHits: 1, multi: false }));
assert.ok(!isStrong({ score: 0.11, invHits: 1, multi: false }), 'invoice no. alone is not enough');
assert.ok(!isStrong({ score: 0.95, invHits: 0, multi: false }), 'the name alone is not enough');
assert.ok(!isStrong({ score: 0.9, invHits: 2, multi: true }), 'two GSTINs under the name');
const sup = (gstin: string, name: string, nos: string[]) =>
  [gstin, { gstin, name, nos: new Set(nos), docs: nos.length } as any] as const;
const sug = supplierSuggestions(
  [
    ['', 'A1', 'Debtor Control Account', '', 'B2B', '', '', '', '', '', '', '', '', 0, 0, 100, 0],
    ['', 'B1', 'Bajaj Finance Ltd.', '', 'B2B', '', '', '', '', '', '', '', '', 0, 0, 100, 0],
    ['', 'C1', 'Gamma Traders', '', 'B2B', '', '', '', '', '', '', '', '', 0, 0, 100, 0],
  ],
  new Map([
    sup('32AAACB1111A1Z1', 'Bajaj Finance Limited', ['B1']),
    sup('33AAACB1111A1Z2', 'Bajaj Finance Limited', ['B2']),
    sup('32AAACG2222A1Z1', 'Gamma Traders', ['C1']),
    sup('32AAACR3333A1Z1', 'REALME', ['A1']),
  ]) as any,
);
assert.ok(!sug.some(s => /control/i.test(s.name)), 'a control account is never offered');
const baj = sug.find(s => /bajaj/i.test(s.name))!;
assert.ok(baj.cands.length === 2 && baj.cands.every(c => c.multi));
assert.ok(!isStrong(baj.cands[0]), 'two GSTINs: not strong');
assert.ok(isStrong(sug.find(s => /gamma/i.test(s.name))!.cands[0]));

// --- 3. QRMP
assert.ok(isQuarterEnd('062025') && isQuarterEnd('032026') && !isQuarterEnd('072025'));
const ps = [
  '042025',
  '052025',
  '062025',
  '072025',
  '082025',
  '092025',
  '102025',
  '112025',
  '122025',
  '012026',
  '022026',
  '032026',
];
assert.ok(isQrmp(new Set(['062025', '092025', '122025', '032026']), ps, false), 'only quarter-end months: quarterly');
assert.ok(!isQrmp(new Set(['062025', '072025']), ps, false), 'a non quarter-end month: monthly');
assert.ok(!isQrmp(new Set(), ps, false), 'nothing loaded');
assert.ok(isQrmp(new Set(['072025']), ps, true), 'the user says quarterly');
console.log('purchase-returns ok');
