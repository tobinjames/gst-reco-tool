# Frappe app migration: scoping and phased plan

Status: planning only, no code. Written 6 Dec 2026 at Tobin's request ("what is the possibility of changing this tool as a Frappe app?"). Based on the repo at `main` (loader v0.20) and `feature/filing`.

## 1. Recommendation in one paragraph

It is feasible. Treat it as a **port with a reusable core**, not a rewrite: about 20,000 lines of TypeScript in `loader/src/` are the matching, parsing and workbook logic, and most of that is pure functions that can run unchanged inside a Frappe page (browser) or, later, on the server (Node microservice or Python re-implementation). The part that has to be rebuilt is everything around it: storage (Excel workpapers become records), users and roles, saving and restoring runs, and the wizard shell. Do it in four phases, each shippable, and **do not start before the current tool is live-tested with real cases** (go-live testing is still running, and a port during that would split effort). Keep the standalone HTML tool alive as the "offline / privacy" edition throughout; the Frappe app is an addition, not a replacement, until the firm is comfortable with server-side client data.

## 2. What the tool is today (relevant facts from the repo)

- Vite + TypeScript, no framework, built into **one offline HTML file** (`vite-plugin-singlefile`), hosted as a static page. Client files never leave the PC. Dependencies are only `jszip` and `pdfjs-dist`.
- Tabs: Input Reco, GST ledger flow, Revenue reco, Annual return (GSTR-9/9C); Filing tab (GSTR-1 now, 3B and client packs planned) on `feature/filing`.
- The **workpaper is the database today.** Every output .xlsx carries hidden `_JJState` (settings, choices) and `_JJFiles` (zip of source files) sheets, with `STATE_FORMAT` + `MIGRATIONS` for old-workpaper compatibility. Filing already abstracts storage behind `ClientStore` (`ExcelStore` v1, `SqlStore` planned). **That interface is the natural seam for Frappe.**

## 3. Reuse map

| Area (files in `loader/src`) | Lines (approx.) | Reuse in Frappe | Notes |
|---|---|---|---|
| `recon.ts`, `suppliers.ts`, `flow/engine.ts`, `flow/year.ts`, `flow/itc3.ts`, `revenue/engine.ts`, `revenue/customers.ts` (matching and reasons) | ~5,000 | **As is** (pure TS) | Highest-value logic and most tested (`test/*.test.ts`, real-file cases). Do not re-implement in Python at first. |
| `gstr1.ts`, `gstr2b.ts`, `gstr3b.ts` (pdf.js), `portal9.ts`, `gen9.ts`, `flow/portal.ts`, `register.ts`, `flow/books.ts`, `revenue/ledgers.ts` (parsers) | ~3,500 | **As is** in the browser; server-side via Node if files should be parsed after upload | GST JSON is GSTN's format and parsers are already tested against GSTN sample payloads. |
| `xlsx.ts`, `xlsxbook.ts`, `reconsheets.ts`, `*/workbook.ts`, `wpfront.ts` (Excel writers) | ~3,500 | **As is.** Excel stays a first-class output | Preparers and reviewers will still want the workpaper. In Frappe the .xlsx is *generated from* records instead of *being* the record. |
| `state.ts`, `integrity.ts`, `annualwp.ts` (workpaper memory, seals, workpaper-to-annual) | ~700 | **Replace** with DocTypes (section 4) | Keep a reader for old workpapers (import path), per Tobin's backward-compatibility rule. |
| `wizard.ts`, `main.ts`, `review.ts`, `*/ui.ts`, `settings.ts`, `help.ts` (UI) | ~8,000 | **Phase 1: embed unchanged** in a Frappe Page. Later: selectively rebuild with Frappe UI where lists, filters and forms are better native | The wizard is DOM-based and self-contained, so it embeds cleanly. |
| `filing/*` (sales, gstr1, ClientStore) | grows | `ClientStore` gets a `FrappeStore` implementation | The import-boundary test and workbook contract carry over. |

Net: roughly **70% of lines reused directly**, 10% replaced, 20% (UI shell) reused first and rebuilt only where it pays off.

## 4. Proposed DocTypes

Naming prefix `JJ ` (or app name `jj_gst`). Frappe v15 or the current stable at start time; verify at kickoff.

**Masters**
- `GST Client`: legal name, PAN, group; optional link to an ERPNext `Customer`/`Company`; client type (B2C / B2B / mixed) used by the confirmation packs; confirmation-pack contact emails.
- `Client GSTIN` (child or separate): GSTIN, state, registration type, filing frequency (monthly / QRMP), active from/to. Filing is per GSTIN, matching the existing "one workbook per GSTIN" decision.
- `GST Period`: GSTIN, FY, month; status (open, in preparation, in review, signed off, filed); filed flag locks the period (matches "filed periods locked for good, corrections as amendments in a later period").

