// The Case: everything about one client and one year that a person decided or set up (docs/architecture/target-structure.md, section 4).
// Pure data. Nothing in src/case/ reads the clock, random numbers, the DOM or browser storage: commands take `by` and `at`.

import type { RegSetup } from '../engine/parse/regrows';

export type SectionId = 'purchases' | 'sales' | 'ledgers' | 'annual';

/** the kinds of decision a person can make; each replaces one of today's shapes (see docs/architecture/case-decisions.md) */
export type DecisionKind =
  | 'match' //            a manual match of books and 2B documents          (was Decisions.manual)
  | 'keep-apart' //       two documents that must not be matched            (was Decisions.keepApart)
  | 'rcm' //              books invoice marked reverse charge               (was an id in Decisions.rcm)
  | 'ineligible' //       ITC ineligible, set by hand                       (was 'INELIG:'+id in Decisions.rcm)
  | 'blocked' //          ITC blocked u/s 17(5), set by hand                (was 'BLOCKED:'+id in Decisions.rcm)
  | 'urd' //              supplier tagged unregistered                      (was jjurd:<GSTIN>, and URD:/URDN: in Decisions.rcm)
  | 'category' //         GSTR-9 nature / treatment / position for an item  (was Decisions.cat)
  | 'reversal' //         an ITC reversal not tied to an invoice: month, rule, narration, amounts (new: the old page never saved these)
  | 'supplier-alias' //   supplier name matched to a GSTIN                  (was jjalias)
  | 'reason' //           reason or remark on a revenue difference          (was jjrev user.reasons)
  | 'b2c-month' //        B2C small figures for a month                     (was jjrev user.b2c)
  | 'sales-category' //   revenue category of an invoice                    (was jjrev user.cat)
  | 'revenue-class' //    class of a revenue ledger                         (was jjrev:cls)
  | 'customer-match' //   customer name matched                             (was jjrev:cust)
  | 'books-account' //    type / head of a books account                    (was jjflow:acc)
  | 'line-change' //      a ledger line moved or changed                    (was jjflow ov)
  | 'ledger-role' //      role of a ledger account when purchases are built from a ledger dump (supplier, expense, asset, blocked, ignore)
  | 'category-role' //    role given to every account of one chart-of-accounts category
  | 'voucher'; //         a decision on a GL voucher                        (was jjgl vouchers)

export interface Decision {
  /** `d1`, `d2`...: the next number, so the same commands give the same ids */
  id: string;
  section: SectionId;
  kind: DecisionKind;
  /** stable key of the item (document id, supplier key, ledger name...). Positional keys are listed in case-decisions.md */
  key: string;
  value: unknown;
  remark?: string;
  by: string;
  at: string;
  /** id of the decision this one reverses; the value is then ignored */
  undoes?: string;
}

export type FileStatus = 'confirmed' | 'needs-confirmation' | 'excluded' | 'replaced';
export interface FileRef {
  id: string;
  name: string;
  /** what the tool read it as (GSTR-2B, Register...): for a portal file this is certain, for a books file it only words the check */
  kind: string;
  /** 'portal' for a GSTN file, otherwise the books slot the person chose */
  source: string;
  periods: string[];
  /** content hash: detects a changed or missing file */
  hash: string;
  where: 'folder' | 'embedded';
  status: FileStatus;
}

export interface Review {
  section: SectionId;
  /** YYYY-MM, or absent for the whole year */
  month?: string;
  reviewed: boolean;
  by: string;
  at: string;
}
export interface Note {
  id: string;
  /** what it is written on, for example `itc:review` (tab:step) or a section id */
  scope: string;
  text: string;
  by: string;
  at: string;
}
export interface CaseEvent {
  at: string;
  by: string;
  what: string;
  detail?: string;
}

export interface Setup {
  /** matching settings per tab (was jjset:<tab>) */
  matching: Record<string, unknown>;
  /** files left out of a tab (was jjign:<tab>) */
  ignored: Record<string, unknown>;
  /** old browser-storage values not yet given a typed home, kept exactly as they were, keyed by their old store key.
   *  Each section takes its keys over (and removes them from here) as it is built. */
  legacy: Record<string, unknown>;
  /** how a register file's columns were mapped, by the register's signature (kind + header texts); absent = all automatic */
  mapping?: Record<string, RegSetup>;
  /** where the purchase books come from: the purchase register, or a register built from a ledger dump. Absent = whatever files are there */
  purchases?: { source?: 'register' | 'ledger' };
}

export interface Case {
  format: number;
  /** version of the app that last saved it */
  app: string;
  client: { gstin: string; fy: string; name: string; frequency: 'monthly' | 'quarterly' };
  files: FileRef[];
  setup: Setup;
  decisions: Decision[];
  reviews: Review[];
  notes: Note[];
  history: CaseEvent[];
}
