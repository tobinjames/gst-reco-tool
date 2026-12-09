# Golden snapshots

The safety net for the refactor (`docs/refactor`, WP1). Each scenario runs the code the Loader page runs, on fictional data only,
and stores what came out in `snapshots/<scenario>.json`: every sheet of the workbook (one line per cell, values and formulas),
the headline summaries, and the on-screen Annual summary.

**A refactor must leave every snapshot unchanged.** A snapshot that changes is a bug in the refactor, not a file to update.

```
npm run test:golden                    compare with the snapshots (also part of npm test)
npm run test:golden -- --update        rewrite them: only when results are meant to change (separate commit, see CLAUDE.md)
npm run test:golden -- flow-demo       one scenario
```

A failure names the sheet and cell: `workbook.sheets.Rev_Items: no longer J7 | 45956` / `now J7 | 45955`.
The clock is frozen (the tool writes "built at" times) and the output is the same in any time zone.

**After a release** (new `LOADER_VERSION` and `test/workpapers/v<new>/`): the version and the integrity signature are shown as
placeholders, so a bump alone changes no snapshot. Write only the new compat scenarios, by name:
`npm run test:golden -- --update compat-v<new>-ITC_Recon_demo ...`. Never run a bare `--update` to get green: it rewrites every
snapshot that changed, including real regressions.

Annual workbook snapshots leave out cells that are still exactly as in the empty template; the template itself is the
`annual-template` scenario. (A cell the build _removed_ from the template would not show in the Annual scenarios.)

## Scenarios

| Scenario                                             | Tab                 | Data                                                                                                                                         |
| ---------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `itc-synthetic-tally`                                | Input Reco          | `test/cases/itc-synthetic-tally` (Oct 2026 GSTR-1 / 2B, Tally columnar register)                                                             |
| `itc-demo`                                           | Input Reco          | `src/app/demo/itc` (the demo company: 13 months of 2B, purchase register)                                                                        |
| `annual-synthetic`                                   | Annual return       | `test/cases/annual-synthetic`: workbook, on-screen summary, GSTR-9 JSON of the uncalculated workbook                                         |
| `flow-demo`                                          | GST ledger flow     | `src/app/demo/flow`: portal ledgers, Tally GL dump, 2B; engine items and checks, year statement, ITC three-way, links, workbook                  |
| `revenue-register-3b`                                | Revenue reco        | `test/fixtures/revenue`: sales register route with GSTR-1 and GSTR-3B                                                                        |
| `revenue-gl-customers`                               | Revenue reco        | the same company from the GL dump, ledger roles guessed, customers named from the customer list                                              |
| `revenue-demo`                                       | Revenue reco        | `src/app/demo/revenue`: register route, no GSTR-3B                                                                                               |
| `annual-template`                                    | Annual return       | the empty GSTR-9 workbook (all fixed cells, stored once)                                                                                     |
| `gstn-2b-v4.5`, `gstn-gstr1-v4.1`, `gstn-gstr1-v5.0` | Input Reco / Annual | the official GSTN sample payloads in `test/fixtures/gstn`, one at a time (they come from different GSTINs and years, so each is built alone) |
| `compat-v*-*`                                        | all                 | every old workpaper in `test/workpapers/v*`: what is read back (settings, files, reasons) and the refreshed ITC workbook                     |

Page defaults are used throughout: matching settings `DEFAULT_MATCH`, keywords `DEFAULT_KW`, automatic column mapping, no saved
decisions, no opening balances typed, `wpTol` ₹1, customers named by the default rules (`revenue/ui.ts`).

## Not covered (known gaps)

- **The screens.** `flow/ui.ts`, `revenue/ui.ts`, `main.ts` and `review.ts` build their inputs inside DOM classes; the scenarios
  rebuild those inputs from the same functions and the page defaults, so the engines, the workbook builders and the readers are
  covered but the assembly inside the screens is not. The browser smoke test (WP3) is for that.
- **The GSTR-9 upload JSON from a calculated workbook.** The build writes formulas without results; the JSON needs the workbook opened
  and saved in Excel or LibreOffice. Only the JSON of the uncalculated workbook (one "no calculated value" message) is pinned.
  The on-screen Annual summary is covered (the tool's own formula reader).
- **Choices a user makes**: manual matches, reasons and categories, ledger roles other than the guess, journal edits, reversals,
  non-default matching settings, entered balances, column mappings corrected by hand.
- **Annual return from a full year of returns** (only the one synthetic month), GSTR-3B PDFs, quarterly filers, the Annual
  route from saved workpapers.
- **Old Flow workpapers**: they carry nothing to read back (the snapshot says so); only the recognition is pinned.
- **Look of the workbooks**: styles, widths, colours and validation lists. Cell values and formulas only.
- **The zipped source files** inside saved workpapers: names and sizes only.
