// What the tool knows about a file the user added. Lives here (not in build.ts) so the modules that only need the type
// (annualwp, detect, pack, ...) do not import build.ts, which imports them.
import type { ThreeB } from '../engine/parse/gstr3b';
import type { LedgerInfo } from '../engine/books/glpurchases';
import type { ManualLayout } from '../engine/parse/flowbooks';
import type { BookFile, PortalLedger } from '../engine/ledgers/types';
import type { SavedState } from '../case/state';

export type Kind =
  | 'GSTR-1'
  | 'GSTR-2B'
  | 'GSTR-3B'
  | 'GSTR-9 (portal)'
  | 'GSTR-9 8A (portal)'
  | 'GSTR-9C (filed)'
  | 'Workbook'
  | 'Register'
  | 'Portal ledger'
  | 'Books ledger'
  | 'Revenue workbook'
  | 'Flow workbook'
  | 'Customer list'
  | 'Unknown';
export interface InFile {
  name: string;
  hash?: string;
  kind: Kind;
  json?: any;
  threeB?: ThreeB;
  bytes?: Uint8Array;
  gstin?: string;
  period?: string;
  fy?: string;
  note?: string;
  portal?: PortalLedger;
  books?: BookFile;
  /** the column mapping the person gave this books file (heading row + column per field); absent = the automatic reading */
  bookLayout?: ManualLayout;
  /** customer list (name + GSTIN), for the revenue reco */
  customers?: { name: string; gstin: string }[];
  /** ledger master (ledger, group, GSTIN): says which ledgers are suppliers and gives their GSTIN, for purchases built from a GL dump */
  master?: LedgerInfo[];
  /** first rows of a table file, for the check panel */
  preview?: any[][];
  /** the file as dropped (kept so a workbook can carry its source files; not for workbooks) */
  raw?: Uint8Array;
  /** a workbook written by the tool: the settings, choices and source files saved in it */
  saved?: SavedState;
  /** set on files that came out of a saved workpaper: its file name */
  fromWp?: string;
}
