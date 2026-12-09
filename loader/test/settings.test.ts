// Settings: the Annual return tab's threshold for prior-workpaper differences defaults to 1, survives a merge and is described.
import assert from 'assert/strict';
import { defaults, describe, merge } from '../src/app/settings';

assert.equal(defaults('annual').wpTol, 1);
assert.equal(merge('annual', { wpTol: 5 }).wpTol, 5);
assert.equal(merge('annual', { wpTol: -3 }).wpTol, 1, 'a negative value is ignored');
assert.equal(merge('annual', {}).wpTol, 1, 'settings saved by an older version take the default');
assert.ok(describe('annual', merge('annual', { wpTol: 5 })).some(l => l.includes('below ₹5')));
console.log('settings ok');
