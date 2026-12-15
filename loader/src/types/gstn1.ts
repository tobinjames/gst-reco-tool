// Shapes of the GSTR-1 JSON the GST portal and the offline tool give (formats up to v5.0). Every field is optional: the
// portal leaves out what does not apply, and an amount may come as a number or as text. Types only; nothing here runs.
import type { Num } from './gstn';

/** the amounts of an item line, as GSTR-1 names them */
export interface G1Amounts {
  rt?: Num;
  txval?: Num;
  ad_amt?: Num; // advance received / adjusted
  camt?: Num;
  samt?: Num;
  iamt?: Num;
  csamt?: Num;
}
/** an item: its amounts sit under `itm_det` in most sections and on the item itself in others */
export interface G1Item extends G1Amounts {
  itm_det?: G1Amounts;
}

export interface G1Inv {
  inum?: string;
  idt?: string;
  oinum?: string;
  pos?: string;
  rchrg?: string;
  inv_typ?: string;
  itms?: G1Item[];
}
export interface G1Note {
  ntty?: string; // C / D
  nt_num?: string;
  nt_dt?: string;
  ont_num?: string;
  pos?: string;
  rchrg?: string;
  inv_typ?: string;
  typ?: string;
  itms?: G1Item[];
}
/** a recipient (or, for exports, a shipment type) with its invoices or notes */
export interface G1Party {
  ctin?: string;
  pos?: string;
  exp_typ?: string;
  inv?: G1Inv[];
  nt?: G1Note[];
}
/** B2CS: one line per place of supply, rate and type; B2CSA also carries the original month and items */
export interface G1B2cs extends G1Amounts {
  pos?: string;
  typ?: string;
  omon?: string;
  itms?: G1Item[];
}
/** advances received (AT) and adjusted (TXPD) */
export interface G1Advance {
  pos?: string;
  omon?: string;
  itms?: G1Item[];
}
export interface G1NilLine {
  sply_ty?: string;
  nil_amt?: Num;
  expt_amt?: Num;
  ngsup_amt?: Num;
}
export interface G1EcoLine {
  etin?: string;
  suppval?: Num;
  cgst?: Num;
  sgst?: Num;
  igst?: Num;
  cess?: Num;
}
/** an HSN line: the portal gives the numbers as numbers (the reader coerces them anyway) */
export interface G1HsnLine {
  hsn_sc?: string;
  desc?: string;
  uqc?: string;
  qty: number;
  rt: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr1Json {
  gstin?: string;
  fp?: string; // return period, MMYYYY
  /** a GSTR-1A read as table totals (from the portal PDF, or typed / pasted): see engine/parse/gstr1a.ts */
  gstr1a_summary?: import('../engine/parse/gstr1a').OneASummary;
  b2b?: G1Party[];
  b2ba?: G1Party[];
  b2cl?: G1Party[];
  b2cla?: G1Party[];
  b2cs?: G1B2cs[];
  b2csa?: G1B2cs[];
  exp?: G1Party[];
  expa?: G1Party[];
  cdnr?: G1Party[];
  cdnra?: G1Party[];
  cdnur?: G1Note[];
  cdnura?: G1Note[];
  /** a list, or (format v5.0) an object split by recipient type: read with listOf */
  at?: unknown;
  ata?: unknown;
  txpd?: unknown;
  txpda?: unknown;
  nil?: { inv?: G1NilLine[] };
  supeco?: { paytx?: G1EcoLine[]; clttx?: G1EcoLine[] };
  supecoa?: Record<string, unknown>;
  ecom?: Record<string, unknown>;
  ecoma?: Record<string, unknown>;
  hsn?: { data?: G1HsnLine[]; hsn_b2b?: G1HsnLine[]; hsn_b2c?: G1HsnLine[] };
  doc_issue?: unknown;
}
