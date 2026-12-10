// Matching settings in the case: the three stored shapes (old workpaper Settings, the first shell's {preset}, the new shape) all
// resolve to real options; a preset changes the engine's result; editing keeps what else an old workpaper stored; the Set-up card
// shows the rules and the preset.
import assert from 'node:assert/strict';
import { newCase, setSetup } from '../src/case/commands';
import { matchSettings, presetName, storeSettings } from '../src/app/matching';
import { matchCardHtml } from '../src/app/purchases/matchui';
import { purchasesSection } from '../src/app/purchases/section';
import { process2b } from '../src/engine/parse/gstr2b';
import { purchaseRows } from '../src/engine/parse/regrows';
import { row } from '../src/engine/annual/build/shared';
import { DEFAULT_KW } from '../src/engine/purchases/gstr9cat';
import { DEFAULT_MATCH, MATCH_PRESETS } from '../src/engine/purchases/recon';
import { derivePurchases } from '../src/engine/purchases/section';
import { fyShift } from '../src/lib/util';
import type { Gstn2bFile } from '../src/types/gstn2b';
import { classifyDir } from './helpers';

const T = '2026-12-09T10:00:00Z';
const fy = '2025-26';
let c = newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.22', 'tobin', T);
const put = (v: unknown) => (c = setSetup(c, { matching: { itc: v } }, 'tobin', T));

// shapes
assert.deepEqual(matchSettings(c, 'itc').match, DEFAULT_MATCH, 'nothing stored: Standard');
put({ preset: 'Strict' });
assert.deepEqual(matchSettings(c, 'itc').match, MATCH_PRESETS.Strict, 'the first shell stored only {preset}');
put({ preset: 'nonsense' });
assert.deepEqual(matchSettings(c, 'itc').match, DEFAULT_MATCH, 'an unknown preset falls back to Standard');
put({
  match: { ...MATCH_PRESETS.Lenient, tol: 25 },
  supNameMin: 70,
  kw: { on: false, blocked: ['x'], ineligible: [] },
  wpTol: 5,
});
let s = matchSettings(c, 'itc');
assert.equal(s.match.tol, 25, 'an old workpaper kept its full Settings object: the match inside is used');
assert.equal(s.supNameMin, 70);
assert.deepEqual(s.kw, { on: false, blocked: ['x'], ineligible: [] });
assert.equal(presetName(s.match), 'Custom');
assert.equal(presetName(MATCH_PRESETS.Lenient), 'Lenient');
put({ match: { rules: { exact: false } } });
assert.equal(matchSettings(c, 'itc').match.rules.digits, true, 'missing keys take the default');
assert.equal(matchSettings(c, 'itc').match.rules.exact, false);
assert.deepEqual(matchSettings(newCase({ gstin: '27AAACD0000A1Z9', fy }, '0.22', 'tobin', T), 'itc').kw, DEFAULT_KW);

// storing keeps other keys of an old workpaper, drops the old {preset}
put({ preset: 'Strict', wpTol: 5 });
const stored = storeSettings(c, 'itc', matchSettings(c, 'itc'));
assert.equal(stored.wpTol, 5);
assert.equal('preset' in stored, false);
assert.deepEqual((stored.match as typeof DEFAULT_MATCH).rules, MATCH_PRESETS.Strict.rules);

// a preset reaches the engine
const files = await classifyDir(new URL('../src/app/demo/itc/', import.meta.url).pathname);
const reg = files.find(f => f.kind === 'Register')!;
const books = await purchaseRows(reg.name, reg.bytes!, fy);
const rows2b = process2b(
  files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json as Gstn2bFile })),
  fy,
  fyShift(fy, -1),
  fyShift(fy, 1),
  [],
).rows.map(row);
const stats = (v: unknown) => {
  put(v);
  return derivePurchases(purchasesSection.inputs(c, { bookRows: books.rows, rows2b })).stats;
};
const std = stats({ preset: 'Standard' });
const strict = stats({ preset: 'Strict' });
assert.deepEqual(stats(undefined), std, 'no setting = Standard');
assert.ok(strict.matched <= std.matched, 'Strict never matches more than Standard');
const lenient = stats({ preset: 'Lenient' });
assert.ok(lenient.matched >= std.matched, 'Lenient never matches fewer than Standard');

// the card
put({ match: { ...MATCH_PRESETS.Strict }, supNameMin: 61 });
const html = matchCardHtml(c);
assert.ok(html.includes('data-ms-preset="Strict"') && html.includes('is-on'));
assert.ok(html.includes('data-ms-rule="exact" checked') && !html.includes('data-ms-rule="digits" checked'));
assert.ok(html.includes('value="61"'));
console.log(
  `match-settings: shapes, presets (strict ${strict.matched} <= standard ${std.matched} <= lenient ${lenient.matched}), card OK`,
);
