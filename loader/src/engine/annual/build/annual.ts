// The Annual return (GSTR-9) workbook build. (Moved out of build.ts, which re-exports everything here.)
import { step } from '../../../ui/progress';
import { G1File, is1AName, processGstr1 } from '../../parse/gstr1';
import { process2b } from '../../parse/gstr2b';
import { processPortal9 } from '../../parse/portal9';
import { processGstr9c } from '../../parse/portal9c';
import { CHECK_8A, compare8A, processPortal8A } from '../../parse/check8a';
import { Warn, fyOfPeriod, fyShift, pushAll, r2 } from '../../../lib/util';
import { Reader, Workbook, type V } from '../../../io/xlsx';
import { RAW_SHEETS, fingerprint, seal, sealLines, readRows } from '../../../io/integrity';
import {
  LEGACY,
  fixReconLayout,
  helperHeaderCells,
  salesMonthRows,
  supplierRows,
  withHelpers,
  reviewerCells,
} from '../../../reports/reconsheets';
import { readReversals, reversalBooksRows } from '../../purchases/reversals';
import { Category, booksColumns } from '../../purchases/gstr9cat';
import { DEFAULT_MATCH, describeMatch, normNo, reconPurchases, reconSales } from '../../purchases/recon';
import { WORKPAPERS_SHEET, workpaperCells } from '../annualwp';
import { lateReturns, rateIssues, type Extra } from '../../review/extras';
import REVIEW_ROWS from '../../review/reviewrows.json';
import type { InFile } from '../../../types/files';
import { row } from './shared';
import { keepEditedTypes, reconStateFor } from './readstate';
import type { ReconExtra } from '../../../types/build';
import { LOADER_VERSION } from '../../../lib/version';

const p9Present = (fs: InFile[], py: string) => fs.some(f => f.kind === 'GSTR-9 (portal)' && f.fy !== py);
export interface BuildResult {
  bytes: Uint8Array;
  warns: Warn[];
  summary: Record<string, number>;
  counts: Record<string, number>;
  recon?: any;
}

