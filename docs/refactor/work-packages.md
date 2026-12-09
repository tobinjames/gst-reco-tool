# Work packages

> **Update 9 Dec 2026:** the UX redesign replaces WP4 and WP9 to WP12 with steps S1 and A1 to A10 in `docs/architecture/target-structure.md` section 8. Their prompts will be added here once Tobin agrees the spec and the structure. WP0 to WP3 and WP5 to WP8 stand.

Each package is one branch and one pull request, done in its own Claude Code session. Paste the prompt under the heading. Rules in `CLAUDE.md` apply to all of them. "Check" means `cd loader && npm run check`.

## Order and conflicts

| Package | Wave | Touches | Run in parallel with | Needs first |
| --- | --- | --- | --- | --- |
| WP0 Release channel and repo settings | 0 | workflows, GitHub settings | any | none |
| WP1 Golden snapshots | 0 | tests only | WP0, WP2 | none |
| WP2 ESLint with ratchet | 0 | config, tiny code fixes | WP0, WP1 | none |
| WP3 Browser smoke test | 0 | tests only | WP0, WP1, WP2 | none |
| WP4 Typed storage registry | 1 | `util.ts`, `state.ts`, every file using `store` | none | WP1, after freeze |
| WP5 Break import cycles | 1 | `build.ts`, `detect.ts`, `integrity.ts`, `annualwp.ts`, new `types/` | WP6 on other files | WP1, after freeze |
| WP6 Remove `any` from engines | 1 | `recon.ts`, `register.ts`, `gstr*.ts`, `flow/engine.ts`, `revenue/engine.ts` | WP5 | WP1, WP2, after freeze |
| WP7 Split `build.ts` | 1 | `build.ts` and its importers | none | WP5 |
| WP8 One copy of every helper | 1 | `util.ts` and callers | none | WP4 |
| WP9 DOM helpers and table component | 2 | new `ui/` folder, then adopted in `review.ts` first | none | WP3, WP8 |
| WP10 App state and `main.ts` split | 2 | `main.ts`, `wizard.ts` | none | WP9 |
| WP11 Split `flow/ui.ts` and `revenue/ui.ts` | 2 | those two files | WP12 only after WP10 | WP10 |
| WP12 Cards generated from one step table | 2 | `index.html`, `wizard.ts`, `tabs.ts` | none | WP11 |
| WP13 Dead code, handover, ADRs | 3 | docs, unused exports | none | all |

"After freeze" means: not before GSTR-9 filing is finished and `docs/refactor/FREEZE.md` is deleted.

---

## WP0 Release channel and repo settings

Why: `pages.yml` publishes every push to `main` to GitHub Pages, and a Cloudflare Pages project (`gst-reco-tool`, seen as a check on every PR) also builds the repo, so work in progress can go live on either.

Prompt:
> Read CLAUDE.md and docs/refactor/README.md. Change `.github/workflows/pages.yml` so GitHub Pages is deployed only when a release tag (`v*`) is pushed or the workflow is run by hand with a tag input, not on every push to main. Keep the CI workflow as is. Add a short section to docs/HANDOVER.md "Release channel": main is the working branch, a tag is what clients use, how to release. Do not change any source code. First find out how Cloudflare Pages is configured (production branch, build command) from the PR check output and say in the PR which URL clients use. In the PR, list the settings Tobin must change by hand: in Cloudflare, make production deploy only from release tags or a `release` branch (main and PR branches stay previews); in GitHub, branch protection on main (require the Check workflow, require a pull request, block force-push), and the Pages source.

Acceptance: a push to main does not deploy; a tag does. The PR lists the manual settings.

## WP1 Golden snapshots

Why: the safety net for every later package.

