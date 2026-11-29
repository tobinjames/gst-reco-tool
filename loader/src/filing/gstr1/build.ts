// GSTR-1 JSON (GSTN format v5.0, request payload of "Save GSTR1 data") from the Sales rows of one return period.
// Sections: b2b (also SEZ and deemed), b2cl, b2cs, exp, cdnr, cdnur, at, txpd, nil, hsn, doc_issue and the amendment
// tables b2ba, b2cla, expa. What is not supported yet is reported as an issue and never silently dropped.
import { Row, TAX_COLS, gstinOk, num, r2 } from '../common';
import { B2CL_LIMIT } from '../config';
import { dmy } from './dates';
import { docIssueJson, documentSeries, SeriesLine } from './docseries';

export const FORMAT_VERSION = 'GSTN GSTR-1 API v5.0 (Feb 2026)';

export interface BuildOptions {
  gstin: string;
  /** return period MMYYYY */
  period: string;
  /** aggregate turnover of the previous FY and of the current year so far, as the portal's offline tool asks for them */
  gt?: number;
  curGt?: number;
}
export interface BuildIssue {
  level: 'block' | 'warn';
  code: string;
  msg: string;
  fix: string;
}
export interface BuildResult {
  json: Record<string, any>;
  issues: BuildIssue[];
  series: SeriesLine[];
  /** Row Ids that went into the JSON */
  included: string[];
}

type Itm = Record<string, number>;
const key = (r: Row) => `${r['Doc Type']}|${r['Party GSTIN'] ?? ''}|${r['Doc No']}|${r['Original Doc No'] ?? ''}`;
const inter = (r: Row) => String(r['Supply Type']) === 'Inter';
const SEC_INV_TYPE: Record<string, string> = { b2b: 'R', sez_wp: 'SEWP', sez_wop: 'SEWOP', deemed: 'DE' };

/** one item of an invoice: the rows of one rate, summed */
function itemOf(rows: Row[], withDet: boolean): Itm | { itm_det: Itm } {
  const sum = (c: string) => r2(rows.reduce((a, r) => a + num(r[c]), 0));
  const rt = num(rows[0]['Rate %']);
  const det: Itm = { rt, txval: sum('Taxable Value') };
  const intra = !inter(rows[0]);
  if (!intra) det.iamt = sum('IGST');
  else (det.camt = sum('CGST')), (det.samt = sum('SGST/UTGST'));
  const cs = sum('Cess');
  if (cs) det.csamt = cs;
  return withDet ? { itm_det: det } : det;
}
/** the items of one document: rows grouped by rate, numbered from 1 */
function itemsOf(rows: Row[], withDet = true) {
  const byRate = new Map<number, Row[]>();
  for (const r of rows) byRate.set(num(r['Rate %']), [...(byRate.get(num(r['Rate %'])) ?? []), r]);
  return [...byRate.keys()]
    .sort((a, b) => a - b)
    .map((rt, i) => {
      const it = itemOf(byRate.get(rt)!, withDet);
      return withDet ? { num: i + 1, ...(it as { itm_det: Itm }) } : (it as Itm);
    });
}
const docValue = (rows: Row[]) => {
  const v = num(rows[0]['Invoice Value']);
  return r2(v || rows.reduce((a, r) => a + num(r['Taxable Value']) + TAX_COLS.reduce((b, c) => b + num(r[c]), 0), 0));
};
const group = (rows: Row[], k: (r: Row) => string) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) m.set(k(r), [...(m.get(k(r)) ?? []), r]);
  return m;
};
const byNo = (a: Row[], b: Row[]) => String(a[0]['Doc No']).localeCompare(String(b[0]['Doc No']), 'en', { numeric: true });

