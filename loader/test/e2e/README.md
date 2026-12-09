# Browser smoke test

Opens the built page (`dist/index.html`) in Chromium and, on each of the four tabs, presses "Try with demo files", goes
through every step with the Next button, builds the workbook and checks the download.

```
npm run build        # the test opens dist/index.html
npm run test:e2e     # about 15 seconds; runs with --trace off
```

It is not part of `npm test` (that stays fast and needs no browser). CI runs it as its own job, `e2e`.

## What it asserts

- No console errors and no uncaught page errors.
- Every step shows: the heading says "Step n of N", every card the step names exists in `index.html`, and the step shows
  something (steps with sub-tabs: each sub-tab opens and shows its card).
- The downloaded workbook has the same sheet names as the golden snapshot and the same headline numbers (every plain
  number and every text-free formula on every sheet). Text cells are not compared: the page fills in the client name and
  the time, the golden runner does not.
  - Input Reco, GST ledger flow, Revenue reco: `itc-demo`, `flow-demo`, `revenue-demo`.
  - Annual return has no golden scenario on the demo files, so its sheet list is checked against `annual-synthetic` and its
    purchase numbers (Recon_Purchases, Books_Purchase, RAW_2B) against `itc-demo`.
- If a golden snapshot is updated on purpose (`npm run test:golden -- --update`), this test follows it.

## Set-up on a new machine

```
npm ci
npx playwright install chromium          # about 130 MB, into ~/.cache/ms-playwright
sudo npx playwright install-deps chromium   # Linux only: the system libraries Chromium needs (for example libasound)
```
