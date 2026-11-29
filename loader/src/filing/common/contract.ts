// Filing workbook contract, schema 1.0. This is the ONLY coupling between the filing modules, the annual return bridge
// and any future database: change a name here only with a schema bump, then regenerate docs/filing-tool/workbook-contract.md.
export const SCHEMA_VERSION = '1.0';

export type Cell = string | number;
export type Row = Record<string, Cell>;

export const TABLE_NAMES = [
  'Client',
  'Periods',
  'Sales',
  'Purchases',
  'GSTR2B',
  'Match',
  'ITC',
  'Vendor_Confirm',
  'GSTR3B',
  'SignOff',
  'Lists',
] as const;
export type TableName = (typeof TABLE_NAMES)[number];

export interface TableDef {
  /** sheet name in the workbook (same as the table name) */
  sheet: string;
  /** what the table holds, one line */
  about: string;
  columns: string[];
  /** column that identifies a row, and the prefix of generated ids (S000001); no prefix = ids are supplied or numeric */
  idColumn?: string;
  idPrefix?: string;
  /** column holding the return period (MMYYYY); rows of a locked period cannot be changed */
  periodColumn?: string;
  /** which return locks the table's rows: a filed GSTR-1 locks Sales, a filed GSTR-3B locks GSTR3B */
  lockedBy?: 'gstr1' | 'gstr3b';
  /** rows are never deleted: voiding sets this column to 'Void' */
  statusColumn?: string;
}

const tax = ['Taxable Value', 'IGST', 'CGST', 'SGST/UTGST', 'Cess'];

export const TABLES: Record<TableName, TableDef> = {
  Client: {
    sheet: 'Client',
    about: 'One row per setting: GSTIN, legal name, state code, filing frequency, FY start, schema version',
    columns: ['Field', 'Value'],
    idColumn: 'Field',
  },
  Periods: {
    sheet: 'Periods',
    about: 'One row per return period: status of GSTR-1 and GSTR-3B, JSON name and fingerprint, ARN, who prepared and reviewed',
    columns: [
      'Return Period',
      'GSTR-1 Status',
      'GSTR-3B Status',
      'JSON File',
      'JSON SHA-256',
      'ARN',
      'Filing Date',
      'Prepared By',
      'Prepared At',
      'Reviewed By',
      'Reviewed At',
    ],
    idColumn: 'Return Period',
  },
  Sales: {
    sheet: 'Sales',
    about: 'All sales rows of all periods (one row per invoice and rate)',
    columns: [
      'Row Id',
      'Return Period',
      'Section Code',
      'Doc Type',
      'Doc No',
      'Doc Date',
      'Party Name',
      'Party GSTIN',
      'POS',
      'Supply Type',
      'Reverse Charge',
      'HSN/SAC',
      'UQC',
      'Qty',
      'Rate %',
      ...tax,
      'Invoice Value',
      'Export Type',
      'Port Code',
      'Shipping Bill No',
      'Shipping Bill Date',
      'Original Doc No',
      'Original Doc Date',
      'E-invoice IRN',
      'Status',
      'Locked',
      'Source',
      'Entered By',
      'Entered At',
      'Remarks',
    ],
    idColumn: 'Row Id',
    idPrefix: 'S',
    periodColumn: 'Return Period',
    lockedBy: 'gstr1',
    statusColumn: 'Status',
  },
  Purchases: {
    sheet: 'Purchases',
    about: 'Purchase register rows of all periods',
    columns: [
      'Row Id',
      'Doc No',
      'Doc Date',
      'Supplier Name',
      'Supplier GSTIN',
      'Doc Type',
      ...tax,
      'Invoice Value',
      'RCM',
      'Ledger',
      'HSN/SAC',
      'Books Period',
      'Match Code',
      'Matched Row Id',
      'Source',
      'Entered By',
      'Entered At',
    ],
    idColumn: 'Row Id',
    idPrefix: 'P',
  },
  GSTR2B: {
    sheet: 'GSTR2B',
    about: 'GSTR-2B documents of all periods (flattened, same fields as the loader reads from the 2B JSON)',
    columns: [
      'Row Id',
      '2B Period',
      'Doc Type',
      'Doc No',
      'Doc Date',
      'Supplier Name',
      'Supplier GSTIN',
      ...tax,
      'Invoice Value',
      'ITC Available',
      'ITC Reason',
      'Superseded By',
      'Match Code',
      'Matched Row Id',
      'Source',
    ],
    idColumn: 'Row Id',
    idPrefix: 'B',
  },
  Match: {
    sheet: 'Match',
    about: 'One row per match code (M0001...) linking purchase rows and 2B rows; X codes keep documents apart',
    columns: ['Match Code', 'Purchase Row Ids', '2B Row Ids', 'Basis', 'Confirmed By', 'Confirmed At', 'Remark'],
    idColumn: 'Match Code',
    idPrefix: 'M',
  },
  ITC: {
    sheet: 'ITC',
    about: 'Eligibility per purchase or 2B row: tool suggestion, user decision, claim period',
    columns: ['Row Id', 'Suggested', 'Suggested Because', 'Decision', 'Decided By', 'Decided At', 'Claim Period', 'Remark'],
    idColumn: 'Row Id',
  },
  Vendor_Confirm: {
    sheet: 'Vendor_Confirm',
    about: 'Client responses to a vendor confirmation round',
    columns: [
      'Round Id',
      'Supplier GSTIN',
      '2B Row Id',
      'Client Response',
      'Amount Per Client',
      'Remarks',
      'Imported By',
      'Imported At',
      'File SHA-256',
    ],
  },
  GSTR3B: {
    sheet: 'GSTR3B',
    about: 'GSTR-3B values per period and table row: prepared by the tool and actually filed',
    columns: ['Return Period', 'Table', 'Row Key', 'Prepared Value', 'Filed Value'],
    periodColumn: 'Return Period',
    lockedBy: 'gstr3b',
  },
  SignOff: {
    sheet: 'SignOff',
    about: 'Append-only sign-off and event log (who prepared, who reviewed); the sheet is password protected',
    columns: ['Seq', 'Date-Time', 'Person', 'Role', 'Action', 'Period', 'Object', 'Fingerprint', 'Remark'],
    idColumn: 'Seq',
  },
  Lists: { sheet: 'Lists', about: 'Drop-down lists and keyword groups (user-editable)', columns: ['List', 'Value'] },
};

/** section codes of the Sales table (handover section 5.3). Amendments are rows with Original Doc No filled, not separate codes. */
export const SECTION_CODES = [
  'b2b',
  'b2cl',
  'b2cs',
  'exp_wp',
  'exp_wop',
  'sez_wp',
  'sez_wop',
  'deemed',
  'cdnr',
  'cdnur',
  'at',
  'txpd',
  'nil',
  'exempt',
  'nongst',
  'ecom_9_5',
] as const;
export type SectionCode = (typeof SECTION_CODES)[number];

export const DOC_TYPES = ['Invoice', 'Credit note', 'Debit note', 'Advance', 'Advance adjustment'] as const;
export const ROW_STATUS = ['Draft', 'In JSON', 'Filed', 'Amended', 'Void'] as const;
export const PERIOD_STATUS = ['Not started', 'Prepared', 'Reviewed', 'Filed'] as const;
export const ROLES = ['Preparer', 'Reviewer'] as const;
