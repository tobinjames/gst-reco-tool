// Reading back what an earlier workbook holds: the supplier / document types the user changed, and the remarks and manual
// Match codes. (Moved out of build.ts, which re-exports everything here.)
import { SALES_TYPE_CODES } from '../../parse/register';
import { Warn } from '../../../lib/util';
import { Reader, colLetter as colLetterOf } from '../../../io/xlsx';
import { readRows } from '../../../io/integrity';
import { cs, layoutOf, type Reviewer } from '../../../reports/reconsheets';
import { CatChoices } from '../../purchases/gstr9cat';
import { KeepApart, eligMarkOf, urdKeys, Manual } from '../../purchases/recon';
import type { InFile } from '../../../types/files';

/** Books_Sales is rebuilt from the register saved in the workpaper, which would undo a Supply Type the user changed by hand in
 * the workbook (exempt to export, B2B to B2C ...). A type in the workbook that differs from the register's reading is kept. */
export async function keepEditedTypes(sales: any[][], baseRd: Reader | null, warns: Warn[]): Promise<any[][]> {
  if (!baseRd || !baseRd.has('Books_Sales')) return sales;
  let old: any[][];
  try {
    old = await readRows(baseRd, 'Books_Sales', 6);
  } catch {
    return sales;
  }
  const key = (r: any[]) =>
    [String(r[1] ?? '').trim(), String(r[6] ?? ''), ...[11, 12, 13, 14, 15].map(i => Math.round((Number(r[i]) || 0) * 100))].join(
      '|',
    );
  const byKey = new Map<string, string[]>();
  for (const r of old) {
    const t = String(r?.[5] ?? '')
      .trim()
      .toUpperCase();
    if (!r || !t || !SALES_TYPE_CODES.includes(t) || !String(r[1] ?? '').trim()) continue;
    const k = key(r);
    byKey.set(k, [...(byKey.get(k) ?? []), t]);
  }
  const changed = new Set<string>();
  const out = sales.map(r => {
    const q = byKey.get(key(r));
    const t = q?.shift();
    if (!t || t === String(r[5] ?? '').toUpperCase()) return r;
    changed.add(String(r[1]));
    const n = r.slice();
    n[5] = t;
    return n;
  });
  if (changed.size)
    warns.push({
      level: 'warn',
      file: '',
      msg: `Books_Sales: ${changed.size} invoice(s) have a Supply Type you changed in the workbook, which is kept instead of the register's reading (${[...changed].slice(0, 5).join(', ')}${changed.size > 5 ? ', ...' : ''})`,
    });
  return out;
}

/** annual return: match codes and remarks of the workbook being refreshed, else of the Input Reco workpaper (its purchase
 *  reconciliation is the same register against the same 2B, so the codes carry over) */
export async function reconStateFor(baseRd: Reader | null, files: InFile[], mode: 'itc' | 'annual') {
  const st = await readReconState(baseRd);
  if (mode !== 'annual') return st;
  const itc = files.find(f => f.kind === 'Workbook' && f.note === 'ITC reconciliation workbook' && f.bytes);
  if (!itc) return st;
  const o = await readReconState(await Reader.open(itc.bytes!));
  for (const [k, v] of o.remarks) if (!st.remarks.has(k)) st.remarks.set(k, v);
  if (!st.manual.Recon_Purchases.size && !st.keepApart.Recon_Purchases.size) {
    st.manual.Recon_Purchases = o.manual.Recon_Purchases;
    st.keepApart.Recon_Purchases = o.keepApart.Recon_Purchases;
  }
  if (!st.rcm.size) st.rcm = o.rcm;
  if (!st.cat.size) st.cat = o.cat;
  for (const sh of Object.keys(o.reviewer)) if (!st.reviewer[sh].size) st.reviewer[sh] = o.reviewer[sh];
  return st;
}

