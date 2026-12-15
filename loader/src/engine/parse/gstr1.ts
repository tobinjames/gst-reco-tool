// GSTR-1 / IFF / GSTR-1A JSON (portal "download JSON" of filed return) → RAW_GSTR1 rows
import { Amt, RawRow, Warn, add, amtOf, fyOfDate, fyOfPeriod, isZero, n, neg, pushAll, r2, zero } from '../../lib/util';
import { SPEC_BY_ID, checkSummary, type OneASummary } from './gstr1a';
import type { G1Advance, G1HsnLine, G1Item, Gstr1Json } from '../../types/gstn1';

export interface G1File {
  name: string;
  json: Gstr1Json;
  /** the file is a GSTR-1A (same JSON layout as GSTR-1; nothing inside the file says which it is). Left out: decided by the file name */
  is1A?: boolean;
}

/** GSTR-1A is the optional amendment return of the same period (filed after GSTR-1, before GSTR-3B). Its JSON has the same
 * keys as GSTR-1 (gstin, fp, b2b, b2ba, ...), so the only sign is the file name: "GSTR1A", "GSTR-1A", "R1A" */
export const is1AName = (name: string | undefined) => /(^|[^a-z0-9])(gstr|r)[\s_.-]*1[\s_.-]*a(?![a-z0-9])/i.test(name ?? '');
const is1A = (f: G1File) => f.is1A ?? (!!f.json.gstr1a_summary || is1AName(f.name));
/** a file the tool holds as a GSTR-1A: by its content (a summary read from the PDF / typed) or, for JSON, by its name */
export const is1AFile = (f: { name: string; json?: Gstr1Json | null }) => !!f.json?.gstr1a_summary || is1AName(f.name);

/** an HSN line as read from the return, with where it came from */
export interface G1Hsn extends G1HsnLine {
  period: string;
  tag: string;
  file: string;
}

interface Doc {
  file: string;
  rfy: string;
  period: string;
  section: string;
  dtype: string;
  num: string;
  date: string;
  dfy: string;
  party: string;
  pos: string;
  rate: number | string;
  rcm: string;
  amt: Amt;
  family: string; // B2B / B2CL / EXP / CDN / CDNUR / B2CS / AT / TXP / NIL / ECO
  invTyp?: string; // R, SEWP, SEWOP, DE ; exp WPAY/WOPAY ; cdnur B2CL/EXPWP/EXPWOP
  ntty?: string; // C / D
  amended?: boolean;
  orig?: string;
  omon?: string;
  r1a?: boolean; // read from a GSTR-1A file
  diff?: boolean; // amendment already given as a net differential (GSTR-1A table summary): not compared with an original
  count?: number; // records the portal counts for a summary line
}

const sumItms = (itms: G1Item[] | undefined, nested = true): Amt =>
  (itms || []).reduce((a: Amt, it: G1Item) => add(a, amtOf(nested ? (it.itm_det ?? it) : it)), zero());
const rateOf = (itms: G1Item[] | undefined) => {
  const rs = Array.from(new Set((itms || []).map((it: G1Item) => n((it.itm_det ?? it).rt))));
  return rs.length === 1 ? rs[0] : rs.join('/');
};

export function isGstr1(j: Gstr1Json | null | undefined) {
  return (
    j &&
    typeof j === 'object' &&
    j.fp &&
    j.gstin &&
    [
      'b2b',
      'b2cl',
      'b2cs',
      'exp',
      'cdnr',
      'cdnur',
      'hsn',
      'nil',
      'at',
      'txpd',
      'doc_issue',
      'b2ba',
      'cdnra',
      'supeco',
      'gstr1a_summary',
    ].some(k => k in j)
  );
}

/** a section as a list: GSTN format v5.0 (2026) splits AT / ATA / TXPD / TXPDA by recipient type,
 * e.g. { at_b2b: [...], at_b2c: [...], at_exp: [...], at_ecom: { at_ecomurp2b: [...], ... } } */
