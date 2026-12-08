// GST ledger flow: link type of every line (phase 1 of linking flow entries to Revenue reco / ITC reco).
// Derived from the bucket the engine already assigns, so existing figures do not move. Nothing is stored in workpapers.
import { INTERNAL, UNMAPPED } from './types';
import type { Result } from './engine';

export type LinkType =
  | 'sales' // output tax, credit notes: Revenue reco (sales register / GSTR-1)
  | 'rcm' // tax on reverse charge: Revenue reco RCM line, ITC reco RCM
  | 'itc' // ITC availed / reclaimed: ITC reco (purchase register / GSTR-2B)
  | 'reversal' // ITC reversed: ITC reco Reversals / Rule 42, GSTR-9 category
  | 'setoff' // ITC used to pay liability
  | 'payment' // cash used to pay tax
  | 'refund'
  | 'deposit'
  | 'fee' // interest, late fee, penalty
  | 'internal' // moves between GST accounts of one block
  | 'unclassified';

export interface LinkInfo {
  type: LinkType;
  label: string;
  /** reco the line belongs to, '' when it is a residual (payment, set-off, refund ...) */
  reco: 'Revenue reco' | 'ITC reco' | '';
  /** documents the line is compared with (the invoice link is added where one is found) */
  against: string[];
  /** true for sales / ITC lines that should be tied to an invoice or a month and head total */
  linkable: boolean;
}

const mk = (type: LinkType, label: string, reco: LinkInfo['reco'], against: string[]): LinkInfo => ({
  type,
  label,
  reco,
  against,
  linkable: reco !== '',
});

const BY_BUCKET: Record<string, LinkInfo> = {
  out_tax: mk('sales', 'Sales', 'Revenue reco', ['GSTR-1', 'Sales register']),
  out_cn: mk('sales', 'Sales (credit notes)', 'Revenue reco', ['GSTR-1', 'Sales register']),
  out_rcm: mk('rcm', 'Reverse charge', 'Revenue reco', ['GSTR-3B 3.1(d)', 'ITC reco RCM']),
  itc_availed: mk('itc', 'ITC', 'ITC reco', ['GSTR-2B', 'Purchase register']),
  itc_rcm: mk('itc', 'ITC on reverse charge', 'ITC reco', ['GSTR-2B', 'Purchase register']),
  itc_reclaimed: mk('itc', 'ITC reclaimed', 'ITC reco', ['GSTR-2B', 'Purchase register']),
  itc_reversed: mk('reversal', 'ITC reversal', 'ITC reco', ['Reversals / Rule 42', 'GSTR-9 category']),
  itc_setoff: mk('setoff', 'Set-off', '', []),
  paid_itc: mk('setoff', 'Set-off', '', []),
  paid_cash: mk('payment', 'Payment of tax', '', []),
  cash_used: mk('payment', 'Payment of tax', '', []),
  itc_refund: mk('refund', 'Refund', '', []),
  cash_refund: mk('refund', 'Refund', '', []),
  cash_deposit: mk('deposit', 'Cash deposit', '', []),
  fee_interest: mk('fee', 'Interest', '', []),
  fee_latefee: mk('fee', 'Late fee', '', []),
  fee_penalty: mk('fee', 'Penalty and others', '', []),
  [INTERNAL]: mk('internal', 'Internal transfer', '', []),
  [UNMAPPED]: mk('unclassified', 'Not classified', '', []),
};

export const linkOfBucket = (bucket: string): LinkInfo => BY_BUCKET[bucket] || BY_BUCKET[UNMAPPED];

/** link of every books and portal entry, by entry id */
export function linksOf(r: Pick<Result, 'books' | 'portal'>): Map<string, LinkInfo> {
  const m = new Map<string, LinkInfo>();
  for (const e of [...r.books, ...r.portal]) m.set(e.id, linkOfBucket(e.bucket));
  return m;
}

/** residual = lines that are neither sales nor ITC: what is left to be payment of tax, set-off or refund */
export const isResidual = (t: LinkType) => ['setoff', 'payment', 'refund', 'deposit', 'fee'].includes(t);
