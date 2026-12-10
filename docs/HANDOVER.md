# GST Annual Return & ITC Reconciliation Tool — Handover

James & James LLP · built 20 Nov 2026 · Loader v0.14 (saved workpapers bring back their files and settings, 21 Nov 2026), workbook template 2026.11.20-7

## What it is
Two pieces:
1. **GST_Annual_Return_Loader.html**: a single offline HTML page (Chrome / Edge; no install, no Excel 365 needed; files never leave the PC). It has three tabs (v0.9) that share one file pool; files of a GSTIN other than the client's are warned about and ignored in every tab:
   - **Input Reco** (monthly ITC reconciliation): GSTR-2B JSON(s) for one or more months, plus purchase register(s) in any format (column mapping), produce *ITC_Recon_<GSTIN>_<period>.xlsx*. That workbook has Summary (ITC position and claimable ITC), Recon_Purchases, Recon_Suppliers, Month_wise, Books_Purchase and RAW_2B.
   - **Annual return**: GSTR-1 JSON/ZIP (PY, CY, NY), GSTR-2B JSON (CY + NY Apr–Oct), GSTR-3B PDFs, the portal auto-drafted GSTR-9 JSON and registers produce *GSTR9_<GSTIN>_<FY>.xlsx*. Step 04 reads the finished, saved workbook back and produces the **GSTR-9 upload JSON**, with an edit check (formulas vs template, fingerprint + HMAC seal of imported data, audit list of adjustments).
   - **GST ledger flow** (v0.9): the portal Electronic Credit Ledger, Cash Ledger and Liability Register (CSV / Excel) against the books GST ledgers (Tally voucher dump, Zoho detailed GL, or any single-ledger export with Date / Particulars / Debit / Credit). It shows the flow (opening, output tax, RCM, credit notes, ITC availed / reversed / reclaimed / set off / refunded, cash deposits and use, interest / late fee / penalty, closing) as per books, as per portal and the difference, explains every difference from the entries, runs cross-checks, and writes *GST_Flow_<GSTIN>_<FY>.xlsx*. See "GST ledger flow" below.
2. **GST_Annual_Return_Workbook.xlsx**: the macro-free template (Excel 2010+), embedded in the loader.

   - **Revenue reco** (v0.11): books vs GSTR-1 vs GSTR-3B for one FY, with a dashboard, two bank-reco style statements and the reason for each difference. See "Revenue reco" below.

## Source layout
```
loader/                    Vite + TypeScript (no React), builds to one HTML via vite-plugin-singlefile
  src/                     layers, imports go DOWN only (test/boundary.test.ts checks it; test/boundary-baseline.json lists the
                           known breaches, which may only shrink):  lib < engine < case < io < reports < ui(app)
    lib/                   pure helpers: util (amounts, FY maths, esc, inr, store), hash (change detector for caching), quarters, version
    types/                 types shared between layers (build, files, gstn*, section)
    engine/                no DOM, no storage: pure calculation
      parse/               file readers: gstr1, gstr2b, gstr3b (PDF text lines), portal9, register (xlsx/csv, header detection,
                           column synonyms), regrows (a register file to rows), portalledgers, flowbooks, zoho, detect
      purchases/           recon.ts (matching: purchases vs 2B, sales vs GSTR-1), suppliers.ts (names to GSTIN), gstr9cat (GSTR-9 category),
                           reversals.ts, section.ts (Purchases as a section)
      sales/               engine.ts (Revenue reco: items, reasons, statements), customers.ts, section.ts (Sales + statements)
      ledgers/             engine.ts (GST ledger flow), itc3, links, year, linekey (stable key of a books line), section.ts
      annual/              build/ (classify, annual, itc, ...: the workbook builders), gen9 (workbook to GSTR-9 upload JSON), dash9, section.ts
      books/               GL dump readers (revledgers, glpurchases)
    case/                  the Case: one client + one year in one file (see "Case model" below)
    io/                    xlsx reader/writer, pack/integrity (workpaper seals), casefile, draft (IndexedDB), lock (one tab per case),
                           savefile (save in place or download), pdf
    reports/               the workbooks the tool writes: reconsheets (ITC/annual), flowworkbook, revworkbook, wpfront
    app/                   everything that touches the page
      main.ts              the CLASSIC page (tabs, wizard): still the default until the new shell replaces it
      entry.ts             picks the page: ?ui=case opens shell/, otherwise main.ts
      shell/               the case shell: start screen, menu, top bar, Overview, Files, Set-up, Review & export (shell.ts, views.ts, review.ts)
      section-view.ts      the generic section screen; each section supplies a def.ts (+ panels.ts for its own panels)
      purchases/ sales/ ledgers/ annual/   per section: section.ts (case -> inputs, status), load.ts (files -> rows), def.ts, panels.ts
      review/              workbooks built from the case: itc.ts, flow.ts, revenue.ts
  template/                the two .xlsx templates embedded in the HTML
  test/*.test.ts           tests; test/run.ts runs them all (npm test): unit, parity (new vs old on the golden cases), compat (old workpapers)
  test/golden/             snapshots of every workbook the tool writes (20+ scenarios): a refactor must not change one
  test/e2e/                Playwright on the built page (app.spec.ts classic page, shell.spec.ts the case shell, s1.spec.ts spike)
  test/workpapers/vX.YY/   workpapers each release actually wrote; compat.test.ts opens them with the current build (add a folder per release)
  test/fixtures/, test/cases/   synthetic inputs; real-file cases with case.json + expected.json (see test/cases/README.md)
  scripts/                 manual tools: e2e.ts, itc.ts, gen.ts, anonymise.ts, flow_recalc.py, lint-ratchet.ts
workbook/
  build_workbook.py        generates GST_Annual_Return_Workbook.xlsx (openpyxl) into loader/template, rowmap.json/paths.json into the engine
  build_itc_template.py    generates ITC_Recon_Template.xlsx into loader/template
  masters.json             HSN / UQC / rate masters extracted from GSTN offline tool v2.2
```
Older sections below name files by their old paths (`src/recon.ts`, `src/flow/...`); the table above is where things are now.

## Case model (the redesign, v0.21)
Open the new shell with `?ui=case`. One **Case** = one client + one financial year, saved as `<GSTIN>_<FY>_Case.xlsx`: a cover sheet plus hidden
`_JJCase` (the case) and optionally `_JJFiles` (the source files zipped). Old workpapers (Input Reco, Revenue reco, GST flow) open and are
converted. Every choice the person makes is a **decision** (`case/types.ts`): section, kind, key, value, who, when; undo adds a line, nothing is
erased; the last decision for an item wins. `case/decisions.ts` turns them into what the engines take. Decision kinds and where each came from:
`docs/architecture/case-decisions.md`. A **section** (`case/section.ts`) is files in, decisions in, a result out (`derive`, pure), with a status,
summary, exceptions and items; Purchases, Sales, GST ledgers and Annual return are sections. The generic screen is `app/section-view.ts`.
Controls that record a decision carry `data-dec`; the shell wires them (`wireDecisions`). New work follows the same pattern: a decision kind, a pure
panel (`panels.ts`), a parity test against the old tool's golden snapshot, a browser test in `test/e2e/shell.spec.ts`.
Decisions on this: no 400-line file limit; the filing branch moves onto the case model when filing resumes; no Web Worker until a client is slow;
a ledger line is identified by its date, voucher, account, party and amounts, never its row. Decision records: `docs/adr/`.

