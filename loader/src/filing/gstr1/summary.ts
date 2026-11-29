// Section-wise summary of a GSTR-1 JSON: count of documents and the values. Works on the JSON this tool makes and on the
// JSON of the portal, so the same function serves the summary shown before download and the preview comparison.
import { r2 } from '../common';

export interface SectionTotal {
  section: string;
  label: string;
  count: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}
const LABEL: Record<string, string> = {
  b2b: '4A/4B/6B/6C B2B, SEZ, deemed',
  b2ba: '9A amended B2B',
  b2cl: '5 B2C large',
  b2cla: '9A amended B2C large',
  b2cs: '7 B2C others',
  exp: '6A exports',
  expa: '9A amended exports',
  cdnr: '9B notes to registered',
  cdnur: '9B notes to unregistered',
  at: '11A advances received',
  txpd: '11B advances adjusted',
  nil: '8 nil, exempt, non-GST',
};
const nested = (v: any): any[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v).flatMap(nested) : []);
const n = (x: any) => (typeof x === 'number' ? x : parseFloat(x) || 0);

export function summariseJson(j: Record<string, any>): SectionTotal[] {
  const out: SectionTotal[] = [];
  const mk = (section: string): SectionTotal => ({
    section,
    label: LABEL[section] ?? section,
    count: 0,
    taxable: 0,
    igst: 0,
    cgst: 0,
    sgst: 0,
    cess: 0,
  });
  const addItm = (t: SectionTotal, it: any, tx = 'txval') => {
    t.taxable += n(it[tx]);
    t.igst += n(it.iamt);
    t.cgst += n(it.camt);
    t.sgst += n(it.samt);
    t.cess += n(it.csamt);
  };
  for (const sec of ['b2b', 'b2ba'])
    if (j[sec]) {
      const t = mk(sec);
      for (const p of j[sec])
        for (const inv of p.inv || []) t.count++, (inv.itms || []).forEach((i: any) => addItm(t, i.itm_det ?? i));
      out.push(t);
    }
  for (const sec of ['b2cl', 'b2cla'])
    if (j[sec]) {
      const t = mk(sec);
      for (const p of j[sec])
        for (const inv of p.inv || []) t.count++, (inv.itms || []).forEach((i: any) => addItm(t, i.itm_det ?? i));
      out.push(t);
    }
  if (j.b2cs) {
    const t = mk('b2cs');
    for (const r of j.b2cs) t.count++, addItm(t, r);
    out.push(t);
  }
  for (const sec of ['exp', 'expa'])
    if (j[sec]) {
      const t = mk(sec);
      for (const p of j[sec])
        for (const inv of p.inv || []) t.count++, (inv.itms || []).forEach((i: any) => addItm(t, i.itm_det ?? i));
      out.push(t);
    }
  if (j.cdnr) {
    const t = mk('cdnr');
    for (const p of j.cdnr)
      for (const nt of p.nt || []) {
        const sign = nt.ntty === 'C' ? -1 : 1;
        t.count++;
        const u = mk('x');
        (nt.itms || []).forEach((i: any) => addItm(u, i.itm_det ?? i));
        for (const k of ['taxable', 'igst', 'cgst', 'sgst', 'cess'] as const) t[k] += sign * u[k];
      }
    out.push(t);
  }
  if (j.cdnur) {
    const t = mk('cdnur');
    for (const nt of j.cdnur) {
      const sign = nt.ntty === 'C' ? -1 : 1;
      t.count++;
      const u = mk('x');
      (nt.itms || []).forEach((i: any) => addItm(u, i.itm_det ?? i));
      for (const k of ['taxable', 'igst', 'cgst', 'sgst', 'cess'] as const) t[k] += sign * u[k];
    }
    out.push(t);
  }
  for (const sec of ['at', 'txpd'])
    if (j[sec]) {
      const t = mk(sec);
      for (const p of nested(j[sec])) t.count++, (p.itms || []).forEach((i: any) => addItm(t, i, 'ad_amt'));
      out.push(t);
    }
  if (j.nil?.inv?.length) {
    const t = mk('nil');
    for (const r of j.nil.inv) t.count++, (t.taxable += n(r.nil_amt) + n(r.expt_amt) + n(r.ngsup_amt));
    out.push(t);
  }
  for (const t of out) for (const k of ['taxable', 'igst', 'cgst', 'sgst', 'cess'] as const) t[k] = r2(t[k]);
  return out;
}