const listOf = (v: unknown): G1Advance[] =>
  Array.isArray(v) ? (v as G1Advance[]) : v && typeof v === 'object' ? Object.values(v).flatMap(listOf) : [];

function extract(f: G1File): { docs: Doc[]; hsn: G1Hsn[] } {
  const j = f.json,
    period = String(j.fp),
    rfy = fyOfPeriod(period),
    docs: Doc[] = [];
  const base = { file: f.name, rfy, period, r1a: is1A(f) };
  const push = (d: Partial<Doc>) =>
    docs.push({
      ...base,
      section: '',
      dtype: 'INV',
      num: '',
      date: '',
      dfy: '',
      party: '',
      pos: '',
      rate: '',
      rcm: 'N',
      amt: zero(),
      family: '',
      ...d,
    } as Doc);

  if (j.gstr1a_summary) docs.push(...summaryDocs(j.gstr1a_summary, base));
  for (const [sec, amended] of [
    ['b2b', false],
    ['b2ba', true],
  ] as const)
    for (const p of j[sec] || [])
      for (const inv of p.inv || [])
        push({
          section: sec.toUpperCase(),
          family: 'B2B',
          num: inv.inum,
          date: inv.idt,
          dfy: fyOfDate(inv.idt),
          party: p.ctin,
          pos: inv.pos,
          rcm: inv.rchrg || 'N',
          invTyp: inv.inv_typ || 'R',
          rate: rateOf(inv.itms),
          amt: sumItms(inv.itms),
          amended,
          orig: inv.oinum,
        });
  for (const [sec, amended] of [
    ['b2cl', false],
    ['b2cla', true],
  ] as const)
    for (const p of j[sec] || [])
      for (const inv of p.inv || [])
        push({
          section: sec.toUpperCase(),
          family: 'B2CL',
          num: inv.inum,
          date: inv.idt,
          dfy: fyOfDate(inv.idt),
          pos: p.pos,
          rate: rateOf(inv.itms),
          amt: sumItms(inv.itms),
          amended,
          orig: inv.oinum,
        });
  for (const r of j.b2cs || [])
    push({
      section: 'B2CS',
      family: 'B2CS',
      dtype: 'SUM',
      dfy: rfy,
      pos: r.pos,
      rate: n(r.rt),
      invTyp: r.typ,
      amt: amtOf(r),
      num: `${r.pos}/${r.rt}/${r.typ}`,
    });
  for (const r of j.b2csa || [])
    for (const it of r.itms || [])
      push({
        section: 'B2CSA',
        family: 'B2CS',
        dtype: 'SUM',
        dfy: fyOfPeriod(r.omon),
        pos: r.pos,
        rate: n(it.rt),
        invTyp: r.typ,
        amt: amtOf(it),
        num: `${r.pos}/${it.rt}/${r.typ}`,
        amended: true,
        omon: r.omon,
      });
  for (const [sec, amended] of [
    ['exp', false],
    ['expa', true],
  ] as const)
    for (const p of j[sec] || [])
      for (const inv of p.inv || []) {
        const amt = sumItms(inv.itms, false);
        push({
          section: sec.toUpperCase(),
          family: 'EXP',
          num: inv.inum,
          date: inv.idt,
          dfy: fyOfDate(inv.idt),
          // the offline tool's JSON can leave exp_typ out: then tax charged means WPAY, none means WOPAY
          invTyp: p.exp_typ ?? (amt[1] + amt[2] + amt[3] + amt[4] > 0 ? 'WPAY' : 'WOPAY'),
          rate: rateOf(inv.itms),
          amt,
          amended,
          orig: inv.oinum,
        });
      }
  for (const [sec, amended] of [
    ['cdnr', false],
    ['cdnra', true],
  ] as const)
    for (const p of j[sec] || [])
      for (const nt of p.nt || [])
        push({
          section: sec.toUpperCase(),
          family: 'CDN',
          dtype: nt.ntty === 'D' ? 'DN' : 'CN',
          ntty: nt.ntty,
          num: nt.nt_num,
          date: nt.nt_dt,
          dfy: fyOfDate(nt.nt_dt),
          party: p.ctin,
          pos: nt.pos,
          rcm: nt.rchrg || 'N',
          invTyp: nt.inv_typ || 'R',
          rate: rateOf(nt.itms),
          amt: sumItms(nt.itms),
          amended,
          orig: nt.ont_num,
        });
  for (const [sec, amended] of [
    ['cdnur', false],
    ['cdnura', true],
  ] as const)
    for (const nt of j[sec] || [])
      push({
        section: sec.toUpperCase(),
        family: 'CDNUR',
        dtype: nt.ntty === 'D' ? 'DN' : 'CN',
        ntty: nt.ntty,
        num: nt.nt_num,
        date: nt.nt_dt,
        dfy: fyOfDate(nt.nt_dt),
        pos: nt.pos,
        invTyp: nt.typ,
        rate: rateOf(nt.itms),
        amt: sumItms(nt.itms),
        amended,
        orig: nt.ont_num,
      });
  for (const [sec, fam, amended] of [
    ['at', 'AT', false],
    ['ata', 'AT', true],
    ['txpd', 'TXP', false],
    ['txpda', 'TXP', true],
  ] as const)
    for (const p of listOf(j[sec]))
      for (const it of p.itms || [])
        push({
          section: sec.toUpperCase(),
          family: fam,
          dtype: fam === 'AT' ? 'ADV' : 'ADJ',
          dfy: amended ? fyOfPeriod(p.omon) : rfy,
          pos: p.pos,
          rate: n(it.rt),
          amt: amtOf(it, 'ad_amt'),
          num: `${p.pos}/${it.rt}`,
          amended,
          omon: p.omon,
        });
  const r1a = is1A(f);
  for (const it of r1a ? [] : j.nil?.inv || []) {
    for (const [k, lab] of [
      ['nil_amt', 'NIL'],
      ['expt_amt', 'EXEMPT'],
      ['ngsup_amt', 'NONGST'],
    ] as const)
      if (n(it[k]))
        push({ section: 'NIL', family: 'NIL', dtype: lab, num: it.sply_ty, dfy: rfy, amt: [r2(n(it[k])), 0, 0, 0, 0] });
  }
  for (const r of r1a ? [] : j.supeco?.paytx || [])
    push({
      section: 'SUPECO-PAYTX',
      family: 'ECO',
      dtype: 'SUM',
      party: r.etin,
      dfy: rfy,
      amt: [r2(n(r.suppval)), r2(n(r.cgst)), r2(n(r.sgst)), r2(n(r.igst)), r2(n(r.cess))],
    });
  for (const r of r1a ? [] : j.supeco?.clttx || [])
    push({
      section: 'SUPECO-CLTTX',
      family: 'ECO-TCS',
      dtype: 'SUM',
      party: r.etin,
      dfy: rfy,
      amt: [r2(n(r.suppval)), 0, 0, 0, 0],
    });

  const hsn: G1Hsn[] = [];
  const h = j.hsn || {};
  for (const [arr, tag] of [
    [h.data, ''],
    [h.hsn_b2b, 'B2B'],
    [h.hsn_b2c, 'B2C'],
  ] as const)
    if (!r1a) for (const r of arr || []) hsn.push({ ...r, period, tag, file: f.name });
  return { docs, hsn };
}

