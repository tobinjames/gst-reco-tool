// Import boundaries of the filing modules (plan section 10.2): modules never import each other, only filing/common (and
// config where allowed); nothing outside filing/ imports it except wizard.ts and main.ts.
// Run: npx tsx test/filing-boundary.test.ts (or npm test for all)
import assert from 'assert/strict';
import { readFileSync, readdirSync, statSync } from 'fs';
import { checkBoundaries } from '../src/filing/boundary';

// the checker itself: each rule fires on a synthetic violation, and clean imports pass
const bad = checkBoundaries({
  'filing/sales/index.ts': `import { x } from '../gstr1/gen';\nimport { y } from '../common';\nimport z from '../../util';`,
  'filing/itc/a.ts': `import c from '../config';\nimport s from '../sales/x';`,
  'filing/common/a.ts': `import g from '../gstr1';`,
  'filing/gstr3b/a.ts': `import b from '../../filingbridge/x';`,
  'filing/newmod/a.ts': `import c from '../common';`,
  'filingbridge/a.ts': `import c from '../filing/common/contract';\nimport g from '../filing/gstr1/x';`,
  'recon.ts': `import f from './filing/common';`,
  'wizard.ts': `import f from './filing/common';`,
  'flow/ui.ts': `import f from '../filing/sales';`,
});
const got = bad.map(v => `${v.file} -> ${v.import}`).sort();
assert.deepEqual(got, [
  'filing/common/a.ts -> ../gstr1',
  'filing/gstr3b/a.ts -> ../../filingbridge/x',
  'filing/itc/a.ts -> ../sales/x',
  'filing/newmod/a.ts -> ../common',
  'filing/sales/index.ts -> ../gstr1/gen',
  'filingbridge/a.ts -> ../filing/gstr1/x',
  'flow/ui.ts -> ../filing/sales',
  'recon.ts -> ./filing/common',
]);

// the real source
const root = new URL('../src/', import.meta.url).pathname;
const files: Record<string, string> = {};
const walk = (d: string, rel = '') => {
  for (const n of readdirSync(d)) {
    const p = d + n,
      r = rel + n;
    if (statSync(p).isDirectory()) walk(p + '/', r + '/');
    else if (n.endsWith('.ts')) files[r] = readFileSync(p, 'utf8');
  }
};
walk(root);
assert.ok(
  Object.keys(files).some(f => f.startsWith('filing/common/')),
  'filing/common was found',
);
const real = checkBoundaries(files);
assert.deepEqual(real, [], 'import boundary violations:\n' + real.map(v => `  ${v.file} -> ${v.import}: ${v.why}`).join('\n'));

console.log('filing-boundary tests passed');