export function buildGstr1(allRows: Row[], o: BuildOptions): BuildResult {
  const issues: BuildIssue[] = [];
  const out: Record<string, any> = { gstin: o.gstin, fp: o.period, gt: o.gt ?? 0, cur_gt: o.curGt ?? 0 };
  const inPeriod = allRows.filter(r => String(r['Return Period']) === o.period);
  const rows = inPeriod.filter(r => r['Status'] !== 'Void');
  const included: string[] = [];
  const use = (rs: Row[]) => rs.forEach(r => included.push(String(r['Row Id'] ?? '')));
  const sec = (...codes: string[]) => rows.filter(r => codes.includes(String(r['Section Code'])));
  const unsupported = (why: string, code: string, rs: Row[]) => {
    if (rs.length)
      issues.push({
        level: 'block',
        code,
        msg: `${rs.length} row(s) ${why} are not supported in this version of the tool and would be left out of the JSON.`,
        fix: 'Enter them directly on the GSTR-1 page of the portal, then remove them from this workbook (void the rows) or move them to another period.',
      });
  };

  // ---- invoices: b2b (+ SEZ, deemed), amended invoices in b2ba
  const inv = (codes: string[]) =>
    group(
      sec(...codes).filter(r => r['Doc Type'] !== 'Advance'),
      key,
    );
  const b2bDocs = [...inv(['b2b', 'sez_wp', 'sez_wop', 'deemed']).values()].sort(byNo);
  const mkB2b = (docs: Row[][], amend: boolean) => {
    const byCtin = group(docs.flat(), r => String(r['Party GSTIN']));
    return [...byCtin.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ctin, rs]) => ({
        ctin,
        inv: [...group(rs, key).values()].sort(byNo).map(d => {
          const r = d[0];
          const base = {
            inum: String(r['Doc No']),
            idt: dmy(r['Doc Date']),
            val: docValue(d),
            pos: String(r['POS']),
            rchrg: String(r['Reverse Charge'] || 'N'),
            inv_typ: SEC_INV_TYPE[String(r['Section Code'])] ?? 'R',
            itms: itemsOf(d),
          };
          return amend ? { oinum: String(r['Original Doc No']), oidt: dmy(r['Original Doc Date']), ...base } : base;
        }),
      }));
  };
  const b2bNew = b2bDocs.filter(d => !d[0]['Original Doc No']),
    b2bAmd = b2bDocs.filter(d => d[0]['Original Doc No']);
  if (b2bNew.length) out.b2b = mkB2b(b2bNew, false);
  if (b2bAmd.length) out.b2ba = mkB2b(b2bAmd, true);
  use(b2bDocs.flat());

  // ---- b2cl
  const clDocs = [...inv(['b2cl']).values()].sort(byNo);
  const mkCl = (docs: Row[][], amend: boolean) =>
    [...group(docs.flat(), r => String(r['POS'])).entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([pos, rs]) => ({
        pos,
        inv: [...group(rs, key).values()].sort(byNo).map(d => {
          const r = d[0];
          const base = { inum: String(r['Doc No']), idt: dmy(r['Doc Date']), val: docValue(d), itms: itemsOf(d) };
          return amend ? { oinum: String(r['Original Doc No']), oidt: dmy(r['Original Doc Date']), ...base } : base;
        }),
      }));
  if (clDocs.filter(d => !d[0]['Original Doc No']).length)
    out.b2cl = mkCl(
      clDocs.filter(d => !d[0]['Original Doc No']),
      false,
    );
  if (clDocs.filter(d => d[0]['Original Doc No']).length)
    out.b2cla = mkCl(
      clDocs.filter(d => d[0]['Original Doc No']),
      true,
    );
  use(clDocs.flat());

  // ---- exports
  const expDocs = [...inv(['exp_wp', 'exp_wop']).values()].sort(byNo);
  const mkExp = (docs: Row[][], amend: boolean) =>
    ['exp_wp', 'exp_wop'].flatMap(code => {
      const ds = docs.filter(d => d[0]['Section Code'] === code);
      if (!ds.length) return [];
      return [
        {
          exp_typ: code === 'exp_wp' ? 'WPAY' : 'WOPAY',
          inv: ds.map(d => {
            const r = d[0];
            const base: Record<string, any> = {
              inum: String(r['Doc No']),
              idt: dmy(r['Doc Date']),
              val: docValue(d),
              ...(r['Port Code'] ? { sbpcode: String(r['Port Code']) } : {}),
              ...(r['Shipping Bill No'] ? { sbnum: String(r['Shipping Bill No']) } : {}),
              ...(r['Shipping Bill Date'] ? { sbdt: dmy(r['Shipping Bill Date']) } : {}),
              itms: itemsOf(d, false),
            };
            return amend ? { oinum: String(r['Original Doc No']), oidt: dmy(r['Original Doc Date']), ...base } : base;
          }),
        },
      ];
    });
  const expNew = expDocs.filter(d => !d[0]['Original Doc No']),
    expAmd = expDocs.filter(d => d[0]['Original Doc No']);
  if (expNew.length) out.exp = mkExp(expNew, false);
  if (expAmd.length) out.expa = mkExp(expAmd, true);
  use(expDocs.flat());

  // ---- credit and debit notes: registered (cdnr), unregistered (cdnur) or netted into b2cs
  const notes = sec('cdnr', 'cdnur');
  const cdnrDocs = [
    ...group(
      notes.filter(r => r['Section Code'] === 'cdnr'),
      key,
    ).values(),
  ].sort(byNo);
  if (cdnrDocs.length)
    out.cdnr = [...group(cdnrDocs.flat(), r => String(r['Party GSTIN'])).entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ctin, rs]) => ({
        ctin,
        nt: [...group(rs, key).values()].sort(byNo).map(d => ({
          ntty: d[0]['Doc Type'] === 'Debit note' ? 'D' : 'C',
          nt_num: String(d[0]['Doc No']),
          nt_dt: dmy(d[0]['Doc Date']),
          pos: String(d[0]['POS']),
          rchrg: String(d[0]['Reverse Charge'] || 'N'),
          inv_typ: 'R',
          val: docValue(d),
          itms: itemsOf(d),
        })),
      }));
  use(cdnrDocs.flat());
  const urDocs = [
    ...group(
      notes.filter(r => r['Section Code'] === 'cdnur'),
      key,
    ).values(),
  ].sort(byNo);
  const urNet: Row[] = []; // notes that are netted into b2cs
  const cdnur: any[] = [];
  for (const d of urDocs) {
    const r = d[0];
    const exportNote = String(r['Export Type'] ?? '');
    const typ = exportNote ? (exportNote === 'WOPAY' ? 'EXPWOP' : 'EXPWP') : inter(r) && docValue(d) > B2CL_LIMIT ? 'B2CL' : '';
    if (!typ) urNet.push(...d);
    else
      cdnur.push({
        typ,
        ntty: r['Doc Type'] === 'Debit note' ? 'D' : 'C',
        nt_num: String(r['Doc No']),
        nt_dt: dmy(r['Doc Date']),
        ...(typ === 'B2CL' ? { pos: String(r['POS']) } : {}),
        val: docValue(d),
        itms: itemsOf(d),
      });
  }
  if (cdnur.length) out.cdnur = cdnur;
  use(urDocs.flat());

  // ---- b2cs: unregistered small supplies, summed by place of supply and rate; notes to unregistered persons net off
  const cs = sec('b2cs');
  const csAgg = new Map<
    string,
    { sply_ty: string; pos: string; rt: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }
  >();
  const addCs = (r: Row, sign: 1 | -1) => {
    const k = `${r['POS']}|${num(r['Rate %'])}|${inter(r)}`;
    const a = csAgg.get(k) ?? {
      sply_ty: inter(r) ? 'INTER' : 'INTRA',
      pos: String(r['POS']),
      rt: num(r['Rate %']),
      txval: 0,
      iamt: 0,
      camt: 0,
      samt: 0,
      csamt: 0,
    };
    a.txval = r2(a.txval + sign * num(r['Taxable Value']));
    a.iamt = r2(a.iamt + sign * num(r['IGST']));
    a.camt = r2(a.camt + sign * num(r['CGST']));
    a.samt = r2(a.samt + sign * num(r['SGST/UTGST']));
    a.csamt = r2(a.csamt + sign * num(r['Cess']));
    csAgg.set(k, a);
  };
  cs.forEach(r => addCs(r, 1));
  urNet.forEach(r => addCs(r, r['Doc Type'] === 'Credit note' ? -1 : 1));
  if (csAgg.size)
    out.b2cs = [...csAgg.values()]
      .sort((a, b) => a.pos.localeCompare(b.pos) || a.rt - b.rt)
      .map(a => {
        const o2: Record<string, any> = { sply_ty: a.sply_ty, rt: a.rt, typ: 'OE', pos: a.pos, txval: a.txval };
        if (a.sply_ty === 'INTER') o2.iamt = a.iamt;
        else (o2.camt = a.camt), (o2.samt = a.samt);
        if (a.csamt) o2.csamt = a.csamt;
        return o2;
      });
  use(cs);

  // ---- advances received (at) and adjusted (txpd), v5.0 layout: split by recipient type
  for (const [code, name, type] of [
    ['at', 'at', 'Advance'],
    ['txpd', 'txpd', 'Advance adjustment'],
  ] as const) {
    const rs = sec(code).filter(r => r['Doc Type'] === type || r['Doc Type'] === 'Invoice');
    if (!rs.length) continue;
    const mk = (list: Row[], reg: boolean) =>
      [...group(list, r => `${reg ? r['Party GSTIN'] : ''}|${r['POS']}|${inter(r)}`).values()].map(g => {
        const r = g[0];
        const byRate = group(g, x => String(num(x['Rate %'])));
        const itms = [...byRate.values()].map(x => {
          const it: Itm = { rt: num(x[0]['Rate %']), ad_amt: r2(x.reduce((a, y) => a + num(y['Taxable Value']), 0)) };
          if (inter(r)) it.iamt = r2(x.reduce((a, y) => a + num(y['IGST']), 0));
          else
            (it.camt = r2(x.reduce((a, y) => a + num(y['CGST']), 0))),
              (it.samt = r2(x.reduce((a, y) => a + num(y['SGST/UTGST']), 0)));
          const c = r2(x.reduce((a, y) => a + num(y['Cess']), 0));
          if (c) it.csamt = c;
          return it;
        });
        return {
          sply_ty: inter(r) ? 'INTER' : 'INTRA',
          pos: String(r['POS']),
          ...(reg ? { rtin: String(r['Party GSTIN']), inv_typ: 'R', rchrg: 'N' } : {}),
          itms,
        };
      });
    const reg = rs.filter(r => gstinOk(String(r['Party GSTIN'] ?? '')));
    const unreg = rs.filter(r => !gstinOk(String(r['Party GSTIN'] ?? '')));
    const sect: Record<string, any> = {};
    if (reg.length) sect[`${name}_b2b`] = mk(reg, true);
    if (unreg.length) sect[`${name}_b2c`] = mk(unreg, false);
    out[name] = sect;
    use(rs);
  }

  // ---- nil rated, exempt, non-GST (Table 8): summed by the four supply kinds
  const nilRows = sec('nil', 'exempt', 'nongst');
  if (nilRows.length) {
    const kinds = new Map<string, { sply_ty: string; nil_amt: number; expt_amt: number; ngsup_amt: number }>();
    for (const r of nilRows) {
      const reg = gstinOk(String(r['Party GSTIN'] ?? ''));
      const ty = `${inter(r) ? 'INTR' : 'INTRA'}${reg ? 'B2B' : 'B2C'}`;
      const a = kinds.get(ty) ?? { sply_ty: ty, nil_amt: 0, expt_amt: 0, ngsup_amt: 0 };
      const col = r['Section Code'] === 'nil' ? 'nil_amt' : r['Section Code'] === 'exempt' ? 'expt_amt' : 'ngsup_amt';
      a[col] = r2(a[col] + num(r['Taxable Value']));
      kinds.set(ty, a);
    }
    out.nil = { inv: [...kinds.values()] };
    use(nilRows);
  }

  // ---- HSN summary (Table 12), split B2B / B2C; credit notes subtract
  const hsnRows = rows.filter(
    r => !['at', 'txpd', 'nongst'].includes(String(r['Section Code'])) && String(r['HSN/SAC'] ?? '') !== '',
  );
  if (hsnRows.length) {
    const agg = (list: Row[]) => {
      const m = new Map<string, Record<string, any>>();
      for (const r of list) {
        const sign = r['Doc Type'] === 'Credit note' ? -1 : 1;
        const hsn = String(r['HSN/SAC']);
        const uqc = String(r['UQC'] || (hsn.startsWith('99') ? 'NA' : 'OTH')).toUpperCase();
        const k = `${hsn}|${uqc}|${num(r['Rate %'])}`;
        const a = m.get(k) ?? { hsn_sc: hsn, uqc, qty: 0, rt: num(r['Rate %']), txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        a.qty = r2(a.qty + sign * num(r['Qty']));
        a.txval = r2(a.txval + sign * num(r['Taxable Value']));
        a.iamt = r2(a.iamt + sign * num(r['IGST']));
        a.camt = r2(a.camt + sign * num(r['CGST']));
        a.samt = r2(a.samt + sign * num(r['SGST/UTGST']));
        a.csamt = r2(a.csamt + sign * num(r['Cess']));
        m.set(k, a);
      }
      return [...m.values()]
        .sort((a, b) => a.hsn_sc.localeCompare(b.hsn_sc) || a.rt - b.rt)
        .map((a, i) => ({ num: i + 1, ...a }));
    };
    const regRows = hsnRows.filter(r => gstinOk(String(r['Party GSTIN'] ?? '')));
    const b2cRows = hsnRows.filter(r => !gstinOk(String(r['Party GSTIN'] ?? '')));
    out.hsn = { ...(regRows.length ? { hsn_b2b: agg(regRows) } : {}), ...(b2cRows.length ? { hsn_b2c: agg(b2cRows) } : {}) };
  }

  // ---- document series (Table 13): counts voided rows as cancelled
  const series = documentSeries(inPeriod);
  if (series.length) out.doc_issue = docIssueJson(series);
  for (const s of series)
    if (s.gaps.length)
      issues.push({
        level: 'warn',
        code: 'series-gap',
        msg: `${s.from} to ${s.to}: ${s.gaps.length} number(s) missing (${s.gaps.slice(0, 5).join(', ')}${s.gaps.length > 5 ? ', ...' : ''}).`,
        fix: 'Reported as cancelled in Table 13. If they were real invoices, add them; if they were cancelled or unused, nothing to do.',
      });

  unsupported('for supplies through e-commerce operators (section 9(5))', 'ecom-unsupported', sec('ecom_9_5'));
  unsupported('for amendments of notes or of advances', 'amend-unsupported', [
    ...sec('at', 'txpd').filter(r => r['Original Doc No']),
  ]);
  return { json: out, issues, series, included };
}

/** file name the portal's offline tool users expect */
export const fileName = (gstin: string, period: string, part?: number) =>
  `GSTR1_${gstin}_${period}${part ? `_part${part}` : ''}.json`;
