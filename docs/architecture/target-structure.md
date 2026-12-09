# Target structure of the app (draft v1)

Status: draft 9 Dec 2026, companion to `docs/product/how-the-app-works.md` (what the app does). This file says how the code is organised to do it. Agreed rules here become lint and test checks, so the structure cannot drift back.

## 1. What changes structurally

| Today | Target |
| --- | --- |
| Four tabs, each with its own files, settings, steps and workbook | One **case** (GSTIN + FY) holding files, set-up, decisions; sections are views over it |
| Client choices in ~20 browser-storage key families, copied into hidden sheets of each workbook | One typed **Case** object, saved as one case file; the browser keeps only a draft and personal preferences |
| Decisions in several shapes (`Decisions.manual`, `keepApart`, `rcm` set with `INELIG:` / `BLOCKED:` / `URD:` prefixes, `cat`, flow line changes, revenue categories) | One `Decision` record type with a kind, a stable key, a value, who and when |
| Results built when the user presses Build or moves a step | Results **derived** from the case by pure functions, recomputed when inputs change, cached by input hash |
| Each tab's UI file builds its own screens with string HTML | Each section implements one **section contract**; one generic shell draws status, summary, exceptions and items |
| Annual return re-reads other tabs' saved workbooks | Annual return reads the other sections' results from the same case |
| Files dropped anywhere and their kind guessed (`detect.ts`, type pickers) | Portal files in **one upload**, identified with certainty; each books file in a **named slot** chosen by the user; read from a remembered client folder |

## 2. Layers and the dependency rule

```
app/        shell, navigation, sections' screens      ─┐
ui/         components: table, month grid, status...    │  may import everything below,
io/         files, folder access, drafts, xlsx, locks   │  never anything above
case/       Case model, commands, decisions, migrations │
engine/     parsers, matching, flow, revenue, annual    │
lib/        money, dates, FY, names, escaping          ─┘
```

- Imports go **down only**. `engine/` and `lib/` import nothing from `case/`, `io/`, `ui/` or `app/`, and never touch the DOM or browser storage, so they run unchanged in Node tests and in a later server or Frappe app.
- `case/` knows nothing about screens; `io/` knows nothing about GST.
- Enforced by an import-boundary test (the same pattern as `filing/boundary.ts`) and ESLint `import/no-restricted-paths`.

## 3. Source tree

| Path | Contents | Comes from today |
| --- | --- | --- |
| `src/lib/` | amounts, Indian number format, dates and FY maths, quarters, name normalisation, GSTIN checks, escaping | `util.ts`, `quarters.ts`, parts of `register.ts`, `suppliers.ts` |
| `src/engine/parse/` | GSTR-1, 2B, 3B PDF, portal GSTR-9, 8A, portal ledgers, registers, GL dumps, Zoho, ERPNext GL, file detection and grading | `gstr1.ts`, `gstr2b.ts`, `gstr3b.ts`, `portal9.ts`, `check8a.ts`, `flow/portal.ts`, `register.ts`, `flow/books.ts`, `zoho.ts`, `detect.ts` |
| `src/engine/rules/` | the rule catalogue as code: one entry per rule code (P1, S7, T3...) with its function, defaults and the presets; `pair()` runs the enabled entries in order and stamps each pair with its code | `recon.ts` `pair`, `MATCH_PRESETS`, `gstr9cat.ts` defaults |
| `src/engine/books/` | the ledger-dump route: account classes, entry and reconciliation categories, books dashboard, documents from vouchers | `glpurchases.ts`, `glshared.ts`, `revenue/ledgers.ts`, parts of `flow/books.ts` |
| `src/engine/purchases/` | 2B vs books matching, suppliers, URD, GSTR-9 categories, reversals, Rule 42, ITC summary vs 3B, purchases from GL | `recon.ts` (purchase half), `suppliers.ts`, `gstr9cat.ts`, `reversals.ts`, `glpurchases.ts` |
| `src/engine/sales/` | books vs GSTR-1 vs 3B, customers, B2C by month, categories, sales from GL | `revenue/engine.ts`, `revenue/customers.ts`, `revenue/ledgers.ts`, `recon.ts` (sales half) |
| `src/engine/ledgers/` | flow statements, year comparison, ITC three ways, journals, closing | `flow/engine.ts`, `flow/year.ts`, `flow/itc3.ts`, `flow/types.ts` |
| `src/engine/annual/` | GSTR-9 / 9C tables from section results, cross-checks, JSON | `build.ts` (annual), `gen9.ts`, `annualwp.ts`, `dash9.ts` logic |
| `src/case/` | `Case` type, `Decision`, commands, undo, case-file format and migrations (including import of old workpapers) | `state.ts`, store keys, `Decisions` in `build.ts` |
| `src/io/` | case-file read/write, File System Access (save in place, folder handle), IndexedDB drafts, Web Locks (one tab per case), xlsx reader/writer | `xlsx.ts`, `xlsxbook.ts`, parts of `state.ts`, `pack.ts` |
| `src/reports/` | exported workpapers and JSON, built from results | `reconsheets.ts`, `flow/workbook.ts`, `revenue/workbook.ts`, `wpfront.ts`, workbook templates |
| `src/ui/` | DOM helpers that escape by default, table (filter, sort, select, bulk), month grid, status line, drill-down panel, dialogs | `tablesearch.ts`, `multiselect.ts`, `colresize.ts`, `fullscreen.ts`, `progress.ts` |
| `src/app/` | shell (start screen, menu, top bar with save state), Overview, Files, Set-up, one folder per section, Review & export, help | `main.ts`, `wizard.ts`, `review.ts`, `flow/ui.ts`, `revenue/ui.ts`, `glctl-ui.ts`, `settings.ts`, `checklist.ts`, `help.ts` |