/** remarks and manual Match codes from an earlier workbook (annual or ITC) */
export async function readReconState(baseRd: Reader | null) {
  const remarks = new Map<string, string>();
  const manual: Record<string, Manual> = { Recon_Purchases: new Map(), Recon_Sales: new Map() };
  const keepApart: Record<string, KeepApart> = { Recon_Purchases: new Set(), Recon_Sales: new Set() };
  const rcm = new Set<string>();
  const cat: CatChoices = new Map();
  const reviewer: Record<string, Reviewer> = { Recon_Purchases: new Map(), Recon_Sales: new Map() };
  const L = await layoutOf(baseRd);
  if (baseRd)
    for (const [sh, start, codeCol, remCol, idCol] of [
      ['Recon_Purchases', L.p, 27, 28, 29],
      ['Recon_Sales', 16, 21, 22, 23],
    ] as const) {
      if (!baseRd.has(sh)) continue;
      const co = sh === 'Recon_Purchases' ? L.co : 0;
      const hdrCode = String((await baseRd.get(sh, colLetterOf(codeCol + co) + (sh === 'Recon_Purchases' ? L.ph : 15))).v ?? '');
      if (hdrCode !== 'Match code') continue; // workbook from an older template: no manual matching columns
      const hasCat =
        sh === 'Recon_Purchases' && String((await baseRd.get(sh, colLetterOf(40 + co) + L.ph)).v ?? '') === 'GSTR-9 nature';
      const hasPos = hasCat && String((await baseRd.get(sh, colLetterOf(52 + co) + L.ph)).v ?? '') === 'Correct position';
      for (const r of await readRows(baseRd, sh, start, co)) {
        const id = String(r[idCol - 1] ?? ''),
          code = String(r[codeCol - 1] ?? '')
            .trim()
            .toUpperCase(),
          rem = r[remCol - 1];
        if (!id) continue;
        if (rem) {
          remarks.set(id, String(rem));
          for (const part of id.split(/[~,]/)) if (part) remarks.set(part, String(rem));
        }
        // reviewer note and sign-off: the last two columns of the sheet (added Dec 2026; absent in older workbooks)
        const rc = sh === 'Recon_Purchases' ? 37 : 23;
        if (String(r[rc] ?? '').trim() || String(r[rc + 1] ?? '').trim())
          reviewer[sh].set(id, [String(r[rc] ?? '').trim(), String(r[rc + 1] ?? '').trim()]);
        if (sh === 'Recon_Purchases' && hasCat) {
          // GSTR-9 category: a value that differs from what the Loader suggested (columns AP, AQ) is the user's choice
          const first = id.split('~').find(Boolean) ?? '';
          const t = (i: number) => String(r[i] ?? '').trim();
          const ch: { nature?: string; treatment?: string; position?: string } = {};
          if (t(39) && t(39) !== t(41)) ch.nature = t(39);
          if (t(40) && t(40) !== t(42)) ch.treatment = t(40);
          // correct position (AZ, added Dec 2026; absent in older workpapers): yours when it differs from the suggestion in BA
          if (hasPos && t(51) && t(51) !== t(52)) ch.position = t(51);
          if (first && (ch.nature || ch.treatment || ch.position)) cat.set(first, ch);
        }
        if (sh === 'Recon_Purchases') {
          const em = code === 'URD' || code === 'URDN' ? '' : eligMarkOf(String(r[23] ?? '').trim());
          if (em) for (const part of id.split(/[~,]/)) if (part.startsWith('B|')) rcm.add(`${em}:${part}`);
        }
        if (code === 'X') {
          for (const part of id.split(/[~,]/)) if (part) keepApart[sh].add(part);
        } else if ((code === 'URD' || code === 'URDN') && sh === 'Recon_Purchases') {
          // supplier tagged as unregistered (Dec 2026): the tag is read back from every row of the supplier
          for (const k of urdKeys(String(r[2] ?? ''), String(r[3] ?? ''))) rcm.add(`${code}:${k}`);
        } else if (code === 'RCM' && sh === 'Recon_Purchases') {
          for (const part of id.split(/[~,]/)) if (part.startsWith('B|')) rcm.add(part);
        } else if (code) {
          const g = manual[sh].get(code) ?? { b: new Set<string>(), r: new Set<string>() };
          for (const part of id.split(/[~,]/)) {
            if (part.startsWith('B|')) g.b.add(part);
            else if (part.startsWith('R|')) g.r.add(part);
          }
          manual[sh].set(code, g);
        }
      }
    }
  if (baseRd?.has('Recon_Suppliers')) {
    const rc = String((await baseRd.get('Recon_Suppliers', cs(L, 'K') + (L.s - 1))).v ?? '') === 'Remarks' ? 10 : 11;
    for (const r of await readRows(baseRd, 'Recon_Suppliers', L.s, L.co))
      if (r[0] && r[rc]) remarks.set('S|' + r[0], String(r[rc]));
  }
  return { remarks, manual, keepApart, rcm, reviewer, cat };
}

// ================================================================ monthly mode: ITC reconciliation workbook
