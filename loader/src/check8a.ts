// Portal GSTR-9 Table 8A download (API "Get 8A Details", v4.0 from Jul 2026 carries itcDtls = the ITC the portal counts per
// document) compared document by document with what this tool counts in 8A (RAW_2B rows keyed 8A / 8A+8C).
import { n, r2 } from './util';

export const CHECK_8A = 'Check_8A';
const SECTIONS = ['b2b', 'b2ba', 'cdn', 'cdna', 'ecom', 'ecoma'] as const;
const docNo = (s: any) =>
  String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

export function isPortal8A(j: any) {
  const d = j?.data ?? j;
  return !!(
    d &&
    d.gstin &&
    !d.table4 &&
    SECTIONS.some(s => Array.isArray(d[s]) && d[s].some((x: any) => Array.isArray(x?.documents)))
  );
}

export interface Doc8A {
  id: string;
  section: string;
  ctin: string;
  name: string;
  type: string;
  no: string;
  date: string;
  /** IGST, CGST, SGST, Cess (absolute values) */
  itc: number[];
  /** the portal gave no itcDtls (older format): the document's tax was used when iseligible is Y */
  noDetails?: boolean;
}

export function processPortal8A(j: any): { docs: Doc8A[]; gstin: string; fy: string } {
  const d = j?.data ?? j;
  const docs: Doc8A[] = [];
  for (const sec of SECTIONS)
    for (const s of d[sec] || [])
      for (const x of s.documents || []) {
        const isNote = sec.startsWith('cdn') || !!(x.nt_num && x.ntty);
        const no = isNote ? x.nt_num : x.inum;
        const dt = isNote ? x.nt_dt : x.idt;
        const abs = (v: any) => r2(Math.abs(n(v)));
        const it = x.itcDtls;
        const itc = it
          ? [abs(it.igst), abs(it.cgst), abs(it.sgst), abs(it.cess)]
          : String(x.iseligible).toUpperCase() === 'Y'
            ? [abs(x.iamt), abs(x.camt), abs(x.samt), abs(x.csamt)]
            : [0, 0, 0, 0];
        docs.push({
          id: `${isNote ? 'N' : 'I'}|${s.stin}|${docNo(no)}`,
          section: sec.toUpperCase(),
          ctin: String(s.stin ?? ''),
          name: '',
          type: isNote ? (x.ntty === 'C' ? 'CN' : 'DN') : 'INV',
          no: String(no ?? ''),
          date: String(dt ?? ''),
          itc,
          noDetails: !it,
        });
      }
  const fy = String(d.fy ?? '');
  return { docs, gstin: String(d.gstin ?? ''), fy };
}

const TOL = 1;
/** raw2b: RAW_2B rows as arrays (A key, B..F txval/cgst/sgst/igst/cess, G.. info: 12 section, 13..). Returns Check_8A rows (from row 6). */
export function compare8A(
  portal: Doc8A[],
  raw2b: any[][],
): { rows: any[][]; counts: Record<string, number>; portalTot: number; toolTot: number } {
  type T = { section: string; ctin: string; name: string; type: string; no: string; date: string; itc: number[] };
  const tool = new Map<string, T>();
  for (const r of raw2b) {
    const key = String(r[0] ?? '');
    if (key !== '8A' && key !== '8A+8C') continue;
    const type = String(r[12]);
    const id = `${type === 'INV' ? 'I' : 'N'}|${r[10]}|${docNo(r[13])}`;
    const t = tool.get(id) ?? {
      section: String(r[9]),
      ctin: String(r[10]),
      name: String(r[11]),
      type,
      no: String(r[13]),
      date: String(r[14]),
      itc: [0, 0, 0, 0],
    };
    // RAW_2B order: txval, cgst, sgst, igst, cess → IGST, CGST, SGST, Cess
    [r[4], r[2], r[3], r[5]].forEach((v, i) => (t.itc[i] = r2(t.itc[i] + Math.abs(n(v)))));
    tool.set(id, t);
  }
  const por = new Map<string, Doc8A>();
  for (const p of portal) {
    const o = por.get(p.id);
    if (o) o.itc = o.itc.map((v, i) => r2(v + p.itc[i]));
    else por.set(p.id, { ...p, itc: [...p.itc] });
  }
  const rows: any[][] = [];
  const counts: Record<string, number> = { Matches: 0, Differs: 0, 'Only in portal 8A': 0, 'Only in tool 8A': 0 };
  let portalTot = 0,
    toolTot = 0;
  const sum = (a: number[]) => r2(a.reduce((x, y) => x + y, 0));
  for (const id of new Set([...por.keys(), ...tool.keys()])) {
    const p = por.get(id),
      t = tool.get(id);
    const pi = p?.itc ?? [0, 0, 0, 0],
      ti = t?.itc ?? [0, 0, 0, 0];
    portalTot += sum(pi);
    toolTot += sum(ti);
    const diff = r2(sum(ti) - sum(pi));
    let status = 'Matches';
    if (!p) status = sum(ti) < 0.005 ? 'Matches' : 'Only in tool 8A';
    else if (!t) status = sum(pi) < 0.005 ? 'Matches' : 'Only in portal 8A';
    else if (pi.some((v, i) => Math.abs(v - ti[i]) > TOL)) status = 'Differs';
    counts[status]++;
    const x = (p ?? t)!;
    rows.push([
      p?.section ?? t!.section,
      x.ctin,
      t?.name ?? '',
      x.type,
      x.no,
      x.date,
      ...pi,
      ...ti,
      diff,
      status,
      p?.noDetails ? 'Portal file has no itcDtls; document tax used' : '',
    ]);
  }
  rows.sort((a, b) => (a[15] === 'Matches' ? 1 : 0) - (b[15] === 'Matches' ? 1 : 0) || String(a[1]).localeCompare(String(b[1])));
  return { rows, counts, portalTot: r2(portalTot), toolTot: r2(toolTot) };
}
