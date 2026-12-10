// ITC reversals typed in the case (not tied to an invoice): kept as `reversal` decisions, written to the Reversals sheet of the ITC
// workbook, validated like the old Reversals card, and undone like any decision.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide, newCase, nextReversalKey, undo } from '../src/case/commands';
import { buildItcFromCase } from '../src/app/review/itc';
import { lineOk, reversalsFor, reversalsPanel, type RevLine } from '../src/app/purchases/reversals';
import { TREATMENTS } from '../src/engine/purchases/gstr9cat';
import { bridgeMonths } from '../src/engine/annual/build/itc';
import { dumpBook, freezeClock, plain } from './golden/dump';
import { classifyDir, readRegisters } from './helpers';

freezeClock();
const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const gstin = files.find(f => f.kind === 'GSTR-2B')?.gstin ?? '';
const { regs } = await readRegisters(files, { mode: 'itc', fy });
const template = new Uint8Array(readFileSync(new URL('../template/ITC_Recon_Template.xlsx', import.meta.url)));
const inp = { files: files.filter(f => f.kind !== 'Register'), purchases: regs.purchases ?? [] };
const rule = TREATMENTS.find(t => t.rev)!.label;
const month = bridgeMonths(fy)[3];

assert.ok(!lineOk({ period: '', rule, narration: '', amt: [0, 0, 0, 0] }), 'a month and an amount are needed');
assert.ok(!lineOk({ period: month, rule: 'Availed', narration: '', amt: [1, 0, 0, 0] }), 'the rule must reverse credit');
assert.ok(lineOk({ period: month, rule, narration: 'x', amt: [0, 0, 5, 0] }));

let c = newCase({ gstin, fy }, '0.21', 'tobin', T);
assert.equal(reversalsFor(c), undefined, 'none: the workbook sheet is left as it is');
const base = await dumpBook((await buildItcFromCase(c, inp, template)).bytes);
const line: RevLine = { period: month, rule, narration: 'Rule 38 on a payable written off', amt: [100, 100, 0, 0] };
assert.equal(nextReversalKey(c), 'V001');
c = decide(c, { section: 'purchases', kind: 'reversal', key: 'V001', value: line }, 'tobin', T);
c = decide(c, { section: 'purchases', kind: 'reversal', key: nextReversalKey(c), value: { ...line, period: '' } }, 'tobin', T);
assert.deepEqual(reversalsFor(c), [line], 'only the usable line is written');
assert.match(reversalsPanel(c), /Rule 38 on a payable written off/);
const wb = await dumpBook((await buildItcFromCase(c, inp, template)).bytes);
const sheet = (plain(wb.sheets) as Record<string, string[]>).Reversals;
assert.ok(
  sheet.some(l => l.includes('Rule 38 on a payable written off')),
  'the line is on the Reversals sheet',
);
assert.ok(!(plain(base.sheets) as Record<string, string[]>).Reversals.some(l => l.includes('Rule 38')));
// removing it takes it out again
c = undo(c, 'd1', 'tobin', T);
assert.equal(reversalsFor(c), undefined);
console.log('reversals ok');
