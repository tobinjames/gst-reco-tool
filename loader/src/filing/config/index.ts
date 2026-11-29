// Dated GSTN rules the filing modules read (thresholds, rates, document-number rules). A change of GSTN rules touches this
// file only. Items marked VERIFY are from the handover and must be checked against the current notification before go-live.
export const CONFIG_DATE = '2026-11-29';

/** GSTR-1 Table 5: an inter-state invoice to an unregistered person above this invoice value is B2CL (VERIFY the current limit) */
export const B2CL_LIMIT = 100000;
/** GST rates the portal accepts for a taxable line (percent; VERIFY after every rate notification) */
export const ALLOWED_RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 14, 18, 28, 40];
/** document number: at most 16 characters, letters, digits, '/' and '-' (GSTN rule) */
export const DOC_NO_MAX = 16;
export const DOC_NO_RE = /^[A-Za-z0-9/-]+$/;
/** tolerance in rupees when comparing tax with taxable value x rate */
export const VALUE_TOLERANCE = 1;
/** the portal limit for one GSTR-1 upload file (about 5 MB / 19,000 invoices, VERIFY) */
export const MAX_INVOICES_PER_FILE = 19000;