Prompt:
> Read CLAUDE.md. Build a golden snapshot test in `loader/test/golden/` with a runner `npm run test:golden` that is also part of `npm test`. For every tab (Input Reco, GST ledger flow, Revenue reco, Annual return) run the same code path the page uses on the existing fictional data (the demo companies in `src/demo/`, `test/fixtures/`, `test/cases/`, the GSTN samples) and write a snapshot per scenario: every sheet's cell values and formulas (via the existing xlsx Reader), plus the generated GSTR-9 JSON, plus the headline summaries. Store snapshots as readable JSON, one file per scenario, in `test/golden/snapshots/`. The test fails with a clear diff on any change and has an `--update` flag. Include the old-workpaper compat fixtures. Do not change any product code. Show me the list of scenarios covered and what is not covered before you finish.

Acceptance: deliberately changing one rule in `recon.ts` makes the test fail with a readable diff; reverting passes. Snapshots contain no real client data.

## WP2 ESLint with a ratchet

Prompt:
> Read CLAUDE.md. Add ESLint (typescript-eslint, strict-type-aware rules that matter: no-explicit-any, no-floating-promises, no-unused-vars, import/no-cycle, no-unsafe-assignment as warnings). Do not fix the whole codebase. Instead write `scripts/lint-ratchet.ts` that records the current warning count per rule and per file in `lint-baseline.json` and fails if any count goes up. Add it to `npm run check` and CI. Fix only trivial violations that need no judgement. Report the baseline numbers per rule.

Acceptance: check passes; adding a new `any` fails it.

## WP3 Browser smoke test

Prompt:
> Read CLAUDE.md. Add a Playwright test (`loader/test/e2e/`, `npm run test:e2e`, not part of `npm test`, but run in CI as a separate job) that opens the built `dist/index.html`, uses "Try with demo files" on each tab, goes through every step with the Next button, and downloads the workbook. Assert: no console errors, every step shows, the downloaded workbook opens with the same sheet names and headline numbers as the golden snapshot. Pass `--trace off`. Keep it fast (under 3 minutes).

Acceptance: green on main; breaking a card id in `index.html` makes it fail.

## WP4 Typed storage registry

Prompt:
> Read CLAUDE.md and docs/HANDOVER.md (Saved workpapers, Old workpapers keep working). Create `src/storage/keys.ts`: one registry of every browser-storage key family (`jjset`, `jjign`, `jjnote`, `jjmap`, `jjmapd`, `jjalias`, `jjftype`, `jjflow`, `jjflow:acc`, `jjrev`, `jjrev:cls`, `jjrev:cust`, `jjgl`, `jjurd`, `jjrecent`, `jjmode`, `jjmatch`, `jjconfirm`...) with a builder function per family, its value type, and which tabs it belongs to. The key strings must stay exactly as they are today. Replace every string literal and template literal key in the code with the builders. Rewrite `state.ts` `tabKeys` and the `startsWith` ladders so they are derived from the registry (no per-tab `if` lists, no copies of key names). Add a test that fails if any source file contains a `'jj...'` literal outside the registry. Behaviour and the saved `_JJState` format must not change (`STATE_FORMAT` stays).

Acceptance: golden and compat tests unchanged; a grep for `'jj` finds only the registry and tests; adding a new key family is a change in one file.

## WP5 Break import cycles

Prompt:
> Read CLAUDE.md. Remove the cycles `annualwp` ↔ `build`, `build` ↔ `detect`, `build` ↔ `integrity` (find the exact list with `npx madge --circular --extensions ts src`). Move shared types and constants into `src/types/` and shared functions into the lower-level module that both need. No logic changes. Make the import/no-cycle ESLint rule an error and keep it so.

Acceptance: madge reports no cycles; golden unchanged.

## WP6 Remove `any` from the engines

Prompt:
> Read CLAUDE.md. Replace `any` with real types in `recon.ts`, `register.ts`, `gstr1.ts`, `gstr2b.ts`, `gstr3b.ts`, `flow/engine.ts`, `revenue/engine.ts`, one file per commit. Define input shapes for parsed JSON as interfaces (or small runtime guards where the data really is untrusted GSTN JSON) in `src/types/`. If a type shows a real bug, do not fix it in this PR: write it up in the PR description with the file and line. Lower the lint baseline accordingly.

Acceptance: golden unchanged; `any` count in those files is zero or each remaining one has a comment saying why.

