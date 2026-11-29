# filing/sales

Gets sales into the workbook's `Sales` sheet: from a register upload or typed in by hand.

- **Reads / writes:** writes `Sales` (and one `SignOff` entry per period when rows are saved). Reads `Sales` to detect duplicates and changes.
- **Imports:** `common` (contract, store, validators), `config` (rates, B2CL limit), and the existing `register.ts` reader. Not `gstr1` / `gstr3b` / `itc`.
- **Files:** `derive.ts` (section code, intra/inter, tax split), `fill.ts` (completes a row; invoice value = whole invoice), `validate.ts` (plain-language issues, `block` or `warn`), `register.ts` (register → Sales rows, extra columns), `manual.ts` (typed invoice), `save.ts` (plan: new / changed / missing / locked, then apply).
- **Rules:** the tool proposes section code and return period; values given in the register are kept. Nothing is silently duplicated; a filed period refuses rows; "missing" rows are voided only on request.
- **Tests:** `test/filing-sales.test.ts`. **Known limits:** B2CL limit, GST rate list and HSN length rules are in `filing/config` and marked VERIFY; QRMP return-period proposal is the quarter's last month.
