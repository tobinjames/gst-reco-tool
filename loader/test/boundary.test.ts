// Import boundary: code may import only from its own layer or from layers below it (docs/architecture/target-structure.md, section 2).
//   lib  <  engine  <  case  <  io  <  reports  <  ui  <  app          (src/types holds shared types only: allowed everywhere)
// Also: lib/ and engine/ must not touch the DOM or browser storage, so they run unchanged in Node and later on a server.
// The code still has breaches from before the layers existed. They are listed in test/boundary-baseline.json; the list may
// only get shorter. Run `UPDATE_BOUNDARY=1 npx tsx test/boundary.test.ts` after fixing some, to shorten it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const SRC = new URL('../src/', import.meta.url).pathname;
const BASELINE = new URL('./boundary-baseline.json', import.meta.url).pathname;
const RANK: Record<string, number> = { lib: 0, engine: 1, case: 2, io: 3, reports: 4, ui: 5, app: 6 };

const files: string[] = [];
(function walk(d: string) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts') && !p.endsWith('.d.ts')) files.push(p);
  }
})(SRC);
const layerOf = (p: string) => relative(SRC, p).split('/')[0];
const rel = (p: string) => relative(SRC, p);

const found: string[] = [];
for (const f of files) {
  const L = layerOf(f);
  if (!(L in RANK)) continue; // src/types, src/vite-env.d.ts
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const target = resolve(dirname(f), m[1]);
    const T = layerOf(target + '.ts');
    if (T in RANK && RANK[T] > RANK[L]) found.push(`${rel(f)} -> ${rel(target)}  (${L} must not import ${T})`);
  }
  if (L === 'lib' || L === 'engine') {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of code.matchAll(/\b(document\.|window\.|localStorage|sessionStorage|navigator\.)/g)) {
      found.push(`${rel(f)} uses ${m[1]}  (${L} must not touch the DOM or browser storage)`);
      break;
    }
  }
}
found.sort();

if (process.env.UPDATE_BOUNDARY) {
  writeFileSync(BASELINE, JSON.stringify(found, null, 2) + '\n');
  console.log(`boundary baseline written: ${found.length} breaches`);
} else {
  const known = new Set<string>(JSON.parse(readFileSync(BASELINE, 'utf8')));
  const fresh = found.filter(x => !known.has(x));
  assert.equal(fresh.length, 0, `new layer breaches:\n  ${fresh.join('\n  ')}`);
  const fixed = [...known].filter(x => !found.includes(x));
  if (fixed.length) console.log(`  ${fixed.length} breach(es) fixed: shorten the list with UPDATE_BOUNDARY=1`);
  console.log(`  boundary: ${found.length} known breach(es), none new`);
}
