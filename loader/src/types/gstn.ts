// Pieces common to the GSTN JSON files (GSTR-1, GSTR-2B). Types only; nothing here runs.

/** an amount as the portal writes it: a number, text, or missing */
export type Num = number | string | null | undefined;

/** the amount fields of a document or a line */
export interface TaxFields {
  txval?: Num;
  cgst?: Num;
  sgst?: Num;
  igst?: Num;
  cess?: Num;
}