Rule of thumb: no source file over 400 lines; a file that grows past it is split by responsibility.

## 4. The case model

```ts
interface Case {
  format: number;            // case-file format version, migrated on open
  app: string;               // app version that last saved it
  client: { gstin: string; fy: string; name: string; frequency: 'monthly' | 'quarterly' };
  files: FileRef[];          // what is in the case, not the bytes
  setup: Setup;              // books source, column maps, ledger roles, matching rules
  decisions: Decision[];     // every human choice, append-only with undo entries
  reviews: Review[];         // reviewed / signed off, per section and month
  notes: Note[];             // reviewer and preparer notes
  history: Event[];          // file added / replaced / excluded, set-up changed
}
interface FileRef {
  id: string; name: string; source: 'portal' | SlotId; periods: string[];  // portal kind identified with certainty; books slot chosen by the user
  hash: string;              // content hash; detects a changed or missing file
  where: 'folder' | 'embedded';
  status: 'confirmed' | 'needs-confirmation' | 'excluded' | 'replaced';
}
interface Decision {
  id: string; kind: DecisionKind;     // match, keep-apart, reason, ineligible, blocked, urd, category, move-month, ledger-role...
  key: string;               // stable item key: invoice id, voucher signature, supplier key
  value: unknown; remark?: string; by: string; at: string;
  undoes?: string;           // id of the decision this one reverses
}
```

- The case is changed only through **commands** (`addFiles`, `setLedgerRole`, `decide`, `undo`, `markReviewed`...). Each command validates, updates the case, records history and marks the affected sections out of date. Screens never edit the case directly.
- One decision kind replaces each of today's shapes; an adapter turns `Decision[]` into the inputs the engines take today (`Decisions`, `Manual`, `KeepApart`, the `rcm` set) so engines do not need rewriting first.
- Decisions whose key no longer matches an item are reported as "no longer applies".

## 5. How results are computed

```
Case + file contents ──▶ section.derive(inputs) ──▶ Results ──▶ summary / exceptions / items ──▶ screens and reports
```

- Every section's `derive` is a pure function of its inputs: the parsed files it uses, the set-up and the decisions of its kinds.
- Results are cached by a hash of those inputs; a change recomputes only the sections it affects. The status line's "out of date" comes from this.
- Heavy runs (large GL dumps, a full year of matching) run in a Web Worker so the screen stays responsive. The engines are already pure enough for this once they live in `engine/`.
- Same case + same app version = same results (rule 1 of the spec), checked by the golden tests.

## 6. The section contract

Every section (Purchases, Sales, GST ledgers, Annual return; Filing later) implements the same interface, so screens behave the same everywhere and a new section is a new folder, not a new pattern:

