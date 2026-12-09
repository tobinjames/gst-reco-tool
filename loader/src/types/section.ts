// What every section hands to the shell: figures, exceptions, items, status. Plain data, no behaviour.
import type { DecisionKind } from '../case/types';

/** a filter on the items table: which rows a figure or an exception stands for */
export interface ItemFilter {
  /** statuses the item must have (any of) */
  status?: string[];
  /** only items of this supplier GSTIN */
  gstin?: string;
}
export interface Figure {
  id: string;
  label: string;
  /** a count, or an amount in rupees */
  value: number;
  unit: 'count' | 'rupees';
  /** the items behind the figure */
  drill?: ItemFilter;
}
export interface Exception {
  /** stable code, for example `P-BOOKS-ONLY` */
  code: string;
  /** what is wrong, in plain words */
  text: string;
  count: number;
  /** what to do about it */
  action: string;
  /** the decisions the person can make on these items */
  decisions: DecisionKind[];
  drill: ItemFilter;
}
export interface Column {
  id: string;
  label: string;
  kind: 'text' | 'amount' | 'date';
}
export interface Table {
  columns: Column[];
  /** one array per item, in column order; `key` is the stable key decisions are recorded under */
  rows: { key: string; cells: (string | number)[]; status: string; gstin: string }[];
}
export type StatusState = 'missing-files' | 'not-run' | 'out-of-date' | 'has-exceptions' | 'ready-for-review' | 'reviewed';
export interface Status {
  state: StatusState;
  text: string;
}
/** a file the section needs and has not got */
export interface Need {
  what: string;
  /** where to get it: the portal download or the books export */
  where: string;
  /** months still missing (YYYY-MM), if it is a monthly file */
  months?: string[];
}
