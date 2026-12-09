# Decisions in the Case: today's shapes and what replaces them

Status: A2, 9 Dec 2026. Code: `loader/src/case/`. Tests: `loader/test/case.test.ts`.

One `Decision` record (`section`, `kind`, `key`, `value`, `by`, `at`, optional `undoes`) replaces every shape below. For one item the last decision wins; an undo takes a decision out, and undoing the undo brings it back. A `section` field was added to the draft in `target-structure.md` because purchases and sales both have `match`, `keep-apart` and `category`.

| Today | Kind | Section | Key | Value | Stable key? |
| --- | --- | --- | --- | --- | --- |
| `Decisions.manual` (Map code → {b, r}) | `match` | purchases / sales | match code (M1...) | `{ b: books ids[], r: 2B ids[] }` | Code is a counter; ids are document ids |
| `Decisions.keepApart` (Set of ids) | `keep-apart` | purchases / sales | document id | none | yes |
| `Decisions.rcm`, plain id | `rcm` | purchases | books document id | none | yes |
| `Decisions.rcm`, `INELIG:` + id | `ineligible` | purchases | books document id | none | yes |
| `Decisions.rcm`, `BLOCKED:` + id | `blocked` | purchases | books document id | none | yes |
| `Decisions.rcm`, `URD:` / `URDN:` + supplier key; `jjurd:<GSTIN>` | `urd` | purchases | supplier key | `'URD'` or `'URDN'` | yes (name or GSTIN) |
| `Decisions.cat` (Map id → CatChoice) | `category` | purchases | document id | `{ nature?, treatment?, position? }` | yes |
| `jjalias` | `supplier-alias` | purchases | supplier name as typed | GSTIN, or `''` for "none of these" | depends on spelling |
| `jjrev:<g>:<fy>` `user.reasons` | `reason` | sales | difference key | text | **to check**: may be positional |
| `jjrev:<g>:<fy>` `user.b2c` | `b2c-month` | sales | month | amounts | yes |
| `jjrev:<g>:<fy>` `user.cat` | `sales-category` | sales | invoice id | category | yes |
| `jjrev:cls:<g>` | `revenue-class` | sales | ledger name | class | yes |
| `jjrev:cust:<g>` | `customer-match` | sales | customer name | matched name | depends on spelling |
| `jjflow:acc:<g>` | `books-account` | ledgers | account name | type / head | yes |
| `jjflow:<g>:<fy>` `ov` | `line-change` | ledgers | `B:<file>#<row>` line id | the change | **was positional**: now keyed by date, voucher type and no., account, party and amounts (`engine/ledgers/linekey.ts`); old keys are moved when the ledger loads |
| `jjgl:<g>` `vouchers` | `voucher` | purchases | voucher signature | decision | yes |

## Rules of the migration (`case/legacy.ts`)

- Keys are migrated exactly as they were, with one exception decided by Tobin: ledger line changes (`B:<file>#<row>`) are moved to a stable line key once the books ledger is loaded (the old decision is undone and a new one made, so the history shows it). A change whose line is no longer in the books is kept and reported as "no longer applies"; it is never applied to whatever now sits at that row. Sales reasons are keyed by invoice number (`B|I|<no>`), not by position, so they stay as they are.
- Everything that is not a decision family stays in `setup.legacy`, keyed by its old store key, until a section takes it over: GL roles and periods, flow balances and months, column maps, file-type picks, audit lists, the list of workbooks already read back. Matching settings (`jjset:<tab>`) and ignored files (`jjign:<tab>`) have typed homes, and step notes become `notes`.
- `toLegacyKeys(case)` rebuilds the browser-storage keys that engines and screens read today, so the old UI and the new case can run side by side. The test proves keys → case → keys changes nothing, for every family above.
- A second workpaper of the same client and year adds to the same case; for an item in both, the later one wins.
- Not yet read: the Match codes typed into the rows of the Recon sheets of an old workbook (manual matches, keep-apart, RCM and categories from the Review step). Today's state reader does not read them either; A5 adds it when the Purchases screens need it.
- The demo workpapers in `test/workpapers/` carry no `_JJState` sheet, so the migration test builds state objects from the real key shapes instead.
