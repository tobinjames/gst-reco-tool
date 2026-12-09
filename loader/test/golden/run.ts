// Golden snapshots: the safety net for every later work package (docs/refactor, WP1).
//
// Each scenario runs the same code the Loader page runs, on fictional data only, and writes what came out (every sheet
// of the workbook, cell by cell with formulas, the GSTR-9 JSON, the headline summaries) to test/golden/snapshots/<scenario>.json.
// A refactor must leave every snapshot unchanged. A snapshot that changes is a bug in the refactor, not a file to update.
//
//   npm run test:golden                      compare every scenario with its snapshot (also part of npm test)
//   npm run test:golden -- --update          rewrite the snapshots, only when results are meant to change (see CLAUDE.md)
//   npm run test:golden -- <scenario> ...    only those scenarios
//
// What is and is not covered is listed in test/golden/README.md.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { InFile, buildItc, buildWorkbook, classify } from '../../src/engine/annual/build';
import { readDash9 } from '../../src/engine/annual/dash9';
import { generate9 } from '../../src/engine/annual/gen9';
import { processGstr1 } from '../../src/engine/parse/gstr1';
import { process2b } from '../../src/engine/parse/gstr2b';
import type { Gstn2bFile } from '../../src/types/gstn2b';
import type { Gstr1Json } from '../../src/types/gstn1';
import type { ThreeB } from '../../src/engine/parse/gstr3b';
import { DEFAULT_MATCH } from '../../src/engine/purchases/recon';
import { RegDefaults, SALES_FIELDS, detectHeader, guessMappingFull, normalise, readTable } from '../../src/engine/parse/register';
import { DEFAULT_CUST, defaults, describe } from '../../src/app/settings';
import { addStateSheets, packState, readSavedFiles } from '../../src/case/state';
import { fyShift } from '../../src/lib/util';
import { DEFAULT_KW } from '../../src/engine/purchases/gstr9cat';
import { Reader } from '../../src/io/xlsx';
import { accountsOf, guessAccount, isGstName, parseBooks } from '../../src/engine/parse/flowbooks';
import { HEAD_KEYS, Inputs, monthsOf, run as runFlow } from '../../src/engine/ledgers/engine';
import { buildLinks } from '../../src/engine/ledgers/links';
import { itcThreeWay } from '../../src/engine/ledgers/itc3';
import { parsePortal } from '../../src/engine/parse/portalledgers';
import { flowWorkbook } from '../../src/reports/flowworkbook';
import { yearRecon } from '../../src/engine/ledgers/year';
import { RevInputs, emptyUser, runRevenue } from '../../src/engine/sales/engine';
import { glDocs } from '../../src/engine/books/revledgers';
import { applyCustomerAliases, customerSuggestions, customersFromG1, resolveCustomers } from '../../src/engine/sales/customers';
import { ITEMS_SHEET, readItemsSheet, revenueWorkbook } from '../../src/reports/revworkbook';
import { readRows } from '../../src/io/integrity';
import { nameKey } from '../../src/engine/purchases/suppliers';
import { CaseDef, classifyDir, diffs, loadCase, pretty, readRegisters } from '../helpers';
import { BookDump, SAVED_AT, dumpBook, freezeClock, plain } from './dump';

freezeClock();

const here = (p: string) => new URL(p, import.meta.url).pathname;
const SNAP = here('./snapshots/');
const readBytes = (p: string) => new Uint8Array(readFileSync(p));
const tpl = (f: string) => readBytes(here('../../template/' + f));
const noPdf = async (): Promise<never> => {
  throw new Error('no pdf here');
};
const warnTxt = (w: { level: string; file: string; msg: string }[]) =>
  w.map(x => `${x.level}: ${x.file ? x.file + ': ' : ''}${x.msg}`);
const line = (f: InFile) => [f.name, f.kind, f.gstin || '', f.period || '', f.fy || '', f.note || ''].join(' | ');

type Snapshot = Record<string, unknown>;
interface Scenario {
  name: string;
  /** what the scenario stands for, shown in test/golden/README.md and in failures */
  about: string;
  run: () => Promise<Snapshot>;
}
const scenarios: Scenario[] = [];
const scenario = (name: string, about: string, run: () => Promise<Snapshot>) => scenarios.push({ name, about, run });

