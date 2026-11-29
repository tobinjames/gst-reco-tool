# Filing workbook contract, schema 1.0

Generated from `loader/src/filing/common/contract.ts` by `npx tsx scripts/filing-contract-doc.ts`; do not edit by hand.
This is the **only** coupling between the filing modules, the annual-return bridge and any future database. Change a name only with a schema bump and a migration.

File: `Filing_<GSTIN>.xlsx`, one workbook per GSTIN. Every table is a sheet with these headings in row 1; modules reach the data through `ClientStore`, never by reading sheets directly.

Rules in the store (`common/store.ts`): row ids are stable and never reused; rows are never deleted (void sets Status = Void); rows of a filed period are locked for good (no unlock; corrections are amendment rows in a later period); the sign-off log is append-only. Dates are ISO text (YYYY-MM-DD, UTC date-times); periods are MMYYYY; amounts are plain numbers.

## Client

One row per setting: GSTIN, legal name, state code, filing frequency, FY start, schema version

id column: `Field`

Columns: `Field`, `Value`

## Periods

One row per return period: status of GSTR-1 and GSTR-3B, JSON name and fingerprint, ARN, who prepared and reviewed

id column: `Return Period`

Columns: `Return Period`, `GSTR-1 Status`, `GSTR-3B Status`, `JSON File`, `JSON SHA-256`, `ARN`, `Filing Date`, `Prepared By`, `Prepared At`, `Reviewed By`, `Reviewed At`

## Sales

All sales rows of all periods (one row per invoice and rate)

id column: `Row Id` (generated as S000001...); period column: `Return Period`, locked when GSTR-1 is filed; status column: `Status`

Columns: `Row Id`, `Return Period`, `Section Code`, `Doc Type`, `Doc No`, `Doc Date`, `Party Name`, `Party GSTIN`, `POS`, `Supply Type`, `Reverse Charge`, `HSN/SAC`, `UQC`, `Qty`, `Rate %`, `Taxable Value`, `IGST`, `CGST`, `SGST/UTGST`, `Cess`, `Invoice Value`, `Export Type`, `Port Code`, `Shipping Bill No`, `Shipping Bill Date`, `Original Doc No`, `Original Doc Date`, `E-invoice IRN`, `Status`, `Locked`, `Source`, `Entered By`, `Entered At`, `Remarks`

## Purchases

Purchase register rows of all periods

id column: `Row Id` (generated as P000001...)

Columns: `Row Id`, `Doc No`, `Doc Date`, `Supplier Name`, `Supplier GSTIN`, `Doc Type`, `Taxable Value`, `IGST`, `CGST`, `SGST/UTGST`, `Cess`, `Invoice Value`, `RCM`, `Ledger`, `HSN/SAC`, `Books Period`, `Match Code`, `Matched Row Id`, `Source`, `Entered By`, `Entered At`

## GSTR2B

GSTR-2B documents of all periods (flattened, same fields as the loader reads from the 2B JSON)

id column: `Row Id` (generated as B000001...)

Columns: `Row Id`, `2B Period`, `Doc Type`, `Doc No`, `Doc Date`, `Supplier Name`, `Supplier GSTIN`, `Taxable Value`, `IGST`, `CGST`, `SGST/UTGST`, `Cess`, `Invoice Value`, `ITC Available`, `ITC Reason`, `Superseded By`, `Match Code`, `Matched Row Id`, `Source`

## Match

One row per match code (M0001...) linking purchase rows and 2B rows; X codes keep documents apart

id column: `Match Code` (generated as M000001...)

Columns: `Match Code`, `Purchase Row Ids`, `2B Row Ids`, `Basis`, `Confirmed By`, `Confirmed At`, `Remark`

## ITC

Eligibility per purchase or 2B row: tool suggestion, user decision, claim period

id column: `Row Id`

Columns: `Row Id`, `Suggested`, `Suggested Because`, `Decision`, `Decided By`, `Decided At`, `Claim Period`, `Remark`

## Vendor_Confirm

Client responses to a vendor confirmation round

Columns: `Round Id`, `Supplier GSTIN`, `2B Row Id`, `Client Response`, `Amount Per Client`, `Remarks`, `Imported By`, `Imported At`, `File SHA-256`

## GSTR3B

GSTR-3B values per period and table row: prepared by the tool and actually filed

period column: `Return Period`, locked when GSTR-3B is filed

Columns: `Return Period`, `Table`, `Row Key`, `Prepared Value`, `Filed Value`

## SignOff

Append-only sign-off and event log (who prepared, who reviewed); the sheet is password protected

id column: `Seq`

Columns: `Seq`, `Date-Time`, `Person`, `Role`, `Action`, `Period`, `Object`, `Fingerprint`, `Remark`

## Lists

Drop-down lists and keyword groups (user-editable)

Columns: `List`, `Value`

## Lists

Section codes: `b2b`, `b2cl`, `b2cs`, `exp_wp`, `exp_wop`, `sez_wp`, `sez_wop`, `deemed`, `cdnr`, `cdnur`, `at`, `txpd`, `nil`, `exempt`, `nongst`, `ecom_9_5`

Doc types: Invoice, Credit note, Debit note, Advance, Advance adjustment

Row status: Draft, In JSON, Filed, Amended, Void

Period status: Not started, Prepared, Reviewed, Filed

Roles: Preparer, Reviewer
