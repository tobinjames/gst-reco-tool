# 1. Engines are pure; the page only draws

**Status:** accepted (A1, Dec 2026)

**Decision.** Code lives in layers that may only import downwards: `lib < engine < case < io < reports < app`. `engine/` has no DOM and no storage;
a section's result is a pure function of its inputs. `test/boundary.test.ts` fails when a new upward import appears; the known ones are listed in
`test/boundary-baseline.json` and may only shrink.

**Why.** The old tool mixed calculation with page code, so nothing could be tested without a browser and every change risked a workbook. With pure
engines the same code runs in Node tests, on the page, and (later) in a worker.

**Consequence.** New features are an engine function plus a panel that returns HTML from the case and results. A parity test compares it with the old
tool before the old one is removed.
