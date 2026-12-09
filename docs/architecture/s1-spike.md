# S1 spike: save in place, folder handle, draft, tab lock

Status: run 9 Dec 2026 in Chromium (Playwright). Page: `loader/spike/s1.html`. Checks: `loader/test/e2e/s1.spec.ts` (part of `npm run test:e2e`).

## Measured (automatic)

| Need | From the hosted address (secure origin) | From the HTML saved as a local file |
| --- | --- | --- |
| IndexedDB draft, survives reload | works | works |
| Web Locks, one tab per case (second tab refused, other case free, freed when the first lets go) | works | API present and works in Chromium |
| File handle: `createWritable` writes the same file twice (save in place) | works (tested on a handle from the origin-private file system, which is the same handle API the pickers return) | **blocked** (SecurityError for origin-private storage) |
| Directory handle stored in IndexedDB and read back, `isSameEntry`, listing entries, creating `GST portal` subfolder | works | not testable here (same block) |

## Needs a person (pickers open a dialog)

On `http://localhost` or the hosted URL, open `s1.html`:

1. "Save case file in place (picker)": choose a file name, then press the button again after editing nothing: the file on disk should show a new timestamp each time the page writes (no download prompt).
2. "Pick client folder (picker)", then reload the page and press "Reopen remembered folder": Chrome should ask once to allow, then list the folder.
3. Open the page in two tabs, press "Take lock for case X" in both: the second says `got: false`.
4. Repeat 1 and 2 with the file opened as `file:///.../s1.html`, and in Edge and Firefox (Firefox has no pickers: expect a download fallback).

## Decisions this supports

- Build the new shell for the hosted address: save in place, remembered folder, drafts and the tab lock all work there.
- Keep the fallback for a local file and for browsers without pickers: save as a download, no remembered folder, draft only if IndexedDB is allowed. Do not rely on origin-private storage anywhere.
- Web Locks and IndexedDB are safe to use on both; code must still catch failures and fall back.
