# 4. One case file; every choice is a decision

**Status:** accepted (A2, Dec 2026)

**Decision.** The unit of work is a Case (client + year). The browser's per-tab storage keys (`jjalias`, `jjrev:*`, `jjflow:*`...) are replaced by an
append-only list of decisions inside the case file. Old keys are imported losslessly (`case/legacy.ts`, round trip tested) and old workpapers open.
Keys name the thing decided on (an invoice, a supplier, a ledger line by what it is), never a position in a file.

**Why.** Work was lost between tabs and browsers, nobody could see who decided what, and a corrected export silently broke row-keyed changes.

**Consequence.** Adding a feature that remembers a choice means a decision kind in `case/types.ts`, its mapping in `case/decisions.ts` or the section's
inputs, an entry in `docs/architecture/case-decisions.md`, and a parity test. The `reversal` kind is new (the old page never saved those).