/** what the page does after building: add the hidden settings + files sheets (no saved choices: a fresh browser) */
const finish = (bytes: Uint8Array, tab: 'itc' | 'annual' | 'flow' | 'revenue', gstin: string, fy: string) =>
  addStateSheets(bytes, packState(tab, gstin, fy, SAVED_AT));

// ------------------------------------------------------------------------------------------------ Input Reco and Annual
// Same code path as test/cases.ts and main.ts buildItcNow / buildNow: classify, read the registers with the automatic
// column mapping, build with the page's default matching options and keywords.
const CASES = here('../cases/');
const FY = '2025-26';
let annualBase: Promise<BookDump> | undefined;
/** the empty GSTR-9 workbook, so Annual snapshots can leave out what the build did not touch */
const annualTemplate = () => (annualBase ||= dumpBook(tpl('GST_Annual_Return_Workbook.xlsx')));
const pageExtra = { match: DEFAULT_MATCH, keywords: DEFAULT_KW };

scenario(
  'itc-synthetic-tally',
  'Input Reco: Oct 2026 GSTR-1 / 2B and a Tally columnar purchase register (test/cases)',
  async () => {
    const dir = CASES + 'itc-synthetic-tally';
    const def = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8')) as CaseDef;
    const { files, regs, registers } = await loadCase(dir, def);
    const r = await buildItc(
      tpl('ITC_Recon_Template.xlsx'),
      files.filter(f => f.kind !== 'Register'),
      def.fy,
      {
        gstin: def.gstin,
        legalName: def.legalName,
        purchases: regs.purchases,
        ...pageExtra,
      },
    );
    return plain({
      files: files.map(line),
      registers,
      periods: r.periods,
      position: r.position,
      warnings: warnTxt(r.warns),
      workbook: await dumpBook(await finish(r.bytes, 'itc', def.gstin ?? '', def.fy)),
    }) as Snapshot;
  },
);

scenario(
  'annual-synthetic',
  'Annual return: the same synthetic files built into the GSTR-9 workbook, and the upload JSON',
  async () => {
    const dir = CASES + 'annual-synthetic';
    const def = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8')) as CaseDef;
    const { files, regs, registers } = await loadCase(dir, def);
    const r = await buildWorkbook(
      tpl('GST_Annual_Return_Workbook.xlsx'),
      files.filter(f => f.kind !== 'Register'),
      def.fy,
      {
        gstin: def.gstin,
        legalName: def.legalName,
        ...regs,
        ...pageExtra,
        wpTol: defaults('annual').wpTol,
      },
    );
    const bytes = await finish(r.bytes, 'annual', def.gstin ?? '', def.fy);
    // The JSON the page produces from a workbook that was opened and saved in Excel. A workbook straight from the build has no
    // calculated values, so this is the JSON of the uncalculated workbook (it still pins the structure and the messages).
    const g = await generate9(bytes, tpl('GST_Annual_Return_Workbook.xlsx'));
    return plain({
      files: files.map(line),
      registers,
      counts: r.counts,
      summary: r.summary,
      warnings: warnTxt(r.warns),
      workbook: await dumpBook(bytes, await annualTemplate()),
      // the summary the Annual return tab shows on screen, worked out by the tool's own formula reader
      summaryOnScreen: await readDash9(bytes),
      gstr9Json: { gstin: g.gstin, fy: g.fy, messages: g.msgs.map(m => `${m.level}: ${m.msg}`), lines: g.lines, text: g.text },
    }) as Snapshot;
  },
);

scenario(
  'annual-template',
  'The empty GSTR-9 workbook template: every fixed cell the Annual builds start from',
  async () => plain({ workbook: await annualTemplate() }) as Snapshot,
);

