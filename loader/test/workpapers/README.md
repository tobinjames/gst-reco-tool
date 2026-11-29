# Saved workpapers from released versions

Every folder `vX.YY/` holds workbooks that version of the tool actually produced. `test/compat.test.ts` opens all of them with the
current build, so an update can never silently stop reading an old workpaper.

**On every release:** run the tool (or the scripts below), save its workbooks into a new `v<LOADER_VERSION>/` folder, then run
`npx tsx test/compat.test.ts --update` and review the diff of `expected.json`. The test fails if the folder for the current
`LOADER_VERSION` is missing.

Ways to make them without the page (demo data): `OUT=<file> npx tsx test/flow.test.ts` (GST ledger flow),
`REV_OUT=<file> npx tsx test/revenue.test.ts` (Revenue reco), `npx tsx scripts/itc.ts <out> <files>` (Input Reco),
`npx tsx scripts/e2e.ts` / `scripts/annual_wp.ts` (Annual return). Real client files must be anonymised first (`scripts/anonymise.ts`).

Never edit or delete an old fixture to make a test pass: fix the code or add a migration (see `MIGRATIONS` in `src/state.ts`).
Only the current release (v0.19, first covered version) is kept; each later release adds its own folder and the older ones stay.
