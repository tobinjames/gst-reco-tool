// The Input Reco (ITC reconciliation) workbook build, and the GSTR-9 bridge month rows it shares with the Annual return.
// (Moved out of build.ts, which re-exports everything here.)
import { step } from '../../../ui/progress';
import { process2b } from '../../parse/gstr2b';
import { Warn, fyOfPeriod, fyShift, pushAll, r2 } from '../../../lib/util';
import { Reader, V, Workbook } from '../../../io/xlsx';
import { readRows } from '../../../io/integrity';
import {
  B2,
  helperHeaderCells,
  layoutOf,
  monthRows,
  summaryCells,
  supplierRows,
  withHelpers,
} from '../../../reports/reconsheets';
import { DEFAULT_MATCH, describeMatch, reconPurchases } from '../../purchases/recon';
import type { InFile } from '../../../types/files';
import { row } from './shared';
import type { ReconExtra } from '../../../types/build';
import { readReconState } from './readstate';

/** GSTR9_Bridge (B2 layout): row of the first of the twelve month rows */
export const BRIDGE_MONTH_ROW = 52;
/** Rule42 (B2 layout): row of the first of the twelve month rows of section A */
export const RULE42_MONTH_ROW = 9;
/** ITC_Summary (B2 layout): row of the first of the twelve month rows; C6 head shown, C7 interest rate, C8 interest runs up to */
export const SUMMARY_MONTH_ROW = 42;
/** the twelve months of an FY as MM/YYYY, April first */
export const bridgeMonths = (fy: string) =>
  [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map(
    m => `${String(m).padStart(2, '0')}/${m >= 4 ? fy.slice(0, 4) : +fy.slice(0, 4) + 1}`,
  );
export interface ItcResult {
  bytes: Uint8Array;
  warns: Warn[];
  recon?: any;
  periods: string[];
  position: Record<string, number[]>;
}
export async function buildItc(
  template: Uint8Array,
  files: InFile[],
  fy: string,
  extra: { legalName?: string; gstin?: string; purchases?: any[][] } & ReconExtra,
): Promise<ItcResult> {
  const warns: Warn[] = [];
  const py = fyShift(fy, -1),
    ny = fyShift(fy, 1);
  const base = files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook');
  const baseRd = base ? await Reader.open(base.bytes!) : null;
  // the workbook is written in the B2 layout; a base saved in the original layout is only read (its figures, codes and
  // remarks come across) and the sheets are written afresh on the template
  const baseL = await layoutOf(baseRd);
  const L = B2;
  const wb = await Workbook.open(baseL === B2 && base ? base.bytes! : template);
  const gstins = new Set(files.filter(f => f.gstin).map(f => f.gstin));
  if (gstins.size > 1)
    warns.push({ level: 'error', file: '', msg: `Files belong to different GSTINs: ${[...gstins].join(', ')}` });
  // 2B
  const b2 = files.filter(f => f.kind === 'GSTR-2B').map(f => ({ name: f.name, json: f.json }));
  let raw2b: any[][];
  let periods: string[];
  if (b2.length) {
    await step('Reading GSTR-2B…', 0.2);
    const r = process2b(b2, fy, py, ny, warns);
    raw2b = r.rows.map(row);
    periods = [...r.periods].sort((a, b) => (a.slice(2) + a.slice(0, 2)).localeCompare(b.slice(2) + b.slice(0, 2)));
    await wb.writeRows('RAW_2B', 6, raw2b);
  } else {
    raw2b = baseRd ? await readRows(baseRd, 'RAW_2B', 6) : [];
    periods = [...new Set(raw2b.map(r => String(r[8] ?? '')).filter(Boolean))].sort((a, b) =>
      (a.slice(2) + a.slice(0, 2)).localeCompare(b.slice(2) + b.slice(0, 2)),
    );
    if (baseL !== B2 && raw2b.length) await wb.writeRows('RAW_2B', 6, raw2b, true); // the base is only read: carry its 2B across
  }
  // GSTR-3B (Table 4, for the GSTR-9 category check on GSTR9_Bridge) and the months of the year on that sheet
  const tb = files.filter(f => f.kind === 'GSTR-3B' && f.threeB);
  if (wb.has('RAW_3B') && tb.length) {
    const seen = new Set<string>(),
      rows3b: any[][] = [];
    for (const f of tb) {
      const t = f.threeB!;
      for (const p of t.problems) warns.push({ level: 'warn', file: f.name, msg: p });
      if (fyOfPeriod(t.period) !== fy || seen.has(t.period)) continue;
      seen.add(t.period);
      pushAll(rows3b, t.rows.map(row));
    }
    await wb.writeRows('RAW_3B', 6, rows3b, true);
    const miss = bridgeMonths(fy).filter(m => !seen.has(m.slice(0, 2) + m.slice(3)));
    if (miss.length)
      warns.push({
        level: 'info',
        file: '',
        msg: `GSTR-3B not loaded for ${miss.join(', ')}: the GSTR-3B check on GSTR9_Bridge is incomplete for those months`,
      });
  } else if (wb.has('RAW_3B') && !baseRd?.has('RAW_3B'))
    warns.push({
      level: 'info',
      file: '',
      msg: 'No GSTR-3B loaded: the GSTR-3B check on GSTR9_Bridge stays empty (drop the GSTR-3B PDFs of the year to fill it)',
    });
  if (wb.has('GSTR9_Bridge')) {
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cells: Record<string, V> = {};
    bridgeMonths(fy).forEach((m, i) => {
      cells[`B${BRIDGE_MONTH_ROW + i}`] = `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
      cells[`C${BRIDGE_MONTH_ROW + i}`] = m;
    });
    await wb.setCells('GSTR9_Bridge', cells);
  }
  if (wb.has('ITC_Summary')) {
    // month labels; the head, interest rate and date you set carry over from the saved workpaper (default: 18% to 31 March after the year)
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cells: Record<string, V> = {};
    bridgeMonths(fy).forEach((m, i) => {
      cells[`B${SUMMARY_MONTH_ROW + i}`] = `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
      cells[`C${SUMMARY_MONTH_ROW + i}`] = m;
    });
    const old = async (ref: string) =>
      baseRd?.has('ITC_Summary') && (await layoutOf(baseRd)) === B2 ? (await baseRd.get('ITC_Summary', ref)).v : undefined;
    const head = await old('C6'),
      rate = await old('C7'),
      asof = await old('C8');
    cells.C6 = typeof head === 'string' && head ? head : 'All';
    cells.C7 = typeof rate === 'number' && rate > 0 ? rate : 0.18;
    // Excel date serial of 31 March after the year (days since 1899-12-30)
    cells.C8 =
      typeof asof === 'number' && asof > 40000
        ? asof
        : Math.round((Date.UTC(+fy.slice(0, 4) + 1, 2, 31) - Date.UTC(1899, 11, 30)) / 86400000);
    await wb.setCells('ITC_Summary', cells);
  }
  if (wb.has('Rule42')) {
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const cells: Record<string, V> = {};
    bridgeMonths(fy).forEach((m, i) => {
      cells[`B${RULE42_MONTH_ROW + i}`] = `${MN[+m.slice(0, 2) - 1]} ${m.slice(3)}`;
      cells[`C${RULE42_MONTH_ROW + i}`] = m;
    });
    await wb.setCells('Rule42', cells);
  }
  if (wb.has('Reversals') && extra.reversals) {
    // Reversals sheet (B2 layout): rows 8..107, B month, C rule, D narration, E..H CGST, SGST, IGST, cess
    const cells: Record<string, V> = {};
    for (let i = 0; i < 100; i++) {
      const l = extra.reversals[i],
        r = 8 + i;
      cells[`B${r}`] = l?.period ?? null;
      cells[`C${r}`] = l?.rule ?? null;
      cells[`D${r}`] = l?.narration || null;
      ['E', 'F', 'G', 'H'].forEach((c, k) => (cells[`${c}${r}`] = l && l.amt[k] ? l.amt[k] : null));
    }
    if (extra.reversals.length > 100)
      warns.push({ level: 'warn', file: 'Reversals', msg: 'More than 100 reversal lines: only the first 100 were written' });
    await wb.setCells('Reversals', cells);
  }
  // books
  const bookRows = extra.purchases ?? (baseRd ? await readRows(baseRd, 'Books_Purchase', baseL.b, baseL.co) : []);
  if (extra.purchases || (baseL !== B2 && bookRows.length)) await wb.fillTable('Books_Purchase', L.b, bookRows, 18, L.co);
  const bp = bookRows.filter(r => r && [12, 13, 14, 15, 16].some(i => typeof r[i] === 'number' && r[i] !== 0));
  if (!raw2b.length) warns.push({ level: 'error', file: '', msg: 'No GSTR-2B loaded' });
  if (!bp.length) warns.push({ level: 'error', file: '', msg: 'No purchase register loaded' });
  const position: Record<string, number[]> = {};
  let recon: any;
  if (raw2b.length && bp.length) {
    const { remarks, manual, keepApart, rcm, reviewer, cat } = await readReconState(baseRd);
    const notes: string[] = [];
    const mo = extra.match ?? DEFAULT_MATCH,
      dp = extra.decisions?.purchases;
    await step('Matching purchases with GSTR-2B…', 0.45);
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
    await wb.setCells('Recon_Purchases', { [L.note]: `Tax = CGST + SGST + IGST + cess. ${describeMatch(mo)}` });
    notes.forEach(m => warns.push({ level: 'warn', file: 'Recon_Purchases', msg: m }));
    await wb.writeRows('Recon_Purchases', L.p, withHelpers(pr.rows, L, reviewer.Recon_Purchases), true, L.co);
    await wb.setCells('Recon_Purchases', helperHeaderCells(L));
    await wb.writeRows('Recon_Suppliers', L.s, supplierRows(pr.supRows, mo.tol, L), true, L.co);
    recon = pr.stats;
    // ITC position by head (CGST, SGST, IGST, Cess)
    const H = [0, 1, 2, 3],
      B = (r: any[], i: number) => +r[9 + i] || 0,
      R = (r: any[], i: number) => +r[14 + i] || 0;
    const sum = (f: (r: any[]) => boolean, v: (r: any[], i: number) => number) =>
      H.map(i => r2(pr.rows.filter(f).reduce((a, r) => a + v(r, i), 0)));
    const has2b = (r: any[]) => r[5] !== '' && r[5] !== null && r[22] !== 'N';
    position.available = sum(has2b, R);
    position.books = sum(r => r[4] !== '' && r[4] !== null && !String(r[0]).startsWith('Not compared'), B);
    position.claimable = sum(
      r => String(r[0]).startsWith('Matched') && r[22] !== 'N',
      (r, i) => Math.min(B(r, i), R(r, i)),
    );
    position.booksOnly = sum(r => r[0] === 'In books, not in 2B', B);
    position.twoBOnly = sum(r => r[0] === 'In 2B, not in books', R);
    position.valueDiff = sum(
      r => r[0] === 'Matched - value difference',
      (r, i) => B(r, i) - R(r, i),
    );
    // the Summary amounts are formulas over Recon_Purchases (position[] is the same figure, for the Loader's own display)
    await wb.setCells('Summary', summaryCells(L));
    // month-wise: 2B side by 2B period, books side by invoice date
    const tx = (r: any[], o: number) => [0, 1, 2, 3].reduce((a, i) => a + (+r[o + i] || 0), 0);
    const per = (p: string) => p.replace('/', '');
    const mm = new Map<string, number[]>();
    const bump = (k: string, j: number, v: number) => {
      if (!k) return;
      const a = mm.get(k) ?? [0, 0, 0, 0, 0];
      a[j] += v;
      mm.set(k, a);
    };
    for (const r of pr.rows) {
      const st = String(r[0]);
      if (st.startsWith('Not compared')) continue;
      const p2 = per(String(r[20] ?? ''));
      const dB = String(r[6] ?? ''),
        mB = /^\d{2}-\d{2}-\d{4}$/.test(dB) ? dB.slice(3, 5) + dB.slice(6) : '';
      if (r[5] && r[22] !== 'N') bump(p2, 0, tx(r, 14));
      if (st.startsWith('Matched') && r[22] !== 'N')
        bump(
          p2,
          1,
          [0, 1, 2, 3].reduce((a, i) => a + Math.min(+r[9 + i] || 0, +r[14 + i] || 0), 0),
        );
      if (st === 'In 2B, not in books') bump(p2, 2, tx(r, 14));
      if (r[4]) bump(mB, 3, tx(r, 9));
      if (st === 'In books, not in 2B') bump(mB, 4, tx(r, 9));
    }
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const keys = [...mm.keys()].sort((a, b) => (a.slice(2) + a.slice(0, 2)).localeCompare(b.slice(2) + b.slice(0, 2)));
    if (wb.has('Month_wise')) {
      await wb.writeRows(
        'Month_wise',
        L.m,
        monthRows(keys, k => `${MN[+k.slice(0, 2) - 1]} ${k.slice(2)}`, L),
        true,
        L.co,
      );
      await wb.setCells('Month_wise', { [L.periodHdr]: 'Period (used by the formulas)' });
    }
  }
  const fmtP = (p: string) => `${p.slice(0, 2)}/${p.slice(2)}`;
  const legal = extra.legalName || (baseRd ? String((await baseRd.get('Summary', `C${4 + baseL.sr}`)).v ?? '') : '');
  const S = (n: number) => `C${n + L.sr}`;
  await wb.setCells('Summary', {
    [S(4)]: legal || null,
    [S(5)]: extra.gstin || [...gstins][0] || (baseRd ? String((await baseRd.get('Summary', `C${5 + baseL.sr}`)).v ?? '') : ''),
    [S(6)]: periods.length
      ? periods.length > 3
        ? `${fmtP(periods[0])} to ${fmtP(periods[periods.length - 1])} (${periods.length} months)`
        : periods.map(fmtP).join(', ')
      : '',
    [S(7)]: fy,
    [S(9)]: new Date().toISOString().slice(0, 16).replace('T', ' '),
  });
  await step('Writing the Excel file…', 0.85);
  return { bytes: await wb.save(), warns, recon, periods, position };
}
