# filing/gstr1

Turns the `Sales` rows of one return period into the GSTR-1 JSON for the portal, after checking them.

- **Reads / writes:** reads `Sales` (and `Periods`); writes `Periods` (JSON file name, SHA-256, status, who) and `SignOff`; marks included rows "In JSON".
- **Imports:** `common` (contract, store, shared row checks, sign-off steps), `config`. It reads the `Sales` sheet, not the sales module's code.
- **Files:** `build.ts` (JSON, format v5.0), `docseries.ts` (Table 13 from document numbers), `check.ts` (row checks + builder issues), `summary.ts` (section totals of any GSTR-1 JSON, also used for the portal preview), `split.ts` (large returns), `fingerprint.ts`, `generate.ts` (screen entry point, `markPrepared`).
- **Sections built:** b2b (incl. SEZ, deemed), b2cl, b2cs, exp, cdnr, cdnur (or netted into b2cs), at, txpd, nil/exempt/non-GST, hsn (B2B/B2C), doc_issue, and the invoice amendments b2ba, b2cla, expa.
- **Not built yet (reported as blocking issues, never dropped silently):** supplies through e-commerce operators (9(5)), amendments of notes (a note's Original Doc No is its invoice reference) and of advances, b2csa, e-invoice IRN fields.
- **Tests:** `test/filing-gstr1.test.ts` (round trip through `gstr1.ts`, the reader the annual tab uses). **Known limits:** `gt` / `cur_gt` default to 0 unless given; the format version is v5.0 and must be re-checked against the portal sample before go-live.