/** GSTR-9 key for an (un-amended view of a) document, for the selected FY */
function keyFor(d: Doc, cy: string, ny: string): string {
  const credit = d.dtype === 'CN';
  if (d.rfy === cy) {
    switch (d.family) {
      case 'B2B':
        if (d.rcm === 'Y') return '5C';
        return ({ R: '4B', SEWP: '4D', SEWOP: '5B', DE: '4E', CBW: '4B' } as Record<string, string>)[d.invTyp || 'R'] || '4B';
      case 'B2CL':
      case 'B2CS':
        return '4A';
      case 'EXP':
        return d.invTyp === 'WOPAY' ? '5A' : '4C';
      case 'CDN':
        if (d.rcm === 'Y' || d.invTyp === 'SEWOP') return credit ? '5H' : '5I';
        return credit ? '4I' : '4J';
      case 'CDNUR':
        if (d.invTyp === 'EXPWOP') return credit ? '5H' : '5I';
        if (d.invTyp === 'B2CL') return '4A'; // netted into 4A (sign handled by caller)
        return credit ? '4I' : '4J';
      case 'AT':
      case 'TXP':
        return '4F';
      case 'NIL':
        return d.dtype === 'NIL' ? '5E' : d.dtype === 'EXEMPT' ? '5D' : '5F';
      case 'ECO':
        return '5C1';
      default:
        return '';
    }
  }
  // Next-FY returns count only for April to October (filed up to 30 November): ICAI TG on GSTR-9, Dec 2025, FAQ 3 and Tables 10/11
  const pm = +String(d.period ?? '').slice(0, 2);
  const nyWindow = pm >= 4 && pm <= 10;
  // Credit notes in those returns may relate to this FY's supplies (Table 11) - cannot be
  // tied to an invoice automatically, so they are tagged for review and not counted
  if (d.rfy === ny && nyWindow && d.dfy === ny && credit && (d.family === 'CDN' || d.family === 'CDNUR') && !d.amended)
    return '11-REVIEW';
  if (d.rfy === ny && d.dfy === cy && d.dfy) {
    if (!nyWindow) return '';
    if (['B2CS', 'AT', 'TXP', 'NIL', 'ECO', 'ECO-TCS'].includes(d.family)) return '';
    return credit ? '11' : '10';
  }
  return '';
}

