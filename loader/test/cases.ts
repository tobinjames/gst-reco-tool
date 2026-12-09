// Real-file test cases: each folder in test/cases/ holds the files you would drop into the Loader, a case.json
// saying which mode and FY, and expected.json, the answers the tool gave when the case was last checked by hand.
// Running it repeats the whole Loader flow (classify, read registers, match, build the workbook) and fails if any
// answer changed. See test/cases/README.md.
//   npm test                    check every case (part of the full test run)
//   npm run test:update         rewrite expected.json after you have checked a change is right
//   npx tsx test/cases.ts <name>   one case only
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { buildItc, buildWorkbook, reconPreview } from '../src/engine/annual/build';
import { CaseDef, SKIP, diffs, loadCase, pretty } from './helpers';

const ROOT = new URL('./cases/', import.meta.url).pathname;
const update = process.argv.includes('--update') || process.env.UPDATE === '1';
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const tpl = (f: string) => new Uint8Array(readFileSync(new URL('../template/' + f, import.meta.url)));

const round = (v: any): any =>
  typeof v === 'number'
    ? Math.round(v * 100) / 100
    : Array.isArray(v)
      ? v.map(round)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)]))
        : v;
const warnTxt = (w: { level: string; file: string; msg: string }[]) =>
  w.map(x => `${x.level}: ${x.file ? x.file + ': ' : ''}${x.msg}`);

/** what the tool produced for one case, in a form that is easy to read in a diff */
async function runCase(dir: string, def: CaseDef) {
  const { files, regs, registers } = await loadCase(dir, def);
  const out: any = {
    files: files.map(f => [f.name, f.kind, f.gstin || '', f.period || '', f.fy || '', f.note || ''].join(' | ')),
    registers,
  };
  const pv = await reconPreview(files, def.fy, def.mode, regs);
  if (pv.purchases) {
    out.purchases = {
      stats: pv.purchases.stats,
      lines: pv.purchases.rows.map(r => [r[0], r[1], r[2], r[4], r[5]].map(x => String(x ?? '')).join(' | ')),
    };
  }
  if (pv.sales)
    out.sales = {
      stats: pv.sales.stats,
      lines: pv.sales.rows.map(r => [r[0], r[1], r[2] || r[3], r[6], r[7]].map(x => String(x ?? '')).join(' | ')),
    };
  if (def.mode === 'itc') {
    const r = await buildItc(
      tpl('ITC_Recon_Template.xlsx'),
      files.filter(f => f.kind !== 'Register'),
      def.fy,
      { gstin: def.gstin, legalName: def.legalName, purchases: regs.purchases },
    );
    out.itc = { periods: r.periods, position: round(r.position), warnings: warnTxt(r.warns) };
  } else {
    const r = await buildWorkbook(
      tpl('GST_Annual_Return_Workbook.xlsx'),
      files.filter(f => f.kind !== 'Register'),
      def.fy,
      { gstin: def.gstin, legalName: def.legalName, ...regs },
    );
    out.annual = { counts: r.counts, summary: round(r.summary), warnings: warnTxt(r.warns) };
  }
  return round(out);
}

let failed = 0,
  ran = 0;
const names = existsSync(ROOT)
  ? readdirSync(ROOT, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('_'))
      .map(d => d.name)
      .sort()
  : [];
for (const name of names.filter(n => !only.length || only.includes(n))) {
  const dir = join(ROOT, name);
  if (!existsSync(join(dir, 'case.json'))) {
    console.log(`- ${name}: skipped (no case.json)`);
    continue;
  }
  const def: CaseDef = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8'));
  ran++;
  let got: any;
  try {
    got = await runCase(dir, def);
  } catch (e: any) {
    failed++;
    console.log(`✗ ${name}: the tool stopped with an error: ${e?.stack || e}`);
    continue;
  }
  const expPath = join(dir, 'expected.json');
  if (update || !existsSync(expPath)) {
    writeFileSync(expPath, pretty(got));
    console.log(`✎ ${name}: expected.json ${update ? 'updated' : 'created'}. Check it before committing.`);
    continue;
  }
  const d = diffs(JSON.parse(readFileSync(expPath, 'utf8')), got);
  if (d.length) {
    failed++;
    console.log(`✗ ${name}: results changed\n  ${d.join('\n  ')}\n  If the new results are right, run: npm run test:update`);
  } else console.log(`✓ ${name}`);
}
console.log(`cases: ${ran - failed} of ${ran} unchanged`);
if (failed) process.exit(1);