```ts
interface Section<R> {
  id: SectionId; title: string;
  needs(c: Case): Need[];                    // what files are missing, with where to get them
  derive(inp: SectionInputs): R;             // pure
  status(r: R, c: Case, month?: string): Status;
  summary(r: R, month?: string): Figure[];   // each figure drills down to items
  exceptions(r: R, month?: string): Exception[]; // what is wrong, why, suggested action, available decisions
  items(r: R, month?: string): Table;
  reports: ReportDef[];                      // workbooks / JSON it can export
}
```

The shell draws the status line, summary, exceptions queue, items table and "Mark reviewed" from this, using the same components. A section adds a custom view only where the generic ones cannot show it (for example the flow statements), and that view lives in the section's folder.

## 7. Files, saving and tabs

- **Portal files and books slots**: `engine/parse` identifies portal files from their fixed format (GSTN JSON keys, 3B PDF text, portal ledger headings) and refuses anything it cannot identify with certainty. Books files carry the slot the user chose (`SlotDef`: id, label, formats, replaceable, sections that need it, export guide); the parser checks the file fits that slot and never decides the kind. Today's register guessing (`guessRegKind`) is kept only to word the "this looks like a sales register, put it in that slot" message.
- **Client folder**: the user picks the client's folder once; the app creates a `GST portal` subfolder and one subfolder per books slot, keeps the folder handle in IndexedDB and reads those subfolders on the next open (Chrome asks once to allow). Loose files are listed and ignored.
- **Case file**: `<GSTIN>_<FY>_Case.xlsx` in that folder. Cover sheet for people, hidden `_JJCase` sheet with the `Case` JSON. "Save" writes it in place through the file handle; other browsers fall back to download.
- **Send to someone**: "Export case with files" embeds the source files (hidden `_JJFiles`, as today) so the reviewer can open it without the folder.
- **Drafts**: IndexedDB per case, written every minute; offered on reopen.
- **One tab per case**: a Web Lock per case id; a second tab opening the same case is read-only and says so.
- **Old workpapers**: `case/migrate` reads `_JJState` and `_JJFiles` from any old ITC, Revenue, Flow or GSTR-9 workbook (today's `state.ts` reader and `MIGRATIONS`) and turns them into case set-up and decisions.
- All of this needs the app to run from its hosted address (secure origin). Running the HTML as a local file is checked in spike S1 and kept as a fallback without folder access if it does not work.

## 8. How we get there (strangler, not big-bang)

The new shell is built **beside** the current one and opened with `?ui=case`; the current UI stays the default until the new one covers the same work. Each step below is a work package with its own PR and the golden tests unchanged.

| Step | Work | Depends on |
| --- | --- | --- |
| S1 | Spike: save in place, folder handle, draft, tab lock, from the hosted URL and from a local file | none |
| A1 | Layers: move code into `lib/`, `engine/`, `io/`, `reports/` without behaviour change, boundary test | WP1, WP2, freeze over |
| A2 | `case/`: Case type, commands, decisions, case-file format, import of old workpapers | A1 |
| A3 | Section contract, and Purchases implemented against it (derive, status, summary, exceptions) with tests | A2 |
| A4 | New shell: start screen, menu, top bar with save state, Overview month grid, Files, Set-up | A2, S1 |
| A5 | Purchases screens on the shell; parity with today's Input Reco on the golden cases | A3, A4 |
| A6 | Sales section | A5 |
| A7 | GST ledgers section | A5 |
| A8 | Annual return reading the case; GSTR-9 JSON parity with today | A6, A7 |
| A9 | Review & export, reports, decision log, reviewer notes | A5 |
| A10 | Switch default to the new UI, remove the old shell and the per-tab storage keys (old workpapers still importable) | all, one full month of use |

These replace WP9 to WP12 in `docs/refactor/work-packages.md`. WP0 to WP3 (safety net) and WP5 to WP8 (cycles, types, splitting, helpers) stay; WP4 (typed storage keys) is dropped, because A2 removes those keys.

## 9. Open points

1. Does the filing branch (`feature/filing`, its own `ClientStore`) move onto the case model now or when filing resumes? Recommendation: when it resumes, as a fifth section.
2. Web Worker for heavy runs: needed from A3, or only once a large client is slow?
3. Confirm the 400-line limit and the layer names before A1 starts; renaming later is expensive.