## WP7 Split `build.ts`

Prompt:
> Read CLAUDE.md. `build.ts` (about 1,300 lines) mixes file classification, the annual workbook build, the ITC build, reading saved state and the reconciliation preview. Split it into `src/build/classify.ts`, `annual.ts`, `itc.ts`, `readstate.ts`, `preview.ts` (names may change if the code suggests better), keeping `build.ts` as a thin re-export so imports elsewhere still work in this PR. Move code only; no edits to function bodies except imports. One commit per moved group so the diff is reviewable.

Acceptance: golden unchanged; each new file under 400 lines; `git diff --color-moved` shows moves only.

## WP8 One copy of every helper

Prompt:
> Read CLAUDE.md. Find helpers that exist more than once (money rounding, date and FY parsing, name normalisation, escaping, month labels, GSTIN checks) with a script or `knip`/ripgrep, and list them first. Move each to `util.ts` (or a new `src/lib/` file) and replace the copies. If two copies differ in behaviour, stop and show me both before choosing one.

Acceptance: golden unchanged; the list of duplicates and their resolution is in the PR.

## WP9 DOM helpers and a shared table component

Prompt:
> Read CLAUDE.md. Create `src/ui/dom.ts` with small typed helpers: `h(tag, props, ...children)` that escapes text by default, `qs/qsa` that throw a clear error when an element is missing, and event helpers. Create `src/ui/table.ts`, a table component with sorting, filter, search, sticky header, selection and bulk actions as used in the Review, Flow and Revenue screens (look at `review.ts`, `tablesearch.ts`, `multiselect.ts`, `colresize.ts`). Adopt them in `review.ts` only in this PR. Do not change the look. Add unit tests (jsdom) for the helpers and the table. Report how many `innerHTML` uses remain in `review.ts`.

Acceptance: Review screen looks and works the same (smoke test and manual check); `innerHTML` with data in `review.ts` is gone.

## WP10 App state and `main.ts` split

Prompt:
> Read CLAUDE.md. Replace the six module-level variables in `main.ts` with one typed `AppState` object (`src/app/state.ts`) with explicit setters and a tiny event bus. Split `main.ts` into `src/app/shell.ts` (top bar, tabs), `files.ts` (file pool, classification messages, list), `coverage.ts`, `actions.ts` (build, download), keeping `main.ts` as the entry that wires them. Use the plan mode first and show me the module boundaries before changing code.

Acceptance: smoke test and golden unchanged; no module-level mutable variables left in `app/`.

## WP11 Split `flow/ui.ts` and `revenue/ui.ts`

Prompt:
> Read CLAUDE.md. Split `flow/ui.ts` (about 1,950 lines) and `revenue/ui.ts` (about 1,650) into one file per wizard step or card, using the DOM helpers and table component from WP9, and a small controller that owns the tab state and calls the engine. Do one step per commit. Do not change engine calls or output. Report remaining `any` and `innerHTML` counts.

Acceptance: each file under 400 lines; smoke test and golden unchanged.

## WP12 Cards generated from one step table

Prompt:
> Read CLAUDE.md. Today cards in `index.html` (30 `data-tabs` blocks) must match `STEPS` in `wizard.ts` by id. Make one step table (`src/app/steps.ts`) the single source: tab, step, card id, title, needs, and have the shell show, hide and number cards from it. Move CSS out of `index.html` into `src/styles/`. Add a test that every card id in `index.html` is in the step table and the reverse.

Acceptance: smoke test passes; adding a step means editing one table.

## WP13 Dead code, handover and decision records

Prompt:
> Read CLAUDE.md. Run knip (or equivalent) and list unused exports and files; delete the ones that are clearly dead, one commit per area. Update `docs/HANDOVER.md` source layout to the new structure and remove the stale parts. Add `docs/adr/` with short decision records for: storage registry, engine/UI separation, golden snapshots, release channel. Check that in-app help (`help.ts`) still matches menu paths and behaviour changed during the refactor.

Acceptance: check, golden and smoke test pass; handover matches the tree.