// The demo company the "Try with demo files" button loads (src/app/demo/itc), read by the same classify step.
scenario('itc-demo', 'Input Reco on the bundled demo company: 13 months of GSTR-2B and the purchase register', async () => {
  const dir = here('../../src/app/demo/itc/');
  const files = await classifyDir(dir);
  const gstin = files.find(f => f.kind === 'GSTR-2B')?.gstin ?? '';
  const fy = '2025-26';
  const { regs, registers } = await readRegisters(files, { mode: 'itc', fy });
  const r = await buildItc(
    tpl('ITC_Recon_Template.xlsx'),
    files.filter(f => f.kind !== 'Register'),
    fy,
    {
      gstin,
      legalName: '',
      purchases: regs.purchases,
      ...pageExtra,
    },
  );
  return plain({
    files: files.map(line),
    registers,
    periods: r.periods,
    position: r.position,
    warnings: warnTxt(r.warns),
    workbook: await dumpBook(await finish(r.bytes, 'itc', gstin, fy)),
  }) as Snapshot;
});

// The official GSTN sample payloads (test/fixtures/gstn), one at a time: they come from different GSTINs and years.
const GSTN = here('../fixtures/gstn/');
for (const [name, file, mode] of [
  ['gstn-2b-v4.5', 'gstr2b_api_v4.5_sample.json', 'itc'],
  ['gstn-gstr1-v4.1', 'gstr1_api_v4.1_sample.json', 'annual'],
  ['gstn-gstr1-v5.0', 'gstr1_api_v5.0_sample.json', 'annual'],
] as const) {
  scenario(
    name,
    `Official GSTN sample ${file} read and built into the ${mode === 'itc' ? 'Input Reco' : 'Annual return'} workbook`,
    async () => {
      const files = await classify(file, readBytes(GSTN + file), noPdf);
      const fy = files.find(f => f.fy)?.fy ?? FY;
      const gstin = files.find(f => f.gstin)?.gstin ?? '';
      const r =
        mode === 'itc'
          ? await buildItc(tpl('ITC_Recon_Template.xlsx'), files, fy, { gstin, ...pageExtra })
          : await buildWorkbook(tpl('GST_Annual_Return_Workbook.xlsx'), files, fy, {
              gstin,
              ...pageExtra,
              wpTol: defaults('annual').wpTol,
            });
      return plain({
        files: files.map(line),
        warnings: warnTxt(r.warns),
        workbook: await dumpBook(await finish(r.bytes, mode, gstin, fy), mode === 'annual' ? await annualTemplate() : undefined),
      }) as Snapshot;
    },
  );
}

// ------------------------------------------------------------------------------------------------ GST ledger flow
scenario(
  'flow-demo',
  'GST ledger flow on the bundled demo company: portal ledgers, Tally GL dump, 2B, ITC three-way, links',
  async () => {
    const dir = here('../../src/app/demo/flow/');
    const fy = '2025-26';
    const files = await classifyDir(dir);
    const portal: Inputs['portal'] = [];
    for (const f of ['demo_credit_ledger.csv', 'demo_cash_ledger.csv', 'demo_liability_register.csv'])
      portal.push({ file: f, ledger: parsePortal((await readTable(f, readBytes(dir + f)))[0].rows) });
    const gl = parseBooks(
      'demo_tally_gl_dump.xlsx',
      (await readTable('demo_tally_gl_dump.xlsx', readBytes(dir + 'demo_tally_gl_dump.xlsx')))[0].rows,
    );
    const accMap: Inputs['accMap'] = {};
    for (const a of accountsOf([gl])) if (isGstName(a.name)) accMap[a.name] = guessAccount(a.name) as Inputs['accMap'][string];
    const months = monthsOf(fy);
    const inp: Inputs = {
      fy,
      from: months[0],
      to: months[11],
      books: [gl],
      portal,
      accMap,
      overrides: {},
      bal: { books: {}, portal: {} },
    };
    const res = runFlow(inp);
    const b2 = files.filter(f => f.kind === 'GSTR-2B' && f.json).map(f => ({ name: f.name, json: f.json as Gstn2bFile }));
    const raw2b = process2b(b2, fy, fyShift(fy, -1), fyShift(fy, 1), []).rows.map(x => [x.key || null, ...x.amt, ...x.info]);
    const jed = { edits: {}, manual: [] };
    const year = yearRecon(res, inp, { has2b: raw2b.length > 0, journalEdits: jed });
    const itc = raw2b.length ? itcThreeWay(res, inp, raw2b, undefined, DEFAULT_MATCH) : null;
    const lk = buildLinks(res, inp, { itc, g1: null, salesReg: null, purReg: null });
    const gstin = files.find(f => f.gstin)?.gstin ?? '';
    const book = await flowWorkbook(res, {
      gstin,
      legalName: '',
      fy,
      from: inp.from,
      to: inp.to,
      builtAt: '09-12-2026 10:00',
      audit: [],
      notes: [],
      year,
      itc,
      links: lk.byId,
      tie: lk.tie,
      settings: describe('flow', defaults('flow')),
      files: files
        .filter(f => ['Portal ledger', 'Books ledger', 'GSTR-3B'].includes(f.kind))
        .map(f => ({ name: f.name, kind: f.kind, note: f.note || '' })),
    });
    return plain({
      files: files.map(line),
      headings: HEAD_KEYS,
      items: res.items,
      checks: res.checks,
      warnings: res.warns,
      year,
      itc,
      tie: lk.tie,
      workbook: await dumpBook(await finish(book, 'flow', gstin, fy)),
    }) as Snapshot;
  },
);