## Working on it
From `loader/`: `npm ci` once, then
- `npm run check` before every PR: formatting, type check, all tests, build. GitHub runs the same check on each pull request (.github/workflows/ci.yml) and attaches the built HTML to the run.
- `npm test` tests only; `npm run test:update` after an intended change to a real-file case's results (then read the expected.json diff).
- `npm run format` tidies the code (Prettier); `npm run build` produces `dist/index.html`.
- Workbook template change: `python3 workbook/build_workbook.py` (or build_itc_template.py) from anywhere; it writes straight into loader/template and loader/src.
- Release: the built HTML is not committed. Run the Release workflow from the Actions tab with a version (e.g. `v0.10`), or push that tag; .github/workflows/release.yml publishes a GitHub Release with GST_Reco_Loader_<tag>.html. Copies for Tobin also go to the project files (releases/).

## Release channel
- `main` is the working branch. A push to `main` runs the Check workflow only; it does not publish anything on GitHub Pages.
- A release tag (`v*`, e.g. `v0.21`) is what clients use. Pushing the tag runs both Release (GitHub Release with the HTML) and Deploy to Pages (https://tobinjames.github.io/gst-reco-tool/).
- To release: finish the checklist under "Old workpapers keep working", then `git tag v0.21 && git push origin v0.21`. To republish an existing tag, Actions > Deploy to Pages > Run workflow and type the tag.
- Cloudflare Pages (project `gst-reco-tool`) also builds the repo; its production and preview rules are set in the Cloudflare dashboard, not in the repo. See the manual settings in the WP0 pull request.

## Help & guide (v0.16)
`loader/src/help.ts` is the in-app manual: a **Help & guide** button in the top bar (and a "How this tab works" link under each tab's title) opens a full-page view with a side menu: start here, shared steps, one section per tab (matching logic, reasons, workbook), matching settings, saving and reusing a workpaper, getting the files, FAQ. Deep links: `#help/h-itc`, `h-flow`, `h-rev`, `h-annual`, `h-settings`, `h-wp`, `h-files`. The export steps are rendered from `flow/guide.ts` and `revenue/guide.ts`, and the reasons table from `revenue/engine.ts`, the presets from `recon.ts`: when logic or menu paths change, update the prose in help.ts too.

## Wizard UI (v0.18)

The page is a step-by-step wizard (`loader/src/wizard.ts`), the old stacked page is still available with `?ui=classic`. Each tab is a list of steps in `STEPS`; a step shows some of the existing cards (hidden with `.offstep`, card ids must stay in sync with `STEPS`) and, for results with several views, `sub` cards as sub-tabs. Next is disabled until `missing(ctx)` is null (plain-language reason shown). Features: start screen ("What do you want to do?" + last client), per-tab file checklist (`NEEDS`), "Try with demo files" (`src/demo.ts`, files in `src/demo/`, made-up company), "Add files" button on every step and drop anywhere, saved workpaper jumps to the Review/Results step, per-step notes (browser + workpaper keys `jjnote:`; written to the Instructions sheet of the Revenue and Flow workbooks under "Notes by the preparer", not yet to the Input Reco / Annual workbooks), warning on closing with unsaved work, sticky table headers. v0.19 adds a status strip (ok / check / needs attention) on the Results step (`summary()` of Review, FlowTab, RevenueTab), a search box over every long table without its own filter (`src/tablesearch.ts`) and plain "what to do" wording for file and column errors (notes in `build.ts`, throws in `books.ts`, `portal.ts`, `gen9.ts`). Engine messages deeper in the engines are still technical. Dark mode was declined.

## UI (v0.8)
The loader page was restyled (rounded cards, step badges, sticky top bar, mode cards with icons) keeping #2C388E and Onest. The top bar carries the firm logo (loader/src/brand/logo-blue.svg, inlined into index.html; black and white versions alongside); the favicon is the logo's ampersand mark. Step 2 has a "Where do I get these files?" guide (tabs: GST portal, Tally Prime, Zoho Books, other software) in loader/index.html; menu paths are as of Nov 2026, so recheck them when the portal or software changes.

## UI (v0.9)
Top-level tabs (Input Reco, Annual return, GST ledger flow) replace the mode cards. Add files and Confirm client & year are shared; the other cards carry `data-tabs` and are hidden on other tabs, and step numbers are renumbered per tab (sub-steps 1b / 1c). The last tab is remembered in the browser.

## GST ledger flow (v0.9, agreed with Tobin)
- Single GSTIN, one FY with a month filter (From / To). Portal entries count by **return period** (liability register: the period in the ARN; credit / cash ledger: the return the entry belongs to), books by voucher date unless the user moves a line to another return period.
- Books accounts: GST-looking ledgers are picked by name (rate-wise ledgers like Output CGST 9% add up under their head; value ledgers like "IGST Sales 12%" are not GST accounts); the user confirms the type and head of each. Non-accounting vouchers (orders, delivery / receipt notes, memorandum) are left out.
- Balances: single-ledger exports and the portal's Opening Balance rows give balances; GL dumps don't, so the user enters openings (and closings to check against the trial balance). Entered balances go to the Audit sheet.
- Three statements: Flow as per books, Flow as per portal, Difference (with the unexplained part per row).
- Reconciliation (redesigned after Tobin's review of a real client, Nov 2026; row-level "reconciling items" were not actionable). Five steps, same on screen (card 7) and in Excel:
  1. Set-up checks (src/flow/year.ts): missing portal ledgers, books accounts with no opening where the portal has one, lines not placed in a flow row, ledger coverage gaps, no 2B loaded.
  2. Year comparison (year.ts `yearRecon`): one line per movement (ITC net of reversals, set-off, output tax net of credit notes, RCM, tax paid by ITC / cash, deposits, fees), books vs portal for the year, the year-end cut-off (engine 'After the period' items) and the rest "to look at", with a month drill-down and running difference; Show lines opens the books / portal lines of a month, with Change + remark.
  3. ITC three ways (src/flow/itc3.ts `itcThreeWay`): books invoices are built from the purchase vouchers in the GL dump (ITC-availed lines grouped by voucher, supplier = the party line, invoice no. = Tally reference or voucher no.) and matched to GSTR-2B with reconPurchases (src/recon.ts), giving a bridge books → 2B (entries without invoice, not in 2B, 2B only, value differences); 2B → 3B is month by month against the credit ledger. A purchase register, when loaded, is only a cross-check of the total.
  4. Suggested journals (year.ts JGROUPS): set-off, cash payments / fees, deposits / refunds, ITC refund, dated the period end, balancing to Suspense / Bank where the books have no other side. Not posted anywhere.
  5. Closing statement: closing as per books + journals = adjusted, less each remaining line (opening difference, cut-off, ITC / output tax differences, head split), = closing as per portal, with a nil check.
- Reasons are worked out from the entries, never typed: opening, netted on portal (reversals / RCM / credit notes), tax head (incl. cross-utilisation), timing (month to month), after the period, fee booked to tax, then unexplained. The user can change only the records behind a reason (flow row within the allowed rows for the account type, tax head, return period) with a required remark; changes are logged to Audit and kept in the browser per GSTIN + FY. Lines no rule can place go to "Not mapped" for the user to pick a row.
- Cross-checks: cash ledger vs liability paid in cash, credit ledger vs liability paid by ITC, credit ledger vs GSTR-3B 4C and liability register vs 3B 6.1 (when 3B PDFs are loaded); plus coverage and start-date warnings.
- Workbook: Read Me, Setup_Checks, Year_Compare, ITC_3way, ITC_Invoices, Journals, Closing, Flow_Books, Flow_Portal, Flow_Difference, Cross_Checks, Month_wise, Books_Lines, Portal_Lines, Balances, Audit. Year_Compare and the flow sheets are SUMIFS over Books_Lines / Portal_Lines / Balances; Closing links to the flow sheets and Journals. Tested by `npx tsx test/flow.ts` (planted differences, journals, closing, 3-way ITC on the demo 2B) and `python3 test/flow_recalc.py <workbook>` (0 mismatches over 2,658 formulas).
- **Links (Dec 2026, src/flow/links.ts)**: every books and portal line gets a link derived from its bucket (`linkOfBucket`: sales, rcm, itc, reversal, setoff, payment, refund, deposit, fee, internal, unclassified), nothing stored in workpapers. `buildLinks(result, inputs, {itc, g1, salesReg, purReg})` adds invoice links: books ITC lines to the 2B invoice (itc3 `entryStatus`, now with invoice nos., tax and a purchase-register check), books sales vouchers to the GSTR-1 invoice (invoice no. + tax) and sales register; portal lines to the month x head total of GSTR-2B (credit) / GSTR-1 (liability); reversals books vs credit ledger. Tie-out rows by month and head feed the Tie-out tab and the Link_TieOut sheet (Books/Portal are SUMIFS over the new last columns of Books_Lines Y-AD and Portal_Lines V-AA). Differences only inform (status strip). Test: test/flow-links.test.ts; flow_recalc 0 mismatches. Not done: ITC reversal lines are not linked per line to the Input Reco Reversals sheet (month total only); GSTR-1 amendments are matched by invoice no. only.
- Real client samples were used only locally and are not in the repo.

## Revenue reco (v0.11, agreed with Tobin 21 Nov 2026)
- Books source: the sales register (mapped under "Map register columns") when there is one; only without it, a day book / GL dump /
  detailed ledgers (flow/books.ts reader). Revenue ledgers are suggested by name (sales, other income; interest, dividends, forex =
  "not a supply"); the user sets each ledger's class (taxable, export, exempt, non-GST, not a supply, not revenue = ignore). Invoices are
  one per voucher and class, tax from the Output GST lines of the voucher. GL dumps carry no GSTIN, so taxable invoices not found in
  GSTR-1 B2B / B2CL are taken as B2C of their month. If both are loaded, the GL dump is only a control total.
- Customer names (step 3b, src/revenue/customers.ts, as Input Reco does for suppliers): GSTR-1 JSON has the customer GSTIN but no
  name, so names are learnt from the books (entries carrying the GSTIN, and invoices whose number is in GSTR-1 under one GSTIN).
  Exact names are applied automatically; approximate names (nameScore) and invoice-no. hits are suggested; the user can pick any GSTR-1
  customer by hand or mark a customer unregistered (B2C). Confirmed names are kept in the browser per client GSTIN.
- Customer list (kind 'Customer list', parseCustomerList): any sheet with a name column and a GSTIN column and no invoice /
  voucher / tax columns (Tally List of Accounts, Zoho Export Customers). A name with one GSTIN on the list is applied before the
  learnt names, also for customers missing from GSTR-1 (they then show as not reported, not as B2C). The user's choices still win.
- Matching is recon.ts reconSales(); B2CS, Table 8 and e-commerce 9(5) rows have no invoices and are compared by month (B2CS: books
  B2C entries carry a "B2CS month", default their invoice month, which the user can change or clear).
- Books by invoice date, GSTR-1 / 3B by return period. Shifts between months of the same year are not reconciling items (Tobin): they
  cancel out in the year statement and show only in the month views.
- Every item has a tool's reason; the user may pick another reason (one entry, or bulk on filtered / selected entries: customer, type,
  month, date, reason, search) and a remark; "Not a supply" takes an entry out of turnover (above the line). The statement groups by the
  reason used, so books + reasons = GSTR-1 by construction; "Difference not explained" is the residual (nil unless excluded entries are
  also in GSTR-1). GSTR-1 → 3B: RCM supplies, advances (4F), months with no 3B, then per 3B table (3.1(a) incl. advances, (b), (c), (e),
  3.1.1(ii)).
- Workbook Revenue_Reco_<GSTIN>_<FY>.xlsx: Read Me, Dashboard, Books_to_GSTR1, GSTR1_to_3B, Month_wise, B2C_Month, Month_3B, Rev_Items
  (yellow columns Your reason / B2CS month / Remark with drop-downs; "Reason used" is a formula), G1_Rows, 3B_Rows, Books_Lines, Ledgers,
  Audit, Lists. Statements are SUMIFS over Rev_Items / G1_Rows / 3B_Rows, so reasons changed in Excel move the statement. Dropping the
  saved workbook with the same files reads the yellow columns back (by Id). Decisions are also kept in the browser per GSTIN + FY.
- Tests: test/revenue.test.ts on test/fixtures/revenue (make_revenue_fixtures.py: nine planted differences, register and GL routes);
  `python3 scripts/flow_recalc.py <workbook>` works for this workbook too (1,020 formulas, 0 mismatches on the demo).
- Not done: GSTR-1A, e-invoice / e-way bill data (agreed to leave out), multi-GSTIN, 3B JSON (PDFs only), HSN-wise comparison.

## Matching settings (v0.12, asked by Tobin 21 Nov 2026)
- Every tab has a "Matching settings" step (src/settings.ts, card #setcard) after Confirm client & year and before any matching.
  Tab order is now Input Reco, GST ledger flow, Revenue reco, Annual return (last). Settings are kept in the browser per tab
  (`jjset:<tab>`; the old shared `jjmatch` seeds Input Reco and Annual return), each section shows an "In use" line, and the
  same lines (`describe()`) go into the Read Me of the flow and revenue workbooks (Recon sheets keep describeMatch in G3).
- Input Reco / Annual return: the invoice rules, presets, tolerance ₹ / %, date window, amounts compared (moved out of Review
  matches, which now only says what it matched with) and the supplier-name similarity for suggestions.
- GST ledger flow: equal-within ₹ (engine TOL), which rules may explain a difference (netted on portal, tax head, timing,
  after the period, fee booked to tax; Inputs.opts.rules), timing windows (same entry up to 3 months, month totals up to 2),
  and the invoice rules for ITC three ways (itcThreeWay match). The structural "compared in total" head item always runs.
- Revenue reco: the invoice rules (no supplier totals) and how a books customer without a GSTIN gets one, in this order:
  your choice, customer list, same name in books (bookKeys: names that carry the GSTIN on other entries), invoice no. AND
  amount agreeing with GSTR-1 documents of exactly one GSTIN (applied without asking, or suggested only; minimum invoices).
  resolveCustomers() returns the GSTIN and basis per name; step 4b lists mapped customers with the basis and the agreeing
  invoices, "not right? choose" stores '?' (no automatic mapping); the Customer_Map sheet carries the same. A number that agrees
  with a different amount is shown but never maps.

## Fixes from the independent review (v0.13, 21 Nov 2026)
Review: project files reviews/GST_Reco_Tool_Review_v0.12.md. Tested by test/review.test.ts.
- **2B amendments** (GSTN GSTR-2B FAQ 8: amendment tables carry the full revised values, only the summary is the difference):
  process2b() handles files in period order and links B2BA/ECOMA by `oinum`, CDNRA by `ontnum`, re-sent bills of entry
  (`isamd` Y) by BOE no. The original (or an earlier amendment) gets key '' and column S "Superseded by ..."
  (`isSuperseded()`), so 8A, Input Reco and ITC three ways count the latest version only. An amendment whose original is
  not loaded is not counted (warning: load the original month's 2B).
- **Purchase debit notes / returns / vendor credits** stay negative in Books_Purchase (new mapping field Document type;
  a negative row is a return too). Purchase and 2B documents carry `cls` 'N' for notes, so a note is never paired with the
  invoice of the same number (ids get `|CN`).
- **A return loaded twice**: a GSTR-1 or 2B file of a period already loaded whose entries are at least half the same is left
  out with an error message; parts of a large return (different documents) are still added up.
- **CSV**: numbers with leading zeros stay text (invoice no. 000123). Register dates written as text are checked as a column:
  month/day/year only when a second part is above 12 and no first part is (shown on the mapping preview).
- **Speed**: pair() looks candidates up in indexes (by GSTIN, digits, last 4 characters / tail digits, number) instead of
  scanning every 2B document; supplier totals and hints use groups. 50,000 documents a side: 19 s → under 1 s (Node).
- **Progress bar** (src/progress.ts, `step()` / `withProgress()`): reading files (file i of n), working out the tabs
  (once after the last file, not after each one), and every workbook build. step() waits for a paint, and does nothing in Node.

## Saved workpapers bring everything back (v0.14, asked by Tobin 21 Nov 2026)
Tobin: the second time, the saved workpaper alone should be enough; returns and portal ledgers never change, only the
books files (sales / purchase register, GL dump, customer list) may be replaced.
- Every workbook the tool writes (ITC recon, GSTR-9, flow, revenue) gets two hidden sheets (src/state.ts `addStateSheets`):
  `_JJState` = JSON of the settings and choices (store keys: `jjset:<tab>` as in use, register mappings `jjmap:*` and
  register defaults `jjmapd:*` (not the claim year), this client's supplier names `jjalias` (names in its purchase register,
  else GSTINs in its 2B), flow `jjflow:acc:<gstin>` / `jjflow:<gstin>:<fy>`, revenue `jjrev:<gstin>:<fy>` / `jjrev:cls:` /
  `jjrev:cust:`), plus GSTIN, FY, legal name; `_JJFiles` = a zip (base64) of every source file in use (`InFile.raw`, the bytes
  as dropped; workbooks are never included). Both are split over A2, A3... (32,000 characters a cell) and survive a re-save
  (tested with LibreOffice in test/state.test.ts). A rebuild from a dropped workpaper replaces the two sheets.
- Dropping a workpaper (classify reads `_JJState`; the flow workbook is now recognised as 'Flow workbook'): `applyState`
  writes the keys to the browser (settings and per-entry choices: the workpaper wins; name → choice maps are merged), the
  source files are classified again and listed with "from the workpaper", the page switches to the workpaper's tab, and
  Matching settings shows "Restored from ..." with what came back and "Keep my earlier settings instead" (`undoState`).
  Revenue: the yellow columns of Rev_Items are still read back after the saved state, so edits made in Excel win.
- A Register / Books ledger / Customer list dropped with (or after) the workpaper replaces the workpaper's copy of the same
  thing (register: same purchases / sales kind; books: the same dump format or the same single ledger). Returns and portal
  ledgers are never replaced (an identical file is skipped as before; a second copy of a period is caught by the v0.13 check).
- Annual / Input Reco: the register restored from the workpaper rebuilds Books_Purchase / Books_Sales, as dropping the register
  again did before; lines corrected by hand in those sheets are replaced (remove the register from the file list to keep them).
- The browser store keeps values in memory when localStorage is blocked, so a restore also works in a private window.

## Workpaper format and annual return from workpapers (v0.15, asked by Tobin 21 Nov 2026)
- Every workpaper (ITC, Revenue reco, GST ledger flow, GSTR-9/9C) is Aptos, opens on an **Index** (cover, contents with links, how to read, colour key, Prepared/Reviewed sign-off), has one **Instructions** sheet, a **Summary** sheet, and a "Back to Index" link on each sheet. Python templates: workbook/jjfront.py; TS writer: src/wpfront.ts (heading, indexSheet, instructionsSheet).
- **ITC workbook layout (B2, Dec 2026)**: the ITC workpaper has a margin column A and a heading block on every sheet (banner on row 2, client line, title), so tables start in column B: Recon_Purchases header row 18 / invoices from row 19, Recon_Suppliers, Books_Purchase and Month_wise header row 7 / data from row 8, Summary one row lower; RAW_2B is unchanged. Revenue reco and GST ledger flow workpapers are written in the same B2 look by `writeBook(sheets, [], 'b2')` (src/xlsxbook.ts `marginSheet`: one margin column and row, every formula reference rewritten; `readRows` detects the margin). The ITC layout is a `Layout` (`B2` / `LEGACY` in src/reconsheets.ts, `layoutOf(reader)` detects it); the Annual return workbook still uses LEGACY. A saved ITC workpaper in the original layout is still read (it is rebuilt into B2). Template: workbook/build_itc_template.py builds the old shape and workbook/jjlayout.py moves it into B2 (formulas and all). Test: test/itc-layout.test.ts.
- Formulas are meant to be read without the tool: one SUMIFS per cell. ITC/annual Recon_Purchases has helper columns AD-AK (books tax, 2B tax, claimable per head = MIN on matched rows, claimable tax, books month: src/reconsheets.ts withHelpers); flow Books_Lines W / Portal_Lines U hold the Year_Compare movement label.
- Annual return tab, recommended route: drop the saved Input Reco, Revenue reco and GST ledger flow workpapers. They bring their source files (state.ts), the Input Reco match codes/remarks carry to the annual Recon_Purchases (build.ts reconStateFor), its matching settings are copied to the annual tab, and the **Workpapers** sheet compares each workpaper's headline figures (src/annualwp.ts reads them; rows in src/wprows.json from build_workbook.py) with the GSTR-9 cells (difference + OK / Look at, counted on Summary). Direct from returns and registers still works, labelled not recommended. A flow workpaper from before v0.15 (no Summary) only gives a warning.
- Fixed: ITC / GSTR-9 workbooks saved by v0.14 opened as damaged in Excel (hidden _JJ sheets used an undeclared r: prefix). ITC file name periods are sorted.
- scripts/annual_wp.ts <folder> <out.xlsx> builds an annual workbook from saved workpapers without the browser (registers are not mapped there).

## Old workpapers keep working (standing rule, Tobin 29 Nov 2026)

"Whenever we update the tool, the old Excel prepared using the tool should keep working on the future updates." Live cases are being tested before go-live, so this is a release gate.

- `test/workpapers/vX.YY/` holds workbooks each released version really made; `test/compat.test.ts` opens all of them with the current build (recognised, settings and source files read back, ITC workbook refreshes, GSTR-9 JSON generated, Rev_Items read) and compares with `expected.json`. It also fails if there is no folder for the current `LOADER_VERSION`.
- The hidden state carries `v` (format) and `app` (tool version). To change the state layout: raise `STATE_FORMAT` and add the step to `MIGRATIONS` in `src/state.ts`; old workbooks are then upgraded when opened. A workbook from a newer tool than the one open gets a plain "open the latest version" message instead of being ignored.
- Never change a workbook's sheet or column names without keeping the old ones readable. Do not edit old fixtures to make the test pass.
- **Release checklist:** bump `LOADER_VERSION`, save the workbooks the new version makes into `test/workpapers/v<new>/`, run `npx tsx test/compat.test.ts --update`, review the diff. The filing workbook follows the same rule (schema-version migrations on open, plus its own fixtures).

## Ease-of-use round (Dec 2026, asked by Tobin)
- **File type on upload**: `guessRegKind` (src/register.ts) reads sales vs purchases from the headings (Customer / Supplier / Vendor / Bill / ITC / IRN) and the file name, and `pickRegister` returns the reason; the file list shows "Read as ... (why)" and a nudge when the open tab does not use that kind of file. Test: test/regkind.test.ts.
- **Bulk ineligible / blocked in ITC reco**: Review > Purchases has Mark ineligible, Mark blocked 17(5) and Clear for the selected books invoices. The mark is kept as `INELIG:<id>` / `BLOCKED:<id>` in the same set as the RCM marks (`Decisions.rcm`), written to the ITC status column as "Ineligible (you)" / "Blocked 17(5) (you)" and read back from it (build.ts readReconState); the claimable helper formulas (reconsheets.ts withHelpers) give 0 for any invoice whose status starts with Ineligible or Blocked.
- **Thresholds**: tolerance ₹ for invoice matching (all tabs) and "equal within ₹" (ledger flow) already existed in Matching settings. New: Annual return tab setting `wpTol` (default ₹1) = differences below it show OK on the Workpapers sheet instead of Look at; it is written to Workpapers!B4 and the status formulas read that cell (template change in build_workbook.py).
- **Reviewer notes**: Recon_Purchases / Recon_Sales (ITC and annual workbooks; last two columns after the helpers / ID) and Rev_Items (Revenue reco) have yellow "Reviewer note" and "Reviewed by / date" columns, typed in Excel and read back on refresh (build.ts readReconState `reviewer`, `UserState.rev`, `readItemsSheet`), so the preparer's Remarks and the reviewer's note stay separate. GST ledger flow has no row-level Excel input, so its remarks stay in Audit.
- **Client checklist**: top-bar button opening a page across the tabs (`src/checklist.ts`, pure `checklistHtml` / `todoOf`): still-to-do list, GSTR-1 / 2B / 3B month grid with gaps, and per tab the needed files (from `NEEDS` in wizard.ts) and the Results-step status. Wired in main.ts `openChecklist`; test/checklist.test.ts.
- **Client pack**: Client checklist > Client pack downloads one zip of the latest workpaper of each tab for the client and year (built in this session via `rememberWorkbook`, or a saved workpaper that was dropped in; src/pack.ts). No new format: every workpaper already carries its own state and source files (state.ts), and dropping a zip already classifies each file, so the pack restores every tab at once. Test: test/pack.test.ts.
- Voucher-based carry-over of line changes already exists: ledger flow (#38, `lineSig`), Revenue reco category choices are keyed by invoice no. and type.

## Key decisions (agreed with Tobin)
- No macros and no Excel 365 functions (SUMIFS/INDEX/MATCH only). The browser does the parsing, because Power Query "From PDF" isn't available to every user.
- Hosting: the single HTML on a shared drive works offline; optional Cloudflare Pages at gst.jjglobal.in behind Cloudflare Access.
- Branding: James & James design system (#2C388E, Onest on the web page, Arial in Excel). Every sheet says "Prepared by James & James LLP".
- ICAI Technical Guides followed: 7I includes 7E; 7F = 4N − 4G + 10 − 11; 9Q = Table 9 + Table 14; 12E/14S = 7J; 8B = 6B only; rule 37/37A reclaims go to 6H, other prior-year reclaims to 6A1; next-FY returns count for April–October only (filed up to 30 Nov; ICAI TG Dec 2025 FAQ 3, agreed with Tobin 21 Nov 2026), and next-FY credit notes in them are tagged 11-REVIEW.
- GSTR-9C FY 2025-26: self-certified. No Part B / DSC in the offline tool, so the JSON can be generated directly (not built yet).
- Supplier names (v0.8): books lines without GSTIN get it from 2B only by exact normalised name (automatic), by a name the user confirmed in step 2c of the Loader (approximate match: typo-tolerant tokens, bigrams, initials, invoice-no. hits; remembered in the browser, src/suppliers.ts), or by invoice no. + amount. The old automatic substring guess was removed.
- Review step (v0.8, loader step 4, src/review.ts): runs reconPreview() (build.ts) in the browser before building, for purchases vs 2B and sales vs GSTR-1. Matching options (MatchOptions in recon.ts: rules on/off, tolerance Rs and %, date window, tax-only or taxable+tax; presets Strict / Standard / Lenient; Standard default has a ±3-day window) are saved in the browser and printed in G3 of Recon_Purchases / Recon_Sales. KPI tiles, Suppliers and Invoices views with filters and filtered / selected totals, manual Match selected (codes M001...), Unmatch (documents kept apart = Match code X, read back on refresh), undo list, and Download this view (.xlsx, src/xlsxmini.ts). Tests: test/match.ts.
- Matching order: manual codes, then invoice no. (punctuation ignored), digits, last digits/tail (amounts agree), GSTIN+date+amount, number+amount with GSTIN differing, supplier totals, then hints. Missing GSTIN is taken from 2B by supplier name or by invoice no. + amount. Zero-tax lines are not compared. Tolerance ₹1.

## Open items / next steps
1. **Multi-column mapping** for Tally columnar registers: built in v0.8. Taxable value and each tax head (CGST/SGST/IGST/Cess) can take several columns, summed per row; columnar registers are recognised and the ledger columns pre-selected; Gross Total is checked against taxable + tax (allowing Round Off, TDS, TCS); unused amount columns are flagged. Tested only on a synthetic export (`npx tsx test/tally.ts`). **Still needed:** a real Tally columnar export (Supplier Invoice No./Date and GSTIN switched on) to confirm the header layout and ledger-name detection.
2. **ITC ledger control total** in monthly mode (Input CGST/SGST/IGST/Cess debits vs registers loaded), and a **Source** column in Recon_Purchases (which file each invoice came from), to catch journals/expenses not exported.
3. **GSTR-9C JSON** generation (structure in the GSTN 9C offline tool v2.9: gstr9cdata → audited_data → table5..table16, add_liab) and a trial-balance mapping for 9C Tables 5/12/14.
4. Not yet tested on real files: portal auto-drafted GSTR-9 JSON, GSTR-1 with B2B/CDNR/amendments, 2B with CDNR/IMPG, quarterly (QRMP) 3B PDF, an Excel-saved workbook in the JSON step, and a real upload to the portal (check for "Processed with Error").
5. GST ledger flow: try on a full year of real files (credit and cash ledgers downloaded from 1 April to after the March return), more than one GSTIN, refunds (RFD) and DRC-03 payments; Zoho single-account exports.
6. **GSTN format checks** (20 Nov 2026, developer.gst.gov.in samples): GSTR-1 v5.0 (advances split B2B/B2C), 2B v4.5 (SEZ imports nested, ISDC, ECOM) now read; GSTR-9 save v4.0 has the same fields as gen9.ts. Not read yet, flagged as warnings: 2B ITC reversal (itcrev, IMS), GSTR-1 Table 15 (ecom/ecoma, e-commerce operators) and 14A amendments (supecoa). To refresh the samples see test/fixtures/gstn/README.md.
7. Optional: put the HTML on hosting; add the logo PNG to the Read Me / Summary sheets.

8. **The redesign (case shell, `?ui=case`)** is built and unmerged-by-default for users: the classic page is still the default. Not yet in the shell:
   reviewer notes printed in the
   Rev_Items sheet (notes exist on the Review & export screen but are not written to workbooks); the remembered client folder (needs a manual test of the
   real file pickers, see `docs/architecture/s1-spike.md`); the filing branch (`feature/filing`) is not on the case model yet. **A10** (make the case
   shell the default and remove the classic page and its per-tab storage keys) waits for a full month of real use; **WP13** (dead code, once the
   classic page goes) comes after it. `docs/refactor/` and `docs/architecture/target-structure.md` live on branch `claude/project-thread-uxidgn`.

## Purchases screen redesign (case shell, Dec 2026, asked by Tobin)

Built in packages P0-P7 (PRs #122-#129, stacked, unmerged until Tobin says). Case shell only; the classic page is untouched.

- **Design system**: the "Workpaper App" design system (tokens, `wp-*` components, Inter, comfortable/compact density, large text) in `src/app/shell/wp.ts`; the old `cs-*` classes are restyled, ids unchanged. Amounts follow its rules in `src/lib/amount.ts` (Indian grouping, brackets, en dash for zero). Display settings are on Set-up (`src/app/shell/prefs.ts`).
- **Match settings** (`src/app/matching.ts`, `purchases/matchui.ts`): `setup.matching.itc` holds the full options (rules, tolerance, days, compare), supplier-name similarity and vendor-name keywords. `matchSettings(c, tab)` resolves the three stored shapes (old workpaper Settings, the first shell's `{preset}`, new). Before this, the preset never reached the engine. Shown on Set-up and on the Purchases "Match settings" tab; `annual` (Sales and Annual) reads through the same function.
- **Data & mapping tab** (`purchases/mapping.ts`, `engine/parse/regrows.ts` `registerPreview`/`RegSetup`): sheet, heading row, column per field (multi-column fields summed), ITC type/status defaults. Stored in `setup.mapping` by the register's signature (kind + heading texts). GSTR-2B is read-only (portal JSON has fixed fields). Not ported: Zoho Bills prefill (the new shell never had it).
- **No purchase register** (`purchases/ledger.ts`, `engine/parse/chart.ts`): source is chosen on Data & mapping (default follows the files). The ledger route reuses `purchasesFromGl`; a chart of accounts (slot `chart-of-accounts`) is mapped like a register (account, category, GSTIN); each category is mapped once to a role (decision `category-role`), accounts can be changed (`ledger-role`), vouchers included/left out (`voucher`). All recorded as decisions, not browser storage. Limits stated on screen: invoice no. only if the export has a reference, voucher date, no rate/HSN.
- **Summary tab** (`engine/purchases/summary.ts`): totals of books and 2B before matching, by supplier and (ledger route) by ledger account.
- **Tabs and bulk**: `SectionDef.tabs/tabPanel/filters`; Purchases has Overview, Summary, Suppliers, Invoices, Data & mapping, Match settings. Rows are ticked (shift-click selects a range) and one action applies to all (`bulkDecide` in `case/commands.ts`: one decision per item, each with its own undo). Invoice filters in `purchases/filters.ts`; Suppliers tab in `purchases/suppliers-tab.ts`.
- **Known limits**: the other sections still show one page; the Annual return does not read `setup.mapping`; the tab choice and filters are not saved in the case; "Select all that match" is capped at 5000 rows.

## Ignore a file in a tab (v0.21)
Every file row has "ignore in this tab" (Input Reco, GST ledger flow, Revenue reco; not Annual return). The file stays loaded; `activeFiles(tab)` in main.ts leaves it out of that tab only. The names are kept in store key `jjign:<tab>` (listed in `tabKeys`, so it is saved in that tab's workpaper and restored; older workpapers simply have none). Zoho Bills / Expenses files are always read as purchase registers (`initReg`, `pickRegister`).

File type choice (v0.21): each Excel / CSV file row has a type select (Sales register, Purchase register, GL dump / day book / ledger, Customer list, Portal ledger). `convertFile` (build.ts) re-reads the file as the chosen type in place and says why when it does not fit. The choice is kept per file name in store key `jjftype`, saved in every workpaper (merged on restore) and applied again when the files load; a confirmed register type is no longer forced to purchases on the Input Reco tab.

## GSTR-9 category on ITC items (Dec 2026)
`loader/src/gstr9cat.ts` (+ `gstr9cat.json`, shared with `workbook/itc_gstr9.py`): nature (Table 6 row) and treatment per Recon_Purchases row, independent of the 2B status. Defaults from register columns, 2B section, GSTIN, SAC and vendor-name keywords (Settings `kw`); user choices = cells AO/AP differing from the suggestion in AQ/AR (read back by `readReconState`, `Decisions.cat`). ITC workbook sheets GSTR9_Bridge (classification vs 3B Table 4 by line / head / month), RAW_3B, hidden Lists. Annual return writes each document's category into Books_Purchase E:G (build.ts). Annual's own Recon_Purchases has no category columns.
Reversals not tied to an invoice: ITC workbook sheets Reversals (lines by month and rule) and Rule42 (monthly rule 42(1) by head, annual true-up); they feed GSTR9_Bridge 4B and, via `loader/src/reversals.ts`, the annual Books_Purchase as Supply Type REVERSAL lines (Map gives them no Table 6 key, only Table 7 / 12). The annual workbook template has the REVERSAL type; the Rule42 reversal is read from stored (cached) values, so the ITC workpaper must be saved in Excel.

Reversals card and Rule42 autofill (Dec 2026): `loader/src/reversalsui.ts` is the "Reversals of ITC" step on the ITC tab; its lines go in `ReconExtra.reversals` and `buildItc` rewrites the Reversals sheet rows 8-107 (undefined = sheet untouched; the card loads the dropped-in workbook's lines first). Rule42 section A takes exempt/total turnover from RAW_3B 3.1(a)(b)(c)(e) and table B takes T from RAW_3B 4A*, each with a selector (C6 turnover: GSTR-3B/Mine, F6 T: Invoices/GSTR-3B); a month with no GSTR-3B falls back to the typed turnover or the invoices.

## ITC summary vs 3B, correct position (Dec 2026, Tobin)
Sheet `ITC_Summary` (workbook/itc_gstr9.py `build_summary`, B2 layout, month rows from 42, C6 head shown, C7 interest rate, C8 interest runs up to; the loader keeps what the user set and writes month labels, `SUMMARY_MONTH_ROW` in build.ts): A credit taken per invoices (claim month, Recon_Purchases AV) vs GSTR-3B 4A, 3B credit with no invoice, not allowable, allowable; B reversed in books (treatment, Reversals sheet, Rule42) vs 4B, should be reversed (books + short reversal), interest u/s 50 estimate; C net ITC three ways; D the same by month for the chosen head. New Recon_Purchases columns (B2 letters) BA Correct position (yours, drop-down from Lists K), BB suggested, BC taken in 4A (Lists I), BD 4B line of a reversal made as classified, BE 4B line of the short reversal (position not allowable, credit taken, not reversed), BF interest estimate (rate/date from ITC_Summary C7/C8). Positions: `positions` in gstr9cat.json (label, excl, 4B line, note). Suggestion in `defaultCategory`: from treatment (blocked / ineligible availed), invoice not in 2B (`CatFacts.no2b`, only regular suppliers); 180-day and time-barred are set by the user (no payment dates). A choice = BA differing from BB (`readReconState`, `CatChoice.position`; only read when the header says "Correct position", so older workpapers load with suggestions). Compare invoices: Correct position drop-down in the category bar, "Should be reversed" filter. GSTR-9 / Annual never read the position (treatment still means what was actually taken and reversed). Not built: an in-tool summary card (the sheet is the summary), interest per head, rule 37 from payments. Test: test/itcsummary.test.ts; formulas were checked by recalculating in LibreOffice.

## ICAI Technical Guide on GSTR-9, November 2026 edition (FY 2025-26), Dec 2026
Audit vs the guide (project files reviews/GSTR9_vs_ICAI_Nov2026_guide.md) and fixes:
- Books_Purchase key (col S) for claimed FY = next FY: B2B / SEZ services -> `8C`, IMPG / IMPG-SEZ -> `8H1`, RCM / ISD / import of services -> `13`; `Reclaimed-Other` -> `13`; `Reclaimed-Rule37/37A` -> none. Table 13 books = 8C + 8H1 + 13 + ITC Status `Reversed-Other, reclaimed next FY` (source `BPS`, by status; that status also gives Table 6 + 7H). ITC workbook: treatment "Claimed in next FY" has key `13*` (8C / 8H1 / 13 by nature, `nextFyKey` in gstr9cat.ts and the Recon_Purchases formula); new treatment "Reversed - other, reclaimed in next FY".
- Next-FY GSTR-3B April-October: annual keeps only Table 4 as RAW_3B keys `NY4A1`..`NY4D2` (warned when filed after 30 Nov); Checks compares Table 13 with NY 4A and Table 12 with NY 4B (ceilings, not figures).
- Basic C15 = preceding-FY aggregate turnover; Checks counts Table 17 HSN codes shorter than 6 (above Rs 5 Cr) / 4 digits.
- 8A note on IMS credit notes, 6J note on earlier-year reversals, 17(5)(d) vendor keywords (construction, builder, civil works, interiors), help text on due date / optional tables (Notification 05/2026-CT).
- Help: new section "GSTR-9 explained (FY 2025-26)" (`loader/src/gstr9help.ts`, deep link `#help/h-gstr9`), plain-language table-by-table guide from the Nov 2026 ICAI guide; update it when a new edition comes out.

## ICAI Technical Guide on GSTR-9C, November 2026 edition (Dec 2026)
Audit in project files reviews/GSTR9C_vs_ICAI_Nov2026_guide.md. GSTR-9C sheet: 7B-7D1 from Books_Sales by Supply Type (net of CN, this-FY dates or blank; GSTR-9 5A-5F when Books_Sales is empty) with Checks against GSTR-9; 7F subtracts 4G1; notes on 12B, 12F, 9K1, Part V (cash only); Table 17 late-fee estimate (keys 17DUE/17D9/17D9C/17AT/17F9/17F9C); Checks for 6A1 in 12F and Table 14 col 3 vs 12A. Tobin (6 Dec 2026): a GSTR-9C JSON is not needed; the instruction text no longer promises one.

## Portal Table 8A cross-check (Dec 2026)
GSTN's Get 8A Details API v4.0 (Jul 2026) adds `itcDtls` (ITC the portal counts) to every document. Dropping that JSON on the Annual return tab (kind `GSTR-9 8A (portal)`, `src/check8a.ts`) fills sheet `Check_8A` in the annual workbook: portal vs tool (RAW_2B rows keyed 8A / 8A+8C) per document, status Matches / Differs / Only in portal 8A / Only in tool 8A, with a count on the Checks sheet. Credit notes compare by absolute value (portal sign convention unverified). Schema review: the GSTR-9 Save v4.0 JSON equals v3.0 and gen9.ts matches it; Get Details v4.0 adds invalid-HSN flag, uqc/qty/desc on Table 17. Test: test/check8a.test.ts.

## Compare sales in the Annual return tab (Dec 2026)
Step "Compare sales" (wizard `sales`) shows the Revenue reco cards `rv-b2c`, `rv-items`, `rv-catsum` (data-tabs `revenue annual`) driven by the one `RevenueTab` instance (`active` on both tabs; files / register / match settings of the annual tab, customer rules of Revenue reco; user choices are the shared `jjrev:` store of the client and year). `RevenueTab.compareRows()` gives the rows; `buildWorkbook` writes them to sheet `Revenue_Compare` (template: data_sheet in build_workbook.py; values only, nothing reads it back and no GSTR-9 cell uses it; older workbooks without the sheet are untouched). Test: test/revcompare.test.ts. ITC in the Annual tab already uses the same `Review` component as Input Reco (Compare invoices); the Reversals card is Input Reco only (annual takes reversals from the Input Reco workpaper).
Reversals in the Annual tab (Dec 2026, Tobin): the Reversals of ITC card (`revcard`, data-tabs `itc annual`) is also on the Annual Compare invoices step. A loaded Input Reco workpaper wins (card shows its line count, read-only; build reads Reversals + Rule42 as before); with none, the lines typed there are written as REVERSAL lines of Books_Purchase (`extra.reversals`, build.ts; only written when the purchase reconciliation runs). The card was missing from the Input Reco wizard step list too; added. Test: test/gstr9cat.test.ts.

## GSTR-9 summary dashboard (Dec 2026, Tobin)
`loader/src/dash9.ts` + `loader/src/miniformula.ts`: a summary (tabs Overview / Revenue Tables 4-5 / ITC Tables 6-8 / All issues) shown (a) right after the annual workbook is built (Download step), and (b) above the JSON on the Annual step "Summary & JSON" when the saved workbook is dropped. It reads the workbook's To-be-Filed and source columns (Portal E:I, Returns J:N, Books O:S, To be filed Y:AC, rows from rowmap.json) and the Checks sheet (Check = fix, Review = explain; warnings only, nothing blocks the JSON). A source column shows only where the workbook has a figure for it. Cached values are used when Excel has saved the file; otherwise `miniformula.ts` works the figures out from the workbook's own formulas (SUMIFS, IF, IFERROR, INDEX/MATCH, AND/OR, N, LEFT/RIGHT, VALUE, DATE, ABS, MIN/MAX/ROUND/SUM, COUNTIF/SUMIF plain criteria, defined names via `Reader.names`); anything else (e.g. SUMPRODUCT) is left out and counted as "could not be worked out here". Unsaved = starting position before the user's Adjustments / Basis changes. Not written into the workbook; no format change. Mockup: project files mockups/GSTR9_summary_dashboard_mockup.html. Tests: test/dash9.test.ts. Not covered: Input Reco's "To classify" count (annual Recon_Purchases has no category columns).

## Unregistered (URD) supplier tag in Input Reco (Dec 2026)
Suppliers view of the Review component (ITC tabs; `Review.markUrd`) has tick boxes and two tags: **Unregistered - RCM applies** (`URD`) and **no RCM** (`URDN`), plus Remove tag. The tag is per supplier and kept in `Decisions.rcm` as `URD:<key>` / `URDN:<key>`, key = GSTIN, and `N:<normalised name>` (`urdKeys`, `urdMarkOf` in recon.ts). `reconPurchases` leaves a tagged supplier's invoices out of the 2B comparison (status `Not compared (RCM / ISD / imports)` unchanged so template formulas still work; basis "Unregistered supplier (tagged)"; Match code URD / URDN on every row) and no GSTIN is inferred from 2B for them. `readReconState` reads the code back (old workpapers have none). GSTR-9: URD -> nature 6C (also Table 4G via the annual Map), treatment Availed, correct position Eligible (no 2B check); URDN -> treatment "No ITC taken (unregistered, no RCM)" (status `No ITC`, key blank: nothing in Table 6 / 8 / 4G; new status added to the annual template's Books_Purchase formula and Map; old workbooks unaffected). If the client did take the credit in 3B, the GSTR9_Bridge shows the difference and the user switches the supplier's treatment to "Ineligible - availed, to be reversed". Zero-tax invoices of a tagged supplier have no effect anywhere. Test: test/urd.test.ts. Not done: tagging from the Invoices view, URD tag in the Annual tab's own review (it reads the tags from a loaded Input Reco workpaper).

## Check the GL dump (Dec 2026)
`loader/src/glctl-ui.ts` is one panel, mounted on Input Reco (purchases from a GL dump) and Revenue reco (sales from a GL dump): 1 Ledgers (role of every ledger, filters, bulk change), 2 Voucher types (+ optional period), 3 Vouchers (summary by outcome and reason, drill-down, bulk decisions), 4 Reconcile (dump tax = documents created + what was left out). `loader/src/glshared.ts` builds its view model for each tab and saves the choices: `jjgl:<gstin>` (ledger roles for purchases, voucher types, per-voucher decisions, period), `jjrev:cls:<gstin>` (revenue classes) and `jjflow:acc:<gstin>` (GST account types). All three are in both tabs' workpapers and are shared, so a change on one tab changes the other. Engines: `purchasesFromGl(files, fy, master, acc, ctl)` in `glpurchases.ts` and `glDocs(..., { ctl })` in `revenue/ledgers.ts`; both return a `list` of vouchers with an outcome and reason. No choices saved = the earlier automatic rules, so old workpapers load unchanged (one deliberate change: reverse-charge purchase vouchers now get purchase type RCM, and a ledger in a fixed-asset group or named like an asset gives "Capital Goods").
URD tags per client (9 Dec 2026): the Review component is shared by the ITC and Annual tabs and resets its decisions when the tab changes, so tags set in Input Reco were lost in the Annual tab unless the ITC workpaper was loaded. Tags are now also kept in browser store `jjurd:<GSTIN>` (`urdStoreKey` in review.ts; in `tabKeys` for itc and annual, merged on restore) and added to the decisions on load; the match is re-run once when they add anything.
Suppliers view (9 Dec 2026): on purchases, suppliers whose invoices are all "Not compared" (no GST charged, RCM, imports) are listed too (status "Not compared"), so they can be tagged as unregistered; they are not counted in the totals. Before, only suppliers with at least one compared invoice showed (zero-tax unregistered suppliers were missing).

## Reviewer summary (Dec 2026, Tobin)
Plan and mockup in project files (plan doc "Plan: Reviewer summary for GSTR-9 and 9C", mockups/reviewer_summary_mockup.html). Built so far (step 1-3 of the plan): `engine/review/findings.ts` (Finding type, stable ids from the check's wording, severity Must fix / To explain / For information, tally) and `engine/review/view.ts` (the list); the dashboard tab "All issues" is now "Reviewer summary" (two verdict cards GSTR-9 / GSTR-9C, filters, Open / Explained / Accepted + remark per finding). Answers are kept in the browser per GSTIN and FY (`app/review-store.ts`, key `jjrev:<gstin>:<fy>`). Workbook sheet `Reviewer` (after Checks; one formula row per Checks line, hyperlink to the Checks row, yellow Answer / remark cells, hidden Id column made with the same hash as `hashOf`); `readDash9` reads the answers back by id and they win over the browser's. Old workbooks have no Reviewer sheet = no answers; the template version was not bumped so old workbooks get no new warning. Part 2: findings from the three prior workpapers come from the annual workbook's `Workpapers` sheet (`findingsFromWorkpapers`, rules in `engine/review/wprules.json`, which `workbook/build_workbook.py` writes together with the matching rows of the Reviewer sheet, so the app and Excel use the same rules). Rule kinds: `diff` (Workpapers status "Look at") and `nil` (the workpaper's figure should be nil). Coverage findings (`X-COV-itc/rev/flow`, for information) appear when a workpaper was not loaded. New check F-LIAB / F-LIAB-PORTAL: output tax per the flow workpaper's books ledgers and per the portal liability register (net of credit notes, Summary movement "Output tax, net of credit notes") against GSTR-3B 3.1 tax from the Revenue reco workpaper; three rows appended at the end of the Workpapers sheet (keys liab_3b, liab_books, liab_portal; existing rows did not move, so old workbooks read as before). 3B 3.1(d) reverse charge is not in the 3B figure. A workbook with no Workpapers sheet gives no workpaper or coverage findings. Part 3: new checks live on the Reviewer sheet only (ids `N-...`, not on Checks: Checks is compared with the template at JSON time, so a new Checks line would flag every older workbook). Rows are written by `workbook/build_workbook.py` (`XRULES`, row numbers in `engine/review/reviewrows.json`); columns E amount, K detail, L unit (rupees / count), M source; the app reads the evaluated rows (`Dash9.extras`). Formula checks: N-NEXTFY (Tables 10 + 11 tax), N-IMPORT (8I: 2B import IGST vs 8H + 8H1), N-9C-5A (books turnover not entered), N-9C-REASON (5R without a reason in Table 6), N-9C-LATEFEE (Table 17 estimate). Loader checks (`engine/review/extras.ts`, written in `build/annual.ts` only when GSTR-1 / 3B files were loaded in that build): N-RATE (GSTR-1 lines of the FY whose tax is not taxable x rate, or with a rate that is not a GST rate; mixed-rate lines are skipped) and N-LATE3B (3B filed after the 20th of the next month, 24th for quarterly filers; due-date extensions are not known, so it says "confirm"). Late filing of GSTR-1 is not checked: the filing date is not in the JSON. Older workbooks have no such rows, so no findings until rebuilt. Part 4 (last year's return): a filed GSTR-9 JSON of the previous FY (offline tool format; it reads as a portal GSTR-9 whose FY is the previous one) is dropped with this year's files; `annual.ts` sends it to the new sheet `PY_GSTR9` (same keys as RAW_Portal9), never to RAW_Portal9, and a lone prior-year JSON no longer counts as this year's portal JSON (main.ts default FY uses the latest GSTR-9 JSON). Reviewer checks N-PY-6A1 (this year's 6A1 tax vs last year's Table 13) and N-PY-12B (9C 12B vs last year's Table 13, which equals last year's 12C by the ICAI guide); both read "Not computed" until PY_GSTR9 has rows. A last-year 9C file is not read yet. Not built: the case shell view.

### Reviewer summary, part 5: last year's filed GSTR-9C (Dec 2026)
- New file kind `GSTR-9C (filed)` (`engine/parse/portal9c.ts`, offline JSON `gstr9cdata.audited_data`). Only Table 12 is read; rows go to `PY_GSTR9` as keys `9C-12A`..`9C-12F` when the 9C is for last year (other years are warned and ignored). A lone PY GSTR-9 or PY 9C keeps the other file's rows already on the sheet.
- `N-PY-12B` compares 12B with last year's 12C (falls back to PY Table 13 when no 9C). New `N-PY-12C-13` compares PY 12C with PY Table 13. Both live on the Reviewer sheet only (Checks is strict). `miniformula` gained `NOT`.
