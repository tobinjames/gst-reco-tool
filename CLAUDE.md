# Working rules for Claude Code in this repository

GST reconciliation and filing tool for James & James LLP. It is **live for client work**, so every change must keep today's results identical unless the task says otherwise. Read `docs/HANDOVER.md` before changing logic and `docs/refactor/README.md` before any cleanup work.

## Layout
- `loader/` TypeScript + Vite, builds to one HTML file. `loader/src` is the app, `loader/test` the tests. Run everything from `loader/`.
- `workbook/` Python scripts that generate the Excel templates into `loader/template` and `loader/src`.
- `docs/` handover, plans. `docs/refactor/` is the cleanup programme.

## Before you say a task is done
1. `cd loader && npm run check` passes (format, types, tests, build).
2. For refactors: the golden snapshot check passes with **no snapshot change** (see work package WP1). A refactor that changes a snapshot is a bug in the refactor, not a snapshot to update.
3. If the work changes results on purpose, say so in the PR, update `expected.json` or the snapshot in a **separate commit**, and add a line to `docs/HANDOVER.md`.
4. Old workpapers keep working (Tobin's standing rule). Do not rename sheets, columns or store keys without keeping the old ones readable. Never edit old fixtures in `test/workpapers/` to make a test pass. Release checklist is in the handover.

## Refactor rules
- One work package per branch and per pull request. Small steps; each commit builds and passes tests.
- Behaviour-preserving means: same inputs give the same workbook cells, the same JSON and the same on-screen numbers. Moving code, renaming, typing and splitting files are fine. Changing a rule, a default or a column is not.
- Do not touch `loader/src/gen9.ts`, `dash9.ts`, `check8a.ts`, `gstr9cat.*` or the Annual-return build path while `docs/refactor/FREEZE.md` exists (the GSTR-9 filing window). Bug fixes needed for filing are the only exception and must be separate PRs.
- Prefer the existing helpers (`util.ts`: `esc`, `xmlEsc`, `inr`, `store`). Do not add a second copy of anything.
- No new dependency without saying why in the PR.
- Do not leave `any`, `// @ts-ignore`, or `innerHTML` with unescaped data in code you write. The lint baseline may only go down.

## Data and privacy
- Client data never goes into the repository (it is public). Fixtures are fictional or made with `scripts/anonymise.ts`. Never paste real GSTINs, PANs, party names or amounts from a real client into code, tests, commits or PR text.
- Real client files stay outside the repo folder; `loader/test/private/` is git-ignored for local-only checks.

## Style
- Prettier (`npm run format`), TypeScript strict. Plain wording in user-facing text; say what to do, not what failed internally.
- Branding: J&J logo from `loader/src/brand/`, colour `#2C388E`, Onest on screen, Aptos in workbooks.

## Pull requests
- Title says the work package, e.g. `WP4: typed storage keys`. Body: what moved, how it was verified (commands and results), what was deliberately not changed.
- Do not merge your own PR. Tobin merges.