export async function buildWorkbook(
  template: Uint8Array,
  files: InFile[],
  fy: string,
  extra: { legalName?: string; gstin?: string; sales?: any[][]; purchases?: any[][] } & ReconExtra,
): Promise<BuildResult> {
  const warns: Warn[] = [];
  const py = fyShift(fy, -1),
    ny = fyShift(fy, 1);
  const base = files.find(f => f.kind === 'Workbook' && f.note !== 'ITC reconciliation workbook');
  const wb = await Workbook.open(base?.bytes ?? template);
  const written: Record<string, any[][]> = {};
  const origWrite = wb.writeRows.bind(wb);
  wb.writeRows = async (name: string, start: number, data: any[][]) => {
    if (RAW_SHEETS.includes(name)) written[name] = data;
    return origWrite(name, start, data);
  };
  // previous fingerprints (refreshing an existing workbook keeps those of sheets not reloaded)
  const prevFp: Record<string, [string, number]> = {};
  if (base) {
    const rd = await Reader.open(base.bytes!);
    if (rd.has('_Integrity'))
      for (const [ref, c] of await rd.sheet('_Integrity')) {
        if (!ref.startsWith('A') || +ref.slice(1) < 4) continue;
        const r = ref.slice(1);
        prevFp[String(c.v)] = [
          String((await rd.get('_Integrity', 'B' + r)).v ?? ''),
          Number((await rd.get('_Integrity', 'C' + r)).v ?? 0),
        ];
      }
  }
  if (!wb.has('RAW_GSTR1'))
    throw new Error(
      `${base?.name} is not the GSTR-9 workbook made by this tool. Drop the workbook you downloaded from the Annual return tab`,
    );

  // GSTIN consistency
  const gstins = new Set(files.filter(f => f.gstin).map(f => f.gstin));
  if (gstins.size > 1)
    warns.push({ level: 'error', file: '', msg: `Files belong to different GSTINs: ${[...gstins].join(', ')}` });
  const gstin = extra.gstin || [...gstins][0] || '';

  // ---- GSTR-1
  const g1 = files.filter(f => f.kind === 'GSTR-1').map(f => ({ name: f.name, json: f.json }) as G1File);
  await step('Reading GSTR-1…', 0.1);
  const { rows: g1rows, hsn, docs: g1docs } = processGstr1(g1, fy, ny, warns);
  const keep = (n: number) => !!base && n === 0; // refreshing an existing workbook: leave sheets alone when no new files of that type
  if (!keep(g1.length)) await wb.writeRows('RAW_GSTR1', 6, g1rows.map(row));
  // HSN raw + aggregated Table 17
  if (!keep(g1.length))
    await wb.writeRows(
      'RAW_GSTR1_HSN',
      6,
      hsn.map(h => [
        String(h.hsn_sc ?? ''),
        h.desc ?? '',
        h.uqc ?? '',
        r2(+h.qty || 0),
        r2(+h.txval || 0),
        +h.rt || 0,
        r2(+h.iamt || 0),
        r2(+h.camt || 0),
        r2(+h.samt || 0),
        r2(+h.csamt || 0),
        h.period,
        h.tag,
      ]),
    );
  const agg = new Map<string, any>();
  for (const h of hsn) {
    const k = `${h.hsn_sc}|${(h.uqc || '').toUpperCase()}|${+h.rt || 0}`;
    const a = agg.get(k) || {
      hsn: String(h.hsn_sc),
      desc: h.desc || '',
      uqc: (h.uqc || '').toUpperCase(),
      qty: 0,
      tx: 0,
      rt: +h.rt || 0,
      i: 0,
      c: 0,
      s: 0,
      cs: 0,
    };
    a.qty += +h.qty || 0;
    a.tx += +h.txval || 0;
    a.i += +h.iamt || 0;
    a.c += +h.camt || 0;
    a.s += +h.samt || 0;
    a.cs += +h.csamt || 0;
    agg.set(k, a);
  }
  const hsnCells: Record<string, any> = {};
  [...agg.values()]
    .sort((a, b) => a.hsn.localeCompare(b.hsn))
    .forEach((a, i) => {
      const r = 7 + i;
      if (r > 1506) return;
      Object.assign(hsnCells, {
        [`A${r}`]: a.hsn,
        [`B${r}`]: a.desc,
        [`C${r}`]: a.uqc,
        [`D${r}`]: r2(a.qty),
        [`E${r}`]: r2(a.tx),
        [`F${r}`]: 'No',
        [`G${r}`]: a.rt,
        [`H${r}`]: r2(a.i),
        [`I${r}`]: r2(a.c),
        [`J${r}`]: r2(a.s),
        [`K${r}`]: r2(a.cs),
        [`L${r}`]: 'Add',
        [`M${r}`]: 'GSTR-1',
      });
    });
  if (agg.size > 1500)
    warns.push({ level: 'warn', file: '', msg: `Table 17 has ${agg.size} HSN lines; only the first 1500 were written` });
  if (Object.keys(hsnCells).length) await wb.setCells('17 HSN Outward', hsnCells);

  // ---- GSTR-3B
  const tb = files.filter(f => f.kind === 'GSTR-3B' && f.threeB);
  const seen3b = new Map<string, string>();
  const rows3b: any[] = [],
    pay: any[] = [];
  const filings3b: { period: string; arnDate: string }[] = [];
  for (const f of tb) {
    const t = f.threeB!;
    for (const p of t.problems) warns.push({ level: 'warn', file: f.name, msg: p });
    // next FY April-October: Table 4 only, as NY4A1..NY4B2, for the checks on Tables 12 / 13 (ICAI TG on GSTR-9, Nov 2026,
    // pp.92-94: 4A of those returns for Table 13, 4B for Table 12; returns filed up to 30 November)
    if (fyOfPeriod(t.period) === ny && +t.period.slice(0, 2) >= 4 && +t.period.slice(0, 2) <= 10) {
      if (seen3b.has(t.period)) continue;
      seen3b.set(t.period, f.name);
      const m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})$/.exec(t.arnDate.trim());
      if (m && `${m[3]}${m[2]}${m[1]}` > `${ny.slice(0, 4)}1130`)
        warns.push({
          level: 'warn',
          file: f.name,
          msg: `3B ${t.period} was filed on ${t.arnDate}, after 30 November ${ny.slice(0, 4)}: credit of ${fy} taken in it is time-barred (section 16(4)); it is still counted in the Table 12 / 13 checks`,
        });
      pushAll(
        rows3b,
        t.rows.filter(r => /^4[ABD]/.test(r.key)).map(r => row({ ...r, key: 'NY' + r.key })),
      );
      continue;
    }
    if (fyOfPeriod(t.period) !== fy) {
      warns.push({ level: 'info', file: f.name, msg: `3B ${t.period} is not in FY ${fy} or April-October ${ny}; skipped` });
      continue;
    }
    if (seen3b.has(t.period)) {
      warns.push({ level: 'warn', file: f.name, msg: `3B for ${t.period} already loaded from ${seen3b.get(t.period)}; skipped` });
      continue;
    }
    seen3b.set(t.period, f.name);
    filings3b.push({ period: t.period, arnDate: t.arnDate });
    pushAll(rows3b, t.rows.map(row));
    pushAll(
      pay,
      t.pay.map(p => [p.key, p.amount, t.period, f.name]),
    );
  }
  const months = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => String(m).padStart(2, '0') + (m >= 4 ? fy.slice(0, 4) : +fy.slice(0, 4) + 1),
  );
  const missing3b = months.filter(m => !seen3b.has(m));
  if (missing3b.length)
    warns.push({
      level: 'error',
      file: '',
      msg: `GSTR-3B ${fy} missing for: ${missing3b.map(m => m.slice(0, 2) + '/' + m.slice(2)).join(', ')} (QRMP filers: only quarter-end months are expected)`,
    });
  const nyLoaded3b = [...seen3b.keys()].filter(p => fyOfPeriod(p) === ny);
  if (tb.length && nyLoaded3b.length < 7)
    warns.push({
      level: 'info',
      file: '',
      msg: nyLoaded3b.length
        ? `GSTR-3B ${ny} (Apr–Oct, for the Table 12 / 13 checks) missing for: ${[4, 5, 6, 7, 8, 9, 10]
            .map(m => String(m).padStart(2, '0') + ny.slice(0, 4))
            .filter(m => !seen3b.has(m))
            .map(m => m.slice(0, 2) + '/' + m.slice(2))
            .join(', ')} (QRMP filers: only quarter-end months are expected)`
        : `No GSTR-3B of ${ny} (April–October) loaded: the checks of Tables 12 and 13 against the next year's GSTR-3B stay empty`,
    });
  if (!keep(tb.length)) {
    await wb.writeRows('RAW_3B', 6, rows3b);
    await wb.writeRows('RAW_3B_PAY', 6, pay);
  }

  // ---- GSTR-2B
  const b2 = files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json }));
  await step('Reading GSTR-2B…', 0.3);
  const { rows: r2b, periods } = process2b(b2, fy, py, ny, warns);
  if (!keep(b2.length)) await wb.writeRows('RAW_2B', 6, r2b.map(row));
  const fmtM = (l: string[]) => l.map(m => m.slice(0, 2) + '/' + m.slice(2)).join(', ');
  const nyMonths = [4, 5, 6, 7, 8, 9, 10].map(m => String(m).padStart(2, '0') + ny.slice(0, 4));
  const missing2b = months.filter(m => !periods.includes(m));
  if (missing2b.length) warns.push({ level: 'error', file: '', msg: `GSTR-2B ${fy} missing for: ${fmtM(missing2b)}` });
  const missing2bNy = nyMonths.filter(m => !periods.includes(m));
  if (missing2bNy.length)
    warns.push({ level: 'warn', file: '', msg: `GSTR-2B ${ny} (Apr–Oct, for 8A/8C/13) missing for: ${fmtM(missing2bNy)}` });
  // GSTR-1: quarterly returns cover their whole quarter
  const g1cov = new Set<string>();
  for (const f of files.filter(x => x.kind === 'GSTR-1' && !is1AName(x.name))) {
    const p = String(f.json.fp);
    if (f.json.filing_typ === 'Q') {
      const m = +p.slice(0, 2);
      [m - 2, m - 1, m].forEach(x => g1cov.add(String(x).padStart(2, '0') + p.slice(2)));
    } else g1cov.add(p);
  }
  const missing1 = months.filter(m => !g1cov.has(m));
  if (missing1.length) warns.push({ level: 'error', file: '', msg: `GSTR-1 ${fy} missing for: ${fmtM(missing1)}` });
  const missing1Ny = nyMonths.filter(m => !g1cov.has(m));
  if (missing1Ny.length)
    warns.push({ level: 'warn', file: '', msg: `GSTR-1 ${ny} (Apr–Oct, for Tables 10/11) missing for: ${fmtM(missing1Ny)}` });
  if (!p9Present(files, py))
    warns.push({ level: 'warn', file: '', msg: 'Portal GSTR-9 JSON not loaded - Pre-filled (Portal) columns will be blank' });

  // ---- Portal GSTR-9: this year's auto-drafted JSON, and last year's filed JSON (for the Reviewer checks on 6A1 and 9C 12B)
  const p9all = files.filter(f => f.kind === 'GSTR-9 (portal)');
  const p9py = p9all.filter(f => f.fy === py);
  const p9 = p9all.filter(f => f.fy !== py);
  if (p9.length > 1) warns.push({ level: 'warn', file: '', msg: 'More than one portal GSTR-9 JSON; using the first' });
  if (p9.length) {
    const p = processPortal9(p9[0].json);
    if (p.fy && p.fy !== fy)
      warns.push({ level: 'error', file: p9[0].name, msg: `Portal GSTR-9 is for FY ${p.fy}, workbook FY is ${fy}` });
    await wb.writeRows('RAW_Portal9', 6, p.rows.map(row));
  }
  // last year's filed returns (GSTR-9 JSON and GSTR-9C JSON) on PY_GSTR9; one of the two may come later, so the other's rows stay
  const c9py = files.filter(f => f.kind === 'GSTR-9C (filed)' && f.fy === py);
  const c9other = files.filter(f => f.kind === 'GSTR-9C (filed)' && f.fy !== py);
  for (const f of c9other)
    warns.push({
      level: 'warn',
      file: f.name,
      msg: `GSTR-9C of ${f.fy || 'an unknown year'} is not last year's (${py}); ignored`,
    });
  if ((p9py.length || c9py.length) && !wb.has('PY_GSTR9'))
    warns.push({
      level: 'warn',
      file: [...p9py, ...c9py].map(f => f.name).join(', '),
      msg: `Last year's GSTR-9 / 9C JSON not used: ${base?.name ?? 'this workbook'} was made before the Reviewer sheet existed (v0.26) and has no PY_GSTR9 or Reviewer sheet. Build a fresh annual workbook (drop your saved workpapers without the old GSTR-9 workbook) to get them`,
    });
  if ((p9py.length || c9py.length) && wb.has('PY_GSTR9')) {
    if (p9py.length > 1) warns.push({ level: 'warn', file: '', msg: `More than one GSTR-9 JSON of ${py}; using the first` });
    if (c9py.length > 1) warns.push({ level: 'warn', file: '', msg: `More than one GSTR-9C JSON of ${py}; using the first` });
    const kept: V[][] = [];
    if (base) {
      const old = await readRows(await Reader.open(base.bytes!), 'PY_GSTR9', 6).catch(() => [] as V[][]);
      for (const r of old) {
        const k = String(r[0] ?? '');
        if (!k) continue;
        const is9c = k.startsWith('9C-');
        if ((is9c && !c9py.length) || (!is9c && !p9py.length)) kept.push(r);
      }
    }
    const fresh = [
      ...(p9py.length ? processPortal9(p9py[0].json).rows.map(row) : []),
      ...(c9py.length ? processGstr9c(c9py[0].json).rows.map(row) : []),
    ];
    await wb.writeRows('PY_GSTR9', 6, [...kept, ...fresh]);
    if (p9py.length)
      warns.push({
        level: 'info',
        file: p9py[0].name,
        msg: `GSTR-9 of ${py} read (filed return): used for the Reviewer checks on 6A1 and 9C 12B`,
      });
    if (c9py.length)
      warns.push({
        level: 'info',
        file: c9py[0].name,
        msg: `GSTR-9C of ${py} read (filed return): its 12C is compared with 12B of this year`,
      });
  }

  // ---- Basic
  const legal = extra.legalName || tb.find(f => f.threeB?.legalName)?.threeB?.legalName || '';
  const basic: Record<string, any> = { C6: gstin, C7: fy };
  if (legal) basic.C4 = legal;
  await wb.setCells('Basic', basic);

  // ---- registers (mapped in the Loader) → Books sheets
  if (extra.sales)
    extra = { ...extra, sales: await keepEditedTypes(extra.sales, base ? await Reader.open(base.bytes!) : null, warns) };
  if (extra.sales) await wb.fillTable('Books_Sales', 6, extra.sales, 16);
  if (extra.purchases) await wb.fillTable('Books_Purchase', 6, extra.purchases, 18);

  // ---- reconciliation (needs books + returns; books come from the mapped registers or from the dropped workbook)
  const baseRd = base ? await Reader.open(base.bytes!) : null;
  await fixReconLayout(wb, baseRd);
  const rawOf = async (sh: string) => written[sh] ?? (baseRd && baseRd.has(sh) ? await readRows(baseRd, sh, 6) : []);
  const booksOf = async (sh: string, given?: any[][]) => given ?? (baseRd && baseRd.has(sh) ? await readRows(baseRd, sh, 6) : []);
  const { remarks, manual, keepApart, rcm, reviewer, cat } = await reconStateFor(baseRd, files, 'annual');
  const mo = extra.match ?? DEFAULT_MATCH;
  const recon: any = {};
  const bp = (await booksOf('Books_Purchase', extra.purchases)).filter(
    r => r && r[4] !== 'REVERSAL' && [12, 13, 14, 15, 16].some(i => typeof r[i] === 'number' && r[i] !== 0),
  );
  const bs = (await booksOf('Books_Sales', extra.sales)).filter(
    r => r && [11, 12, 13, 14, 15].some(i => typeof r[i] === 'number' && r[i] !== 0),
  );
  const raw2b = await rawOf('RAW_2B'),
    raw1 = await rawOf('RAW_GSTR1');
  // Table 8A download from the portal: document-by-document check against what this tool counts in 8A
  const f8a = files.filter(f => f.kind === 'GSTR-9 8A (portal)');
  if (f8a.length && wb.has(CHECK_8A)) {
    if (f8a.length > 1) warns.push({ level: 'warn', file: '', msg: 'More than one Table 8A download; using the first' });
    const p8 = processPortal8A(f8a[0].json);
    if (p8.fy && p8.fy !== fy)
      warns.push({ level: 'error', file: f8a[0].name, msg: `Table 8A download is for FY ${p8.fy}, workbook FY is ${fy}` });
    if (!raw2b.length)
      warns.push({
        level: 'warn',
        file: f8a[0].name,
        msg: 'No GSTR-2B loaded, so nothing to compare the Table 8A download with',
      });
    const c = compare8A(p8.docs, raw2b);
    await wb.writeRows(CHECK_8A, 6, c.rows);
    const bad = c.counts['Differs'] + c.counts['Only in portal 8A'] + c.counts['Only in tool 8A'];
    if (bad)
      warns.push({
        level: 'warn',
        file: f8a[0].name,
        msg: `Table 8A: ${bad} document(s) differ between the portal and this tool (portal ${c.portalTot.toLocaleString('en-IN')}, tool ${c.toolTot.toLocaleString('en-IN')}). See sheet ${CHECK_8A}`,
      });
  }
  if (extra.revenueCompare && wb.has('Revenue_Compare')) {
    await wb.writeRows('Revenue_Compare', 6, extra.revenueCompare.rows);
    if (extra.revenueCompare.unexplained)
      warns.push({
        level: 'warn',
        file: 'Revenue_Compare',
        msg: `Compare sales: ${extra.revenueCompare.unexplained} statement(s) (books to GSTR-1, GSTR-1 to GSTR-3B) still have a difference that is not explained. See sheet Revenue_Compare`,
      });
  }
  if (wb.has('Recon_Purchases')) {
    if (bp.length && raw2b.length) {
      const notes: string[] = [];
      const dp = extra.decisions?.purchases;
      await step('Matching purchases with GSTR-2B…', 0.5, `${bp.length} books lines`);
      const pr = reconPurchases(
        bp,
        raw2b,
        fy,
        ny,
        remarks,
        dp?.manual ?? manual.Recon_Purchases,
        notes,
        mo,
        dp?.keepApart ?? keepApart.Recon_Purchases,
        dp?.rcm ?? rcm,
        dp?.cat ?? cat,
        extra.keywords,
      );
      // GSTR-9 category (Input Reco): the nature and treatment of each document become the Supply Type / ITC Type / ITC Status
      // of its Books_Purchase lines, which the annual workbook turns into the Table 6 / 7 / 8 keys
      const catOf = new Map<string, Category>();
      for (const r of pr.rows as any[]) {
        const c = r.cat as Category | undefined,
          id = String(r[28] ?? '').split('~')[0];
        if (c && id.startsWith('B|')) catOf.set(id, c);
      }
      // reversals not tied to an invoice (Input Reco workpaper: Reversals and Rule42 sheets) become REVERSAL lines
      const itcWp = files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook' && f.bytes);
      const rv = itcWp ? await readReversals(await Reader.open(itcWp.bytes!)) : { lines: [], warns: [] };
      rv.warns.forEach(m => warns.push({ level: 'warn', file: 'Reversals', msg: m }));
      const allBooks = await booksOf('Books_Purchase', extra.purchases);
      const oldRev = allBooks.filter(r => r && r[4] === 'REVERSAL');
      if (catOf.size || rv.lines.length || oldRev.length || (!itcWp && extra.reversals?.length)) {
        const all = allBooks.filter(r => !(r && r[4] === 'REVERSAL'));
        let n = 0;
        const out = all.map(r => {
          if (!r) return r;
          const neg = [12, 13, 14, 15, 16].reduce((a, i) => a + (+r[i] || 0), 0) < 0;
          const c = catOf.get(
            `B|${String(r[3] ?? '')
              .trim()
              .toUpperCase()}|${normNo(r[1])}${neg ? '|CN' : ''}`,
          );
          if (!c) return r;
          const k = booksColumns(c, ny),
            o = [...r];
          [o[4], o[5], o[6]] = [k.supply, k.itcType, k.status];
          if (k.claimFy) o[7] = k.claimFy;
          n++;
          return o;
        });
        // the Input Reco workpaper's reversals win; else the lines typed in the Loader; else those already in the workbook
        const typed =
          !itcWp && extra.reversals
            ? reversalBooksRows(extra.reversals.map(l => ({ ...l, source: 'Reversals' as const })))
            : null;
        const revRows = itcWp ? reversalBooksRows(rv.lines) : (typed ?? oldRev);
        if (n || revRows.length || oldRev.length || typed) await wb.fillTable('Books_Purchase', 6, [...out, ...revRows], 18);
      }
      notes.forEach(m => warns.push({ level: 'warn', file: 'Recon_Purchases', msg: m }));
      await wb.writeRows('Recon_Purchases', 16, withHelpers(pr.rows, LEGACY, reviewer.Recon_Purchases), true);
      await wb.setCells('Recon_Purchases', helperHeaderCells(LEGACY));
      await wb.writeRows('Recon_Suppliers', 6, supplierRows(pr.supRows, mo.tol), true);
      await wb.setCells('Recon_Purchases', { G3: `Tax = CGST + SGST + IGST + cess. ${describeMatch(mo)}` });
      recon.purchases = pr.stats;
    } else if (bp.length || raw2b.length)
      warns.push({
        level: 'info',
        file: '',
        msg: `Purchase reconciliation skipped: ${bp.length ? 'no GSTR-2B data' : 'no purchase register'} yet`,
      });
    if (bs.length && raw1.length) {
      const notes: string[] = [];
      const ds = extra.decisions?.sales;
      await step('Matching sales with GSTR-1…', 0.65, `${bs.length} books lines`);
      const sr = reconSales(
        bs,
        raw1,
        fy,
        ny,
        remarks,
        ds?.manual ?? manual.Recon_Sales,
        notes,
        mo,
        ds?.keepApart ?? keepApart.Recon_Sales,
      );
      await wb.setCells('Recon_Sales', { G3: describeMatch(mo) });
      notes.forEach(m => warns.push({ level: 'warn', file: 'Recon_Sales', msg: m }));
      await wb.writeRows(
        'Recon_Sales',
        16,
        sr.rows.map(x => [...x, ...reviewerCells(reviewer.Recon_Sales, x[22])]),
        true,
      );
      await wb.writeRows('Recon_Sales_Monthly', 6, salesMonthRows(sr.monthly), true);
      recon.sales = sr.stats;
    } else if (bs.length || raw1.length)
      warns.push({
        level: 'info',
        file: '',
        msg: `Sales reconciliation skipped: ${bs.length ? 'no GSTR-1 data' : 'no sales register'} yet`,
      });
  }

  // figures of the Input Reco, Revenue reco and GST ledger flow workpapers dropped with the files
  if (wb.has(WORKPAPERS_SHEET)) {
    const wp = await workpaperCells(files, warns);
    if (wp.loaded.length) await wb.setCells(WORKPAPERS_SHEET, { ...wp.cells, B4: extra.wpTol ?? 1 });
    recon.workpapers = wp.loaded;
  }

  // checks the Reviewer sheet shows that need the returns' own rows (only when those returns were loaded now)
  if (wb.has('Reviewer')) {
    const rr = REVIEW_ROWS as Record<string, number>;
    const cells: Record<string, string | number> = {};
    const put = (code: string, x: Extra) => {
      if (!rr[code]) return;
      cells['E' + rr[code]] = x.value;
      cells['K' + rr[code]] = x.detail;
    };
    if (g1.length) put('N-RATE', rateIssues(g1docs.filter(d => d.dfy === fy)));
    if (filings3b.length) put('N-LATE3B', lateReturns(filings3b));
    if (Object.keys(cells).length) await wb.setCells('Reviewer', cells);
  }

  // fingerprints of the imported data, checked again when the JSON is generated
  const fpRows: any[][] = [
    ['built_at', new Date().toISOString().slice(0, 16).replace('T', ' '), null],
    ['loader_version', LOADER_VERSION, null],
  ];
  for (const sh of RAW_SHEETS) {
    if (written[sh]) {
      const f = await fingerprint(written[sh]);
      fpRows.push([sh, f.hash, f.count]);
    } else if (prevFp[sh]) fpRows.push([sh, ...prevFp[sh]]);
    else {
      const f = await fingerprint([]);
      fpRows.push([sh, f.hash, 0]);
    }
  }
  fpRows.push(['signature', await seal(sealLines(fpRows, gstin, fy)), null]);
  if (wb.has('_Integrity')) await wb.writeRows('_Integrity', 4, fpRows);
  else
    warns.push({
      level: 'warn',
      file: base?.name ?? '',
      msg: 'Workbook has no fingerprint sheet (older version) - edit checks will be limited. Rebuild from the Loader template to enable them.',
    });

  const summary: Record<string, number> = {};
  for (const r of g1rows) if (r.key) summary['GSTR-1 ' + r.key] = r2((summary['GSTR-1 ' + r.key] || 0) + r.amt[0]);
  for (const r of r2b)
    if (r.key)
      summary['2B ' + r.key + ' (tax)'] = r2(
        (summary['2B ' + r.key + ' (tax)'] || 0) + r.amt[1] + r.amt[2] + r.amt[3] + r.amt[4],
      );
  const counts = {
    'GSTR-1 documents': g1rows.length,
    'HSN lines': agg.size,
    'GSTR-3B months': seen3b.size,
    'GSTR-2B documents': r2b.length,
    'Portal GSTR-9': p9.length ? 1 : 0,
  };
  await step('Writing the Excel file…', 0.85);
  return { bytes: await wb.save(), warns, summary, counts, recon };
}
