// What the Review step hands to the workbook builders: the user's matching decisions and the extras of a build.
// (Moved out of build.ts, which re-exports them.)
import type { CatChoices, Keywords } from '../engine/purchases/gstr9cat';
import type { KeepApart, Manual, MatchOptions } from '../engine/purchases/recon';

/** what the user decided in the Loader's Review step: manual matches (Match codes) and documents kept apart (code X) */
export interface Decisions {
  manual: Manual;
  keepApart: KeepApart;
  /** purchases only: books invoices marked as reverse charge (Match code "RCM") */
  rcm?: Set<string>;
  /** purchases only: the user's GSTR-9 category choices (nature / treatment) by books or 2B document id */
  cat?: CatChoices;
}
export interface ReconExtra {
  match?: MatchOptions;
  /** Annual return: differences below this many rupees are OK on the Workpapers sheet */
  wpTol?: number;
  decisions?: { purchases?: Decisions; sales?: Decisions };
  /** ITC reco: vendor-name keywords that default an item to blocked u/s 17(5) / ineligible */
  keywords?: Keywords;
  /** ITC reco: reversals not tied to an invoice, typed in the Loader; written to the Reversals sheet (undefined = leave the sheet as it is) */
  reversals?: { period: string; rule: string; narration: string; amt: number[] }[];
  /** Annual return: the sales invoice comparison from Compare sales (written to Revenue_Compare) */
  revenueCompare?: { rows: any[][]; unexplained: number } | null;
}
