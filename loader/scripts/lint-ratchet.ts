// Lint ratchet: run ESLint (config in lint/), count warnings per rule and per file, compare with lint-baseline.json.
//   npm run lint                      fails if any count went up (or any rule reports an error)
//   npm run lint -- --update          rewrites the baseline; refuses to raise a count
//   npm run lint -- --update --allow-increase   rewrites it even if counts went up (say why in the PR)
// The baseline stores counts, not line numbers, so moving code around does not change it.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = resolve(root, 'lint-baseline.json');
const eslintBin = resolve(root, 'lint/node_modules/.bin/eslint');

/** rule -> file (relative to loader/) -> number of warnings */
type Counts = Record<string, Record<string, number>>;
interface Baseline {
  about: string;
  totals: Record<string, number>;
  counts: Counts;
}
interface EslintMessage {
  ruleId: string | null;
  severity: number;
  message: string;
  line: number;
}
interface EslintResult {
  filePath: string;
  messages: EslintMessage[];
}

const args = new Set(process.argv.slice(2));
const update = args.has('--update');
const allowIncrease = args.has('--allow-increase');

function runEslint(): EslintResult[] {
  if (!existsSync(eslintBin)) {
    console.error('ESLint is not installed. Run: npm ci --prefix lint');
    process.exit(2);
  }
  const run = spawnSync(eslintBin, ['-c', 'lint/eslint.config.mjs', '-f', 'json', '.'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  try {
    return JSON.parse(run.stdout) as EslintResult[];
  } catch {
    console.error('ESLint did not produce JSON output:\n' + run.stdout.slice(0, 2000) + run.stderr.slice(0, 4000));
    process.exit(2);
  }
}

function sorted<T>(o: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const results = runEslint();
const counts: Counts = {};
const errors: string[] = [];
for (const res of results) {
  const file = relative(root, res.filePath).split('\\').join('/');
  for (const m of res.messages) {
    if (m.severity >= 2 || !m.ruleId) {
      errors.push(`${file}:${m.line} ${m.ruleId ?? 'parse error'}: ${m.message}`);
      continue;
    }
    const perFile = (counts[m.ruleId] ??= {});
    perFile[file] = (perFile[file] ?? 0) + 1;
  }
}
const totals: Record<string, number> = {};
for (const [rule, files] of Object.entries(counts)) totals[rule] = Object.values(files).reduce((a, b) => a + b, 0);

const now: Baseline = {
  about:
    'Lint ratchet baseline: warnings per rule and per file. A count may go down, never up. Update with: npm run lint -- --update',
  totals: sorted(totals),
  counts: sorted(Object.fromEntries(Object.entries(counts).map(([r, f]) => [r, sorted(f)]))),
};

const base: Baseline | null = existsSync(baselinePath) ? (JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline) : null;

const raised: string[] = [];
const lowered: string[] = [];
for (const [rule, files] of Object.entries(counts)) {
  for (const [file, n] of Object.entries(files)) {
    const was = base?.counts[rule]?.[file] ?? 0;
    if (n > was) raised.push(`${file}: ${rule} ${was} -> ${n}`);
  }
}
for (const [rule, files] of Object.entries(base?.counts ?? {})) {
  for (const [file, was] of Object.entries(files)) {
    const n = counts[rule]?.[file] ?? 0;
    if (n < was) lowered.push(`${file}: ${rule} ${was} -> ${n}`);
  }
}

if (errors.length) {
  console.error(`lint: ${errors.length} error(s) (errors are never allowed):`);
  for (const e of errors.slice(0, 30)) console.error('  ' + e);
  process.exit(1);
}

if (update) {
  if (base && raised.length && !allowIncrease) {
    console.error('lint: refusing to raise the baseline. These counts went up:');
    for (const r of raised) console.error('  ' + r);
    console.error('Fix them, or pass --allow-increase and explain why in the PR.');
    process.exit(1);
  }
  writeFileSync(baselinePath, JSON.stringify(now, null, 2) + '\n');
  console.log('lint: baseline written to lint-baseline.json');
  for (const [rule, n] of Object.entries(now.totals)) console.log(`  ${String(n).padStart(5)}  ${rule}`);
  process.exit(0);
}

if (!base) {
  console.error('lint: no lint-baseline.json. Create it with: npm run lint -- --update');
  process.exit(1);
}
if (raised.length) {
  console.error('lint: warnings went up (the ratchet only allows them to go down):');
  for (const r of raised) console.error('  ' + r);
  console.error(`\nFix the new warnings. Re-run to see them: lint/node_modules/.bin/eslint -c lint/eslint.config.mjs <file>`);
  process.exit(1);
}
const total = Object.values(totals).reduce((a, b) => a + b, 0);
const was = Object.values(base.totals).reduce((a, b) => a + b, 0);
console.log(`lint: ${total} warning(s), baseline ${was}: none went up`);
if (lowered.length) console.log(`lint: ${lowered.length} count(s) went down. Lock it in with: npm run lint -- --update`);