// ------------------------------------------------------------------------------------------------ Revenue reco
const REV = here('../fixtures/revenue/');
const revFixtures = () => {
  const g1Files = readdirSync(REV)
    .filter(f => f.startsWith('demo_rev_gstr1_'))
    .sort()
    .map(f => ({ name: f, json: JSON.parse(readFileSync(REV + f, 'utf8')) as Gstr1Json }));
  const g1 = processGstr1(g1Files, FY, fyShift(FY, 1), []).rows;
  const tbJson = JSON.parse(readFileSync(REV + 'demo_rev_3b.json', 'utf8')) as Record<string, Record<string, number[]>>;
  const threeB: ThreeB[] = Object.entries(tbJson).map(([period, rows]) => ({
    gstin: '32AAACJ1234K1Z5',
    legalName: 'DEMO',
    year: FY,
    month: '',
    period,
    arn: '',
    arnDate: '',
    rows: Object.entries(rows).map(([key, v]) => ({
      key,
      amt: [v[0], v[2], v[3], v[1], v[4]],
      info: [FY, period, '', key, 'demo'],
    })),
    pay: [],
    problems: [],
  }));
  return { g1, threeB };
};
const revMeta = async (
  source: string,
  g1: RevInputs['g1'],
  threeB: ThreeB[],
  bookRows: unknown[][],
  extra: Partial<Parameters<typeof revenueWorkbook>[1]> = {},
) => {
  const files = (await classifyDir(REV)).filter(f => f.kind !== 'Unknown');
  return {
    gstin: '32AAACJ1234K1Z5',
    legalName: 'DEMO',
    fy: FY,
    source,
    files: files.map(f => ({ name: f.name, kind: f.kind, note: f.note || '' })),
    audit: [],
    notes: [],
    builtAt: '09-12-2026 10:00',
    g1,
    threeB,
    bookRows,
    settings: describe('revenue', { ...defaults('revenue'), match: DEFAULT_MATCH, cust: DEFAULT_CUST }),
    ...extra,
  } as Parameters<typeof revenueWorkbook>[1];
};
const salesRegister = async (name: string, bytes: Uint8Array) => {
  const sh = (await readTable(name, bytes))[0];
  const hdr = detectHeader(sh.rows, SALES_FIELDS);
  const map = guessMappingFull(sh.rows, hdr, SALES_FIELDS);
  const d: RegDefaults = { noGstinZeroTax: 'EXEMPT', itcType: 'Inputs', status: 'Availed', claimFy: FY, purNoGstin: 'B2B' };
  return normalise('sales', sh.rows, hdr, map, d, FY).rows;
};
/** customers without a GSTIN, named the way the Revenue tab does it (revenue/ui.ts): GSTR-1 customers, the customer list, the default rules */
async function withCustomers(g1: RevInputs['g1'], bookRows: unknown[][], listFile?: { name: string; bytes: Uint8Array }) {
  const rows = bookRows as never[][];
  const list = listFile ? ((await classify(listFile.name, listFile.bytes, noPdf))[0].customers ?? []) : [];
  const dir = customersFromG1(g1, rows, list, DEFAULT_MATCH.tol);
  const sug =
    rows.length && dir.size
      ? customerSuggestions(rows, dir, {
          minScore: DEFAULT_CUST.nameMin / 100,
          tol: DEFAULT_MATCH.tol,
          compare: DEFAULT_MATCH.compare,
        })
      : [];
  const byName = new Map<string, Set<string>>();
  for (const x of list) {
    const k = nameKey(x.name);
    if (k) (byName.get(k) ?? byName.set(k, new Set()).get(k)!).add(x.gstin);
  }
  const listAliases = new Map<string, string>();
  for (const [k, gs] of byName) if (gs.size === 1) listAliases.set(k, [...gs][0]);
  const map = resolveCustomers(sug, DEFAULT_CUST, listAliases, {});
  const aliases = new Map([...map].map(([k, m]) => [k, m.gstin] as [string, string]));
  return {
    rows: aliases.size ? applyCustomerAliases(rows, aliases) : rows,
    customers: [...map].map(([k, m]) => ({ key: k, ...m })),
  };
}

