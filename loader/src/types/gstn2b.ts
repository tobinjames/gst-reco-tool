// Shapes of the GSTR-2B JSON the GST portal gives (formats v3 to v4.x). Every field is optional: the portal leaves out
// what does not apply, and an amount may come as a number or as text. These are types only; nothing here runs.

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

/** one document: an invoice, a credit / debit note, an ISD document or a bill of entry */
export interface Gstn2bDoc extends TaxFields {
  // invoice
  inum?: string;
  dt?: string;
  oinum?: string;
  // credit / debit note (two spellings: ntnum or nt_num, ...)
  ntnum?: string;
  nt_num?: string;
  nt_dt?: string;
  typ?: string;
  ntty?: string;
  ontnum?: string;
  ont_num?: string;
  // all of them
  rev?: string;
  itcavl?: string;
  imsStatus?: string;
  // ISD
  doctyp?: string;
  docnum?: string;
  docdt?: string;
  itcelg?: string;
  // bill of entry
  boenum?: string | number;
  boedt?: string;
  isamd?: string;
  portcd?: string;
  // a bill of entry carries its supplier when it comes from an SEZ list
  ctin?: string;
  trdnm?: string;
}

/** a supplier with its documents (a flat list of bills of entry and the ISD documents have no supplier level) */
export interface Gstn2bParty extends Gstn2bDoc {
  inv?: Gstn2bDoc[];
  nt?: Gstn2bDoc[];
  boe?: Gstn2bDoc[];
  doclist?: Gstn2bDoc[];
}

/** the document sections of a 2B, by their portal names; a section this tool does not know is still allowed */
export interface Gstn2bSections {
  b2b?: Gstn2bParty[];
  b2ba?: Gstn2bParty[];
  ecom?: Gstn2bParty[];
  ecoma?: Gstn2bParty[];
  cdnr?: Gstn2bParty[];
  cdnra?: Gstn2bParty[];
  isd?: Gstn2bParty[];
  isda?: Gstn2bParty[];
  impg?: Gstn2bParty[];
  impgsez?: Gstn2bParty[];
  [section: string]: Gstn2bParty[] | undefined;
}

export interface Gstn2bData {
  rtnprd?: string;
  docdata?: Gstn2bSections;
  itcsumm?: unknown;
}

/** the file: the data sits under `data` in some downloads and at the top in others */
export interface Gstn2bFile extends Gstn2bData {
  data?: Gstn2bData;
}