export function processGstr1(files: G1File[], cy: string, ny: string, warns: Warn[]) {
  const all: Doc[] = [];
  const hsnRows: G1Hsn[] = [];
  /** documents already read per GSTIN + period: large returns come in several files with different documents, but a
   * file whose documents were already read (the same return downloaded twice) would double the turnover */
  const seen = new Map<string, Set<string>>();
  const sigOf = (d: Doc) => `${d.section}|${d.party}|${d.num}|${d.pos}|${d.rate}|${d.dtype}|${d.amt.join(',')}`;
  for (const f of files) {
    const fp = `${f.json.gstin}|${f.json.fp}|${is1A(f) ? '1A' : '1'}`;
    const { docs, hsn } = extract(f);
    const sig = new Set(docs.map(sigOf));
    const prev = seen.get(fp);
    if (prev) {
      const same = [...sig].filter(k => prev.has(k)).length;
      if (sig.size && same / sig.size >= 0.5) {
        warns.push({
          level: 'error',
          file: f.name,
          msg: `GSTR-1 for ${String(f.json.fp).slice(0, 2)}/${String(f.json.fp).slice(2)} is already loaded (${same} of ${sig.size} entries are the same): this file is left out`,
        });
        continue;
      }
      sig.forEach(k => prev.add(k));
    } else seen.set(fp, sig);
    pushAll(all, docs);
    if (f.json.gstr1a_summary)
      for (const c of checkSummary(f.json.gstr1a_summary))
        if (c.level !== 'info') warns.push({ level: 'warn', file: f.name, msg: `GSTR-1A: ${c.msg}` });
    if (is1A(f)) {
      const j = f.json,
        left = [
          j.nil?.inv?.length ? 'nil-rated / exempt (Table 8)' : '',
          j.supeco && Object.values(j.supeco).some((v: unknown) => Array.isArray(v) && v.length)
            ? 'e-commerce supplies (Table 14)'
            : '',
          j.hsn && Object.values(j.hsn).some((v: unknown) => Array.isArray(v) && v.length) ? 'HSN summary (Table 12)' : '',
        ].filter(Boolean);
      if (left.length)
        warns.push({
          level: 'warn',
          file: f.name,
          msg: `GSTR-1A: ${left.join(', ')} not read. These are totals for the whole period and the portal does not say whether the GSTR-1A ones add to or replace the GSTR-1 ones: check them by hand`,
        });
    }
    if (Object.values(f.json.supecoa ?? {}).some((v: unknown) => Array.isArray(v) && v.length))
      warns.push({
        level: 'warn',
        file: f.name,
        msg: 'GSTR-1 Table 14A (amendments of supplies through e-commerce operators) is not read yet; check it by hand',
      });
    for (const sec of ['ecom', 'ecoma'] as const)
      if (f.json[sec] && Object.values(f.json[sec]).some((v: unknown) => Array.isArray(v) && v.length))
        warns.push({
          level: 'warn',
          file: f.name,
          msg: `GSTR-1 section "${sec}" (Table 15: supplies on which an e-commerce operator pays tax u/s 9(5)) is not read yet; check Tables 4 / 5 by hand`,
        });
    if (fyOfPeriod(String(f.json.fp)) === cy) pushAll(hsnRows, hsn);
  }
  // index originals for amendment differentials
  const orig = new Map<string, Doc>();
  for (const d of all)
    if (!d.amended) {
      if (d.family === 'B2CS') orig.set(`B2CS|${d.period}|${d.num}`, d);
      else if (d.family === 'AT' || d.family === 'TXP') orig.set(`${d.family}|${d.period}|${d.num}`, d);
      else if (d.num) orig.set(`${d.family}|${d.party}|${d.num}`, d);
    }
  // later amendments supersede earlier ones of the same doc: process in period order and keep the latest value as "original"
  const byPeriod = (a: Doc, b: Doc) =>
    (a.period.slice(2) + a.period.slice(0, 2)).localeCompare(b.period.slice(2) + b.period.slice(0, 2));
  all.sort(byPeriod);

  const rows: RawRow[] = [];
  for (const d of all) {
    let key = keyFor(d, cy, ny);
    let amt = d.amt;
    let note = '';
    if (d.amended) {
      const ok =
        d.family === 'B2CS'
          ? `B2CS|${d.omon}|${d.num}`
          : d.family === 'AT' || d.family === 'TXP'
            ? `${d.family}|${d.omon}|${d.num}`
            : `${d.family}|${d.party}|${d.orig}`;
      const o = d.diff ? undefined : orig.get(ok);
      if (d.diff) {
        note = 'net differential of the amended table (GSTR-1A summary)';
      } else if (o) {
        amt = add(d.amt, o.amt, -1);
        note = `diff vs original in ${o.period}`;
      } else {
        note = 'ORIGINAL NOT LOADED - full amended value shown, not counted';
        key = '';
        warns.push({
          level: 'warn',
          file: d.file,
          msg: d.r1a
            ? `${d.section} ${d.orig || d.num} (GSTR-1A): the original is not in the loaded GSTR-1 files (load the GSTR-1 of ${d.period.slice(0, 2)}/${d.period.slice(2)}, which this GSTR-1A amends); the amendment is not counted`
            : `${d.section} ${d.orig || d.num}: original document not found in loaded GSTR-1 files; excluded from 4K/4L`,
        });
      }
      if (!d.diff) orig.set(ok, { ...d, amt: d.amt }); // chain further amendments
      // a later amendment names the document by its new number when the amendment changed it
      if (
        !d.diff &&
        d.num &&
        d.num !== d.orig &&
        !['B2CS', 'AT', 'TXP'].includes(d.family) &&
        !orig.has(`${d.family}|${d.party}|${d.num}`)
      )
        orig.set(`${d.family}|${d.party}|${d.num}`, { ...d, amt: d.amt });
      if (key && isZero(amt)) key = '';
      if (key && d.rfy === cy) {
        // amendment differentials go to 4K / 4L (taxable) or 5J / 5K (non-taxable); B2CS/AT stay netted in their own rows
        if (!['B2CS', 'AT', 'TXP', 'B2CL'].includes(d.family) && !(d.family === 'CDNUR' && d.invTyp === 'B2CL')) {
          const nonTax = key.startsWith('5');
          const credit = d.dtype === 'CN';
          const effect = credit ? -1 : 1; // a CN increase reduces supplies
          const total = amt.reduce((a, b) => a + b, 0) * effect;
          if (credit) amt = neg(amt);
          if (total >= 0) key = nonTax ? '5J' : '4K';
          else {
            key = nonTax ? '5K' : '4L';
            amt = neg(amt);
          }
        } else if (d.family === 'TXP') amt = neg(amt);
      } else if (key && d.rfy === ny) {
        const credit = d.dtype === 'CN';
        const total = amt.reduce((a, b) => a + b, 0) * (credit ? -1 : 1);
        if (credit) amt = neg(amt);
        if (total >= 0) key = '10';
        else {
          key = '11';
          amt = neg(amt);
        }
      }
    } else {
      // sign conventions: 4A nets CDNUR(B2CL) notes; 4F nets advance adjustments
      if (key === '4A' && d.family === 'CDNUR') amt = d.dtype === 'CN' ? neg(amt) : amt;
      if (key === '4F' && d.family === 'TXP') amt = neg(amt);
    }
    if (d.r1a)
      note = (note ? note + ' | ' : '') + (d.amended ? 'GSTR-1A amendment of this period' : 'GSTR-1A: added to this period');
    if (key === '11-REVIEW') note = 'next-FY credit note - include in Table 11 only if it relates to this FY supplies';
    rows.push({
      key,
      amt,
      info: [
        d.rfy,
        d.period,
        d.section,
        d.dtype,
        d.num,
        d.date,
        d.dfy,
        d.party,
        d.pos,
        d.rate,
        d.rcm,
        d.file + (note ? ' | ' + note : ''),
      ],
    });
  }
  const rev = rows.filter(r => r.key === '11-REVIEW');
  if (rev.length)
    warns.push({
      level: 'warn',
      file: '',
      msg: `${rev.length} credit note(s) in next-FY GSTR-1 (Apr–Oct) totalling taxable ${r2(rev.reduce((a, r) => a + r.amt[0], 0)).toLocaleString('en-IN')} are tagged 11-REVIEW in RAW_GSTR1. If they relate to this FY's supplies, add them to Table 11 (adjustment column).`,
    });
  return { rows, hsn: hsnRows, docs: all };
}

