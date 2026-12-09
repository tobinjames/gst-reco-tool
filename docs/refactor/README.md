# Cleanup and refactor programme

Goal: remove the untidy code and structure from the current tool without changing any result a live client sees, so the tool is easy to change, easy to test, and ready to be the engine of a later Frappe app. Written 9 Dec 2026. Work is done with Claude Code on Tobin's own machine (WSL), one work package at a time (see `work-packages.md`).

## What is untidy today (measured on `main`, 9 Dec 2026)

| Finding | Evidence | Why it matters |
| --- | --- | --- |
| UI files are huge and mix everything | `flow/ui.ts` 1,958 lines, `main.ts` 1,832, `revenue/ui.ts` 1,652, `build.ts` 1,329, `review.ts` 1,289 (total about 25,800 lines in `loader/src`) | Every change touches a file nobody can hold in their head; fixes break neighbours |
| Loose typing | About 445 uses of `any` (flow/ui 71, main 47, revenue/ui 46, build 31, review 26, recon 21, register 20) although `strict` is on | Type checks cannot catch wrong shapes in exactly the engines that matter |
| UI built by string and lookup | 89 `innerHTML` uses, 170 `getElementById` / `querySelector` calls, 30 cards in a 3,603-line `index.html` that must stay in step with `STEPS` in `wizard.ts` by id | Easy to break silently; escaping depends on every author remembering |
| Client decisions in many storage keys | About 20 key families (`jjset`, `jjrev:cls`, `jjrev:cust`, `jjflow:acc`, `jjgl`, `jjurd`, `jjmap`, `jjalias`, `jjftype`, `jjign`, `jjnote`...) written as string literals in many files; `state.ts` lists them per tab with `if` chains and long `startsWith` ladders | The 9 Dec URD bug (tags lost between tabs) is this problem; each new feature adds a key and a patch |
| Circular imports | `annualwp` ↔ `build`, `build` ↔ `detect`, `build` ↔ `integrity` | Blocks splitting `build.ts` and makes load order fragile |
| UI is untested | 37 test files, none exercise the DOM; engines are well covered | UI refactors have no safety net today |
| No lint | Only Prettier and `tsc`; no ESLint, no dead-code or cycle check | Nothing stops the problems above from growing |
| Module state in the shell | `main.ts` holds 6 module-level mutable variables used across the app | Hidden coupling between tabs |
| Release path | `pages.yml` publishes every push to `main`, so a half-finished refactor goes live to clients | Needs a stable channel before any restructuring |

Not a problem: the engines (`recon.ts`, `flow/engine.ts`, `revenue/engine.ts`, the parsers) are well tested and are the product. The plan protects them rather than rewriting them.

## UX redesign (added 9 Dec 2026)

Tobin wants the UX restructured, not only the code cleaned. The target behaviour is defined in `docs/product/how-the-app-works.md` (case file, one menu, the same screen anatomy in every section, decisions in the case). Waves 0 and 1 below stand as written. The code structure for it is in `docs/architecture/target-structure.md`: layers with a one-way dependency rule, a single Case model with commands and decisions, a section contract every screen is built on, and a strangler path (steps S1 and A1 to A10) that replaces WP4 and WP9 to WP12.

## Plan in four waves

| Wave | Content | Product code touched | When |
| --- | --- | --- | --- |
| 0. Safety net | CLAUDE.md, golden snapshots of every tab and the GSTR-9 JSON, browser smoke test on demo files, ESLint baseline with a ratchet, stable release channel (Pages deploys tags only) | No (tests, config and workflow only) | Now, about one week |
| Freeze | Create `docs/refactor/FREEZE.md`. No refactor merges in annual-return code until GSTR-9 is filed for the live clients | No | Until GSTR-9 filing is done (due 31 Dec, confirm on the portal) |
| 1. Structure | Typed storage registry, break import cycles, remove `any` from engines, split `build.ts`, remove duplicate helpers | Yes, behaviour-preserving | January, about 3 weeks |
| 2. UI | Safe DOM helpers and shared table component, AppState instead of module variables, split `main.ts`, `flow/ui.ts`, `revenue/ui.ts`, generate cards from one step table | Yes, behaviour-preserving | Late January to March |
| 3. Tidy | Dead-code removal, handover and in-app help brought in line, ADRs | Docs and unused code | March |

Wave 2 is the only part a later Frappe app would replace. If the Frappe rebuild is approved, stop after Wave 1 (it is the same extraction the Frappe plan calls "core") and spend the saved time on the Frappe work.

## Definition of done for every work package
1. `npm run check` is green.
2. Golden snapshots unchanged (from WP1 on) and the smoke test passes (from WP3 on).
3. The lint baseline count is lower or equal (from WP2 on).
4. The PR says what moved, how it was verified and what was not changed.
5. Tobin has run the build on one real client locally (outside the repo) for waves 1 and 2, and sees the same numbers.

## Running it on your machine (WSL)

One-time setup:
1. WSL 2 with Ubuntu. Keep the repo **inside the Linux filesystem** (`~/work/gst-reco-tool`, not `/mnt/c/...`), it is far faster.
2. `sudo apt update && sudo apt install -y git python3 python3-pip libreoffice-calc` (LibreOffice is used by the workbook recalculation checks).
3. Node 22 (matches CI): install with `nvm`, then `nvm install 22`.
4. `gh auth login` (GitHub CLI) so Claude Code can open pull requests.
5. Install Claude Code and sign in (`claude`).
6. `git clone https://github.com/tobinjames/gst-reco-tool.git ~/work/gst-reco-tool && cd ~/work/gst-reco-tool/loader && npm ci && npm run check`. It must be green before you start.
7. Real client files live in `~/clients/` or similar, never inside the repo folder.

Per work package:
1. `cd ~/work/gst-reco-tool && git checkout main && git pull`
2. Use a separate worktree per work package so sessions do not collide: `git worktree add ../wp4 -b refactor/wp4-storage` then `cd ../wp4/loader && npm ci`.
3. Start `claude` in that folder and paste the prompt of the work package from `work-packages.md`. Claude Code reads `CLAUDE.md` by itself.
4. Let it work in plan mode first for WP4 and later (ask it for its plan, read it, then approve). Ask for small commits.
5. When it says done, run `npm run check` yourself, read the PR description, then merge. If anything looks off, say so in the session; do not merge on trust.
6. Two sessions can run at once only if their work packages do not touch the same files (the table in `work-packages.md` says which).

Tips: start a fresh session per work package (long sessions drift); ask for a second review pass in a new session with `/code-review` before merging the large ones (WP7, WP10, WP11); keep the prompts as written, they carry the rules.
