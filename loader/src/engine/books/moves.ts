// What a voucher of the GL dump is, when the user says so ("change type" on the registers of the Ledger dump stage).
// A choice applies to that one voucher only; with none, the automatic rules run exactly as before.
import type { BookLine, Head } from '../ledgers/types';
import { guessAccount, headOfName, isGstName } from '../parse/flowbooks';
import type { AccMap } from './glpurchases';

export type DocKind =
  | 'purchase'
  | 'debit_note'
  | 'rcm'
  | 'blocked'
  | 'sale'
  | 'credit_note'
  | 'export'
  | 'exempt'
  | 'nongst'
  | 'exclude';
export type DocSide = 'purchase' | 'sales' | 'none';
export const DOC_KINDS: { id: DocKind; label: string; side: DocSide }[] = [
  { id: 'purchase', label: 'Purchase invoice', side: 'purchase' },
  { id: 'debit_note', label: 'Debit note (purchase return)', side: 'purchase' },
  { id: 'rcm', label: 'Purchase on reverse charge', side: 'purchase' },
  { id: 'blocked', label: 'Purchase with blocked credit (17(5))', side: 'purchase' },
  { id: 'sale', label: 'Sales invoice (taxable)', side: 'sales' },
  { id: 'credit_note', label: 'Credit note (sales return)', side: 'sales' },
  { id: 'export', label: 'Export sale', side: 'sales' },
  { id: 'exempt', label: 'Exempt / nil-rated sale', side: 'sales' },
  { id: 'nongst', label: 'Non-GST supply', side: 'sales' },
  { id: 'exclude', label: 'Not a GST document (exclude)', side: 'none' },
];
export const DOC_LABEL = Object.fromEntries(DOC_KINDS.map(k => [k.id, k.label])) as Record<DocKind, string>;
const SIDE = Object.fromEntries(DOC_KINDS.map(k => [k.id, k.side])) as Record<DocKind, DocSide>;
export const sideOf = (k: DocKind): DocSide => SIDE[k];

/** the kind the user chose for a voucher, if the saved decision is of that shape */
export function kindOf(d: unknown): DocKind | null {
  if (d && typeof d === 'object' && 'as' in d) {
    const k = (d as { as: unknown }).as;
    if (typeof k === 'string' && k in SIDE) return k as DocKind;
  }
  return null;
}

/**
 * The lines of a voucher as the other register sees them: debit and credit swapped, and each GST line moved onto a
 * synthetic account of the type `to` ("Input IGST (moved by you)"), which is added to `am` and returned in `synth`.
 */
export function mirrorLines(
  ls: BookLine[],
  isGst: (account: string) => Head | null,
  to: 'input' | 'output',
  am: AccMap,
): { lines: BookLine[]; synth: Map<string, Head> } {
  const synth = new Map<string, Head>();
  const lines = ls.map(l => {
    const h = isGst(l.account);
    const account = h ? `${to === 'input' ? 'Input' : 'Output'} ${h} (moved by you)` : l.account;
    if (h) {
      synth.set(account, h);
      am[account] = { type: to, head: h };
    }
    return { ...l, account, dr: l.cr, cr: l.dr };
  });
  return { lines, synth };
}

/** an output-tax account by its name */
export const isOutputTax = (n: string) => {
  if (!isGstName(n)) return false;
  const g = guessAccount(n);
  return g.type === 'output' && !!headOfName(n);
};