/** the lines of a GSTR-1A read as table totals, as documents: new-record lines add; amendment lines are net differentials */
function summaryDocs(sm: OneASummary, base: { file: string; rfy: string; period: string }): Doc[] {
  const out: Doc[] = [];
  for (const l of sm.lines) {
    const sp = SPEC_BY_ID.get(l.id);
    if (!sp) continue;
    let amt: Amt = [l.v, l.i, l.c, l.s, l.cs];
    let dtype = 'SUM';
    if (sp.fam === 'CDN' || sp.fam === 'CDNUR') {
      // net of debit notes minus credit notes: a net credit is a credit note of the same size
      const net = amt.reduce((a, b) => a + b, 0);
      dtype = net < 0 ? 'CN' : 'DN';
      if (net < 0) amt = neg(amt);
    }
    out.push({
      ...base,
      section: `1A-${sp.table}`,
      dtype,
      num: `GSTR-1A table ${l.id}`,
      date: '',
      dfy: base.rfy,
      party: '',
      pos: '',
      rate: '',
      rcm: sp.rcm ?? 'N',
      amt,
      family: sp.fam,
      invTyp: sp.invTyp,
      ntty: dtype === 'CN' ? 'C' : dtype === 'DN' ? 'D' : undefined,
      amended: sp.group === 'diff',
      diff: sp.group === 'diff',
      count: l.n,
      r1a: true,
    });
  }
  return out;
}