scenario(
  'revenue-register-3b',
  'Revenue reco, sales register route, with GSTR-1 and GSTR-3B (test/fixtures/revenue)',
  async () => {
    const { g1, threeB } = revFixtures();
    const { rows: reg, customers } = await withCustomers(
      g1,
      await salesRegister('demo_rev_sales_register.xlsx', readBytes(REV + 'demo_rev_sales_register.xlsx')),
    );
    const r = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB, user: emptyUser() });
    const book = await revenueWorkbook(r, await revMeta('Sales register', g1, threeB, reg));
    return plain({
      customers,
      result: r,
      workbook: await dumpBook(await finish(book, 'revenue', '32AAACJ1234K1Z5', FY)),
    }) as Snapshot;
  },
);

scenario(
  'revenue-gl-customers',
  'Revenue reco, GL dump route with revenue ledgers guessed and customers named from the customer list',
  async () => {
    const { g1, threeB } = revFixtures();
    const dump = parseBooks(
      'demo_rev_gl_dump.xlsx',
      (await readTable('demo_rev_gl_dump.xlsx', readBytes(REV + 'demo_rev_gl_dump.xlsx')))[0].rows,
    );
    const gl = glDocs([dump], {}, FY);
    const { rows, customers } = await withCustomers(
      g1,
      gl.docs.map(d => d.row),
      { name: 'demo_rev_customers.xlsx', bytes: readBytes(REV + 'demo_rev_customers.xlsx') },
    );
    const r = runRevenue({ fy: FY, books: { rows, source: 'gl' }, g1, threeB, user: emptyUser() });
    const book = await revenueWorkbook(
      r,
      await revMeta('Day book / GL dump (revenue ledgers)', g1, threeB, rows, {
        ledgers: gl.ledgers.map(l => ({ ...l, cls: l.guess ?? null })),
      }),
    );
    return plain({
      ledgers: gl.ledgers,
      customers,
      result: r,
      workbook: await dumpBook(await finish(book, 'revenue', '32AAACJ1234K1Z5', FY)),
    }) as Snapshot;
  },
);

scenario(
  'revenue-demo',
  'Revenue reco on the bundled demo company (src/app/demo/revenue): register route, no GSTR-3B files',
  async () => {
    const dir = here('../../src/app/demo/revenue/');
    const g1Files = readdirSync(dir)
      .filter(f => f.startsWith('demo_rev_gstr1_'))
      .sort()
      .map(f => ({ name: f, json: JSON.parse(readFileSync(dir + f, 'utf8')) as Gstr1Json }));
    const g1 = processGstr1(g1Files, FY, fyShift(FY, 1), []).rows;
    const { rows: reg, customers } = await withCustomers(
      g1,
      await salesRegister('demo_rev_sales_register.xlsx', readBytes(dir + 'demo_rev_sales_register.xlsx')),
      { name: 'demo_rev_customers.xlsx', bytes: readBytes(dir + 'demo_rev_customers.xlsx') },
    );
    const r = runRevenue({ fy: FY, books: { rows: reg, source: 'register' }, g1, threeB: [], user: emptyUser() });
    const book = await revenueWorkbook(r, await revMeta('Sales register', g1, [], reg));
    return plain({
      customers,
      result: r,
      workbook: await dumpBook(await finish(book, 'revenue', '32AAACJ1234K1Z5', FY)),
    }) as Snapshot;
  },
);