**Work records**
- `Reco Run`: GSTIN, period range, tab (Input Reco, Flow, Revenue, Annual, Filing), `settings` (JSON, same shape as `_JJState`), `choices` (JSON: match codes, reasons, remarks, ineligible/blocked marks), tool version, state format version, status, prepared by / reviewed by / signed off by. Versioned (Frappe's built-in version tracking supplies the audit trail).
- `Source File`: Frappe `File` attachments linked to a run, with kind (2B, GSTR-1, 3B PDF, purchase register, GL dump, portal ledger), period, hash, and "replaceable" flag (books files replaceable, returns not, per v0.14 rules).
- `Workpaper`: generated .xlsx per run, versioned, plus its headline figures (so the annual tab's "Workpapers" comparison reads figures from records, not by parsing Excel).
- `Reviewer Note`: link to run and row id, note, reviewer, date. Replaces the yellow Excel columns when working in-app (Excel columns remain for offline).
- `Client Confirmation`: pre-GSTR-1 and pre-3B packs: period, PDF, Excel workings, sent on, client reply status (confirmed / queries), reply attachment.
- Filing module (later): `GST Sales Row`, `GST Purchase Row` with Section Code, Return Period, Match Code (columns already defined in `filing/common/contract.ts`), and `Filing Sign-off` replacing the SignOff sheet password.

Large row sets (invoices, 2B lines) should stay as **files plus computed JSON on the run**, not one document per invoice, in phases 1 and 2. Only the filing module needs row-level tables, and there Frappe child tables or a reporting table are worth it.

## 5. Roles and permissions

- **GST Preparer**: create and edit runs, upload files, mark reasons; cannot sign off.
- **GST Reviewer**: read all, add reviewer notes, send back to preparer, mark reviewed.
- **GST Partner**: sign-off and approve client packs, lock a period (the only role that can mark a period filed).
- **GST Admin**: clients, masters, users.
- Client-level access via User Permissions (staff see only the clients assigned to them), which Frappe supports natively. This is a real gain over today's single-PC model.
- Workflow: Frappe Workflow on `Reco Run` and `GST Period`: Draft → Prepared → Reviewed → Signed off, with transition rules per role.
- Optional later: a read-only **Client portal** user (confirm pack online instead of by email). Out of scope for v1.

## 6. ERPNext integration

Only valuable for clients whose books are in ERPNext (and Tobin's own books if the firm runs ERPNext). Most current clients are on Tally or Zoho, so this is a **bonus phase, not a dependency**.

- Connect to another ERPNext site through its REST API (API key per client), or read in-site if the client's company lives on the same site.
- Sales Invoice and Purchase Invoice, Journal Entry and GL Entry, GST account balances, customer/supplier GSTINs (ERPNext's India Compliance app already stores them).
- Map into the existing register shape (`register.ts` output) so the same engines run. No new matching logic.
- India Compliance (open-source Frappe app) also offers GST return helpers and e-invoice/e-way bill APIs; check overlap before building GSTR-1 JSON generation a second time, and decide whether the filing module deliberately stays independent.
- Tally and Zoho clients continue through file upload; a Zoho API pull is a possible later add.

## 7. Print formats and client packs

- Pre-GSTR-1 dashboard PDF and pre-3B summary PDF (see the confirmation-pack requirement): use Frappe **Print Formats** (Jinja + HTML/CSS, rendered by wkhtmltopdf or Chromium) on the `Client Confirmation` DocType. Print formats are editable by the firm without a release, and letterhead supports the J&J logo.
- Charts in the dashboard PDF: render server-side as SVG in the template, or pre-render in the browser and store as image on the record. Prefer SVG for sharp print.
- Detailed Excel workings continue to come from the existing TS writers.
- **Branding**: J&J logo (blue/black/white SVGs already in `loader/src/brand/`), primary colour `#2C388E`, Onest font; applied to desk theme (Website/desk CSS override), Letter Head, print formats and login page. Modern UI is welcome and Frappe UI may depart from the old design system.

## 8. Hosting options

| Option | Pros | Cons |
|---|---|---|
| **Frappe Cloud** (managed, bench/site plans) | Fastest start, backups, updates and SSL handled, supports custom apps from a GitHub repo | Ongoing subscription (check current plan pricing at kickoff), data on a third-party host, region choice matters for Indian data expectations |
| **Self-hosted VPS** (frappe_docker, Indian region) | Cheapest at small scale, full control of location and backups | Firm owns patching, backups, monitoring, upgrades; needs someone competent |
| **Hybrid**: Frappe app for records, heavy parsing stays in the user's browser | Keeps raw returns client-side if wanted | More complicated sync story |

Recommendation: **start on Frappe Cloud** (private bench, custom app deployed from this GitHub repo) because the firm's constraint is people time, not hosting cost; revisit self-hosting if the bill or data-residency concerns grow. Whichever is chosen: staging site plus production site, daily offsite backups, 2FA enforced, IP or SSO restriction if possible.

## 9. Data privacy and security: browser-only vs server

This is the biggest non-technical change.

- Today: no server sees client data; the repo is public but must never hold client data (already a standing rule; `.gitignore` and fictional fixtures). Privacy is structural.
- After: GSTINs, turnover, party names, full registers and GST portal downloads sit on a server. Privacy becomes policy plus controls.
- Needed: engagement-letter / client consent wording for cloud storage; roles and client-level permissions (section 5); encryption at rest and in transit; audit log (Frappe Version, Activity Log); retention and deletion policy per client; backups encrypted and region-pinned; DPDP Act 2023 duties (the firm is a data fiduciary or processor; confirm with the firm's counsel); no real client data in the public repo, ever, including Frappe fixtures and patches.
- Mitigation: keep the offline HTML edition for clients or staff who prefer not to upload; keep "run in browser, save only results" as a Frappe setting (store the workpaper, not the raw source files) for sensitive clients.
- GST portal credentials and OTP: the tool never needs them today and should not start storing them. If a later filing phase talks to GSP APIs, that is a separate security design.

## 10. Phases and rough effort

Estimates are focused build weeks for one developer already familiar with the codebase (me plus Tobin reviewing), excluding live-testing waits. Add 30 to 50% for Frappe-specific learning and unknowns.

| Phase | Scope | Exit criteria | Effort |
|---|---|---|---|
| **0. Prerequisites** (now) | Finish live testing of v0.20 and the filing tab; freeze `STATE_FORMAT`; decide hosting and a privacy/consent position; pick Frappe version; spike: embed the built HTML in a Frappe Page and call the engines in it | Go/no-go on a one-day spike | 0.5 to 1 wk |
| **1. Shell + saved runs** | `jj_gst` app on a bench; the existing UI as a Frappe Page (single-file build served as app asset); `GST Client`, `Client GSTIN`, `Reco Run` + `Source File` + `Workpaper` DocTypes; "Save to server / Open from server" replaces drag-and-drop of workpapers (old workpapers still importable); J&J branding of desk and login | A preparer logs in, picks a client and GSTIN, runs an Input Reco, saves and reopens it from the server | 3 to 4 wks |
| **2. Roles, workflow, periods** | Roles and User Permissions; workflow Draft→Prepared→Reviewed→Signed off; `GST Period` lock; `Reviewer Note` (in-app, still synced with Excel columns); dashboards (period status board, client list with open items) | A reviewer can review and a partner can sign off a period; the audit trail shows who did what | 3 to 4 wks |
| **3. Client packs + filing on Frappe** | `FrappeStore` implementing `ClientStore`; filing tab reads/writes rows from DocTypes; `Client Confirmation` DocType + Print Formats for pre-GSTR-1 and pre-3B PDFs; email sending and reply tracking; scheduler for due-date reminders | A pack is generated, emailed, confirmed and attached to the period | 4 to 6 wks (overlaps the filing roadmap; most of the engine work is already planned on `feature/filing`) |
| **4. ERPNext connector** (optional) | API pull from client ERPNext into the register shape; mapping UI; sync status | One real ERPNext client reconciled without file exports | 2 to 3 wks per source system (ERPNext first) |
| **5. Hardening** | Backups and restore drill, load test with a 50k-document client (engine runs under 1 s in Node today; browser time to confirm), permissions review, pen-test checklist, DPDP documentation, staff training | Production go-live | 2 to 3 wks |

Total: about **15 to 22 weeks** for phases 0 to 3 and 5 (phase 4 optional), versus an additional 8 to 12 weeks if the engines were rewritten in Python (not recommended).

## 11. Key risks and how to handle them

1. **Scope split with the filing tool.** Filing is being built now. Mitigation: it already stores through `ClientStore`; do not touch that seam until phase 3.
2. **Backward compatibility** (standing rule). The Frappe `Reco Run` stores the same `_JJState` JSON with `v`/`app` fields, and the existing `MIGRATIONS` run on import. Compat fixtures (`test/workpapers/vX.YY`) keep guarding it.
3. **Engine location.** Browser-side is simplest and keeps raw files local until "save". Server-side parsing (Node) is only needed for background jobs (scheduled pulls, email-in files). Decide per feature; do not run two copies of the matching logic.
4. **Two codebases to maintain** (offline HTML plus Frappe app). Mitigation: shared `core` package built from `loader/src` and consumed by both; the Frappe app repo contains only DocTypes, pages, print formats, hooks.
5. **Frappe version drift and upgrades.** Pin the version and use staging before upgrades.
6. **Browser-only advantages lost** (works offline, zero hosting). Keep the standalone edition.
7. **Excel as the preparers' working surface.** They edit reasons and notes in Excel today. Phase 1 and 2 must support the round trip (export, edit, re-import) or adoption will stall.

## 12. Open questions for Tobin

1. Is the target **internal use only** (firm staff) or eventually **client-facing** logins?
2. Frappe Cloud or self-hosted, and is there a preferred Indian region?
3. How many users and clients in the first year (affects plan size and per-client permissions design)?
4. Are any clients on ERPNext today, or is that purely aspirational?
5. Should the offline HTML edition stay supported long term?
6. Comfort with client data on a cloud server: does the engagement letter need updating first?
7. Start timing: after go-live testing, or run the phase-0 spike in parallel?

## 13. Suggested next step

A **one-day spike** (phase 0): build the current loader as-is into a minimal Frappe app on a free or trial site, with one DocType (`Reco Run`) and a "Save to server / Open" button. It answers the biggest unknowns (does the single-file build behave in a Frappe Page, how large workpapers upload, session and CSP handling) before any commitment.
