# 2. Golden snapshots pin every workbook

**Status:** accepted (WP1, Nov 2026)

**Decision.** `test/golden/` holds a snapshot of every workbook the tool writes (cell by cell, with the clock frozen) for the bundled demo companies and
synthetic cases, plus the workpapers of every released version (`test/workpapers/vX.YY`). A refactor must not change a snapshot. A behaviour change
updates its snapshot in the same PR and the diff is read.

**Why.** The output is a deliverable a client sees; a silent change is a correctness bug. New code (the case shell) is proved by building the same
workbook from a case and comparing it with the snapshot of the old tab.

**Consequence.** Run `npm run test:golden -- --update` only for new scenarios and add only the new files: it rewrites every snapshot's formatting, so
restore the others (`git checkout`).