// ------------------------------------------------------------------------------------------------ old workpapers
// Every workpaper saved by an earlier version (test/workpapers/v*) is opened by the current build, as compat.test.ts does,
// and what comes back is pinned: the saved settings and files, a refreshed ITC workbook, the reasons read from Revenue.
const WP = here('../workpapers/');
for (const dirName of existsSync(WP)
  ? readdirSync(WP)
      .filter(d => /^v\d/.test(d))
      .sort()
  : []) {
  for (const f of readdirSync(WP + dirName)
    .filter(x => x.endsWith('.xlsx'))
    .sort()) {
    scenario(
      `compat-${dirName}-${f.replace(/\.xlsx$/, '')}`,
      `Old workpaper ${dirName}/${f} opened by the current build`,
      async () => {
        const bytes = readBytes(`${WP}${dirName}/${f}`);
        const [fi] = await classify(f, bytes, noPdf);
        const rd = await Reader.open(bytes);
        const saved = fi.saved ? await readSavedFiles(rd, fi.saved) : [];
        const out: Snapshot = {
          recognised: line(fi),
          tab: fi.saved?.tab ?? null,
          savedKeys: Object.keys(fi.saved?.keys ?? {}).sort(),
          savedFiles: saved.map(x => `${x.name} | ${x.kind} | ${x.bytes.length} bytes`),
          savedState: fi.saved ? { ...fi.saved, files: undefined } : null,
        };
        if (fi.note === 'ITC reconciliation workbook') {
          const r = await buildItc(tpl('ITC_Recon_Template.xlsx'), [fi], fi.fy || '2025-26', { gstin: fi.gstin, ...pageExtra });
          out.refreshed = {
            periods: r.periods,
            position: r.position,
            warnings: warnTxt(r.warns),
            workbook: await dumpBook(await finish(r.bytes, 'itc', fi.gstin ?? '', fi.fy || '2025-26')),
          };
        }
        if (rd.has(ITEMS_SHEET)) out.reasonsReadBack = readItemsSheet(await readRows(rd, ITEMS_SHEET, 1));
        return plain(out) as Snapshot;
      },
    );
  }
}

// ------------------------------------------------------------------------------------------------ runner
const update = process.argv.includes('--update');
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const chosen = scenarios.filter(s => !only.length || only.includes(s.name));
if (only.length && chosen.length !== only.length)
  throw new Error(
    `Unknown scenario: ${only.filter(n => !scenarios.some(s => s.name === n)).join(', ')}. Known: ${scenarios.map(s => s.name).join(', ')}`,
  );
mkdirSync(SNAP, { recursive: true });
let failed = 0;
for (const s of chosen) {
  const path = SNAP + s.name + '.json';
  let got: Snapshot;
  try {
    got = JSON.parse(JSON.stringify(await s.run())) as Snapshot;
  } catch (e) {
    failed++;
    console.log(`✗ ${s.name}: the tool stopped with an error: ${e instanceof Error ? e.stack : e}`);
    continue;
  }
  if (update) {
    writeFileSync(path, pretty(got));
    console.log(`✎ ${s.name}: snapshot written. Read the diff before committing.`);
    continue;
  }
  if (!existsSync(path)) {
    failed++;
    console.log(`✗ ${s.name}: no snapshot yet. Run: npm run test:golden -- --update`);
    continue;
  }
  const d = diffs(JSON.parse(readFileSync(path, 'utf8')), got);
  if (d.length) {
    failed++;
    console.log(`✗ ${s.name}: results changed (${s.about})\n  ${d.join('\n  ')}`);
  } else console.log(`✓ ${s.name}`);
}
if (!only.length && !update) {
  const known = new Set(scenarios.map(s => s.name + '.json'));
  for (const f of readdirSync(SNAP).filter(f => f.endsWith('.json') && !known.has(f))) {
    failed++;
    console.log(`✗ ${f}: snapshot without a scenario (scenario removed or renamed?)`);
  }
}
console.log(
  failed
    ? `\n${failed} golden scenario(s) differ. A refactor must not change a snapshot.`
    : `\ngolden: ${chosen.length} scenarios ${update ? 'written' : 'unchanged'}`,
);
process.exit(failed ? 1 : 0);
