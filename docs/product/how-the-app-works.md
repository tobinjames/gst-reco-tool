# How the app works (spec v1, draft for Tobin)

Status: draft 9 Dec 2026, written from the current tool (v0.20 on `main`) and Tobin's answers in the project thread. Mark up anything that is wrong; once agreed, this file is the rule book that every Claude Code session builds against, and code that disagrees with it is a bug.

## 1. Purpose

An internal tool for James & James staff to reconcile a client's GST returns with the books month by month, and to prepare and file GSTR-9 for the year. It exists to **cut manual work** and to **put the errors in front of the reviewer**. It is not a filing tool yet; monthly GSTR-1 / 3B filing comes later and will plug into the same case.

Who uses it: preparers (do the work) and reviewers (check exceptions, sign off). Clients do not use it.

## 2. The one idea: a case

Everything happens inside a **case**: one client GSTIN for one financial year.

- A case holds the files, the client set-up, every decision anyone made, reviewer notes and the sign-offs.
- A case is saved as **one file**: `<GSTIN>_<FY>_Case.xlsx`. It opens in Excel with a readable cover sheet (client, year, status by month and section, open exceptions, who saved it last), and it carries the full data in hidden sheets, as today's workpapers already do.
- To continue work later, open the case file. Nothing else is needed: no other workpapers, no re-uploading, no browser memory.
- Only one case is open at a time. Its name, year and save status are always visible in the top bar.

Today the same information is spread over four workpapers (ITC, Revenue, Flow, GSTR-9) plus choices kept in each user's browser. In the new design those workpapers become **reports exported from the case**, not the place where work is kept.

## 3. Screens and navigation

The app has a fixed left-hand menu inside a case. The order follows the work.

| Menu item | What it is for |
| --- | --- |
| Overview | Month grid for the year and the status of every section. The start point every time |
| Files | Every file in the case, what it was read as, which months it covers |
| Set-up | Client details, books source and column mapping, ledger roles, matching rules. Done once per client |
| Purchases (ITC) | GSTR-2B vs books, month by month: today's Input Reco |
| Sales | Books vs GSTR-1 vs GSTR-3B: today's Revenue reco |
| GST ledgers | Portal ledgers vs books GST accounts: today's GST ledger flow (only if those files are in the case) |
| Annual return | GSTR-9 / 9C built from the sections above, then the upload JSON |
| Review & export | Exceptions still open, reviewer notes, sign-off, export of reports and the case file |

Before a case is open, the start screen offers exactly two things: **Open a case file** and **Start a new case** (GSTIN and year). The four "what do you want to do" tabs go away.

### Overview: the month grid
Rows are April to March, then the next year's April to November under a separator ("Next year, for GSTR-9"). Columns are the inputs (GSTR-1, GSTR-2B, GSTR-3B, purchase books, sales books, portal ledgers) and the results (Purchases, Sales). Each cell shows one of: missing, loaded, needs a look (with a count), reviewed. Clicking a results cell opens that section on that month. This is how monthly reconciliation is navigated.

### Every section looks the same
1. **Status line**: ready / needs files (with what is missing and where to get it) / up to date / out of date (inputs changed since last look).
2. **Summary**: the few numbers that matter, each one clickable down to the items behind it.
3. **Exceptions**: a work queue of items that need a person, each with what is wrong, why the tool thinks so, a suggested action and the buttons to act. Items the tool resolved by itself are not in the queue.
4. **All items**: the full table with filters, for anyone who wants it.
5. **Mark reviewed** for the month or section, which records who and when.

A month picker sits at the top of Purchases and Sales; "Year" is one of its choices. Sales also has a **Month totals** view for the sections GSTR-1 reports only as monthly totals (B2CS, nil / exempt / non-GST, e-commerce): GSTR-1 total vs the books documents counted in that month, with add, remove and move.

## 4. Files: one upload for portal files, a named slot for each books file

Rule: **GST portal files go into one upload, and the tool identifies them. Books files go into a slot named for their kind, and the tool never guesses their kind.** Portal downloads have a fixed format (GSTN JSON, the 3B PDF layout, the portal ledger headings), so identifying them is certain. Books exports vary by software and by person, so the user says what they are.

**GST portal upload** (one drop area, many files at once): GSTR-1 (JSON or ZIP), GSTR-2B (JSON), GSTR-3B (PDF), electronic credit ledger, electronic cash ledger, liability register (Excel or CSV), GSTR-9 auto-drafted and Table 8A (JSON). Each file is listed with what it is and the months it covers.

- A file that is not a recognisable portal download is refused with the reason and, if it looks like a books file, "put it in the Purchase register slot" (or whichever fits). Nothing is accepted on a guess.
- A portal file of another GSTIN, or outside the case period, is refused. The case period is the FY plus the next year's April to November.
- **Next-year returns** (GSTR-1, GSTR-3B and GSTR-2B, April to November of the next year) are uploaded into the same case. They are kept apart from the year's own months and used only for GSTR-9: Table 8A/8C from 2B and 3B, Tables 10, 11, 12 and 13, and the checks on them. Following the ICAI guide (returns filed up to 30 November), the tables count the April to October periods. November is loaded and shown, but not counted, and the tool says so on the file.
- **Portal files are permanent**: a second file for a month already loaded is refused, unless the user chooses "Replace" and gives a reason (kept in history).

**Books slots** (each with "how to export this" from Tally, Zoho or Excel):

| Slot | Accepts | Covers |
| --- | --- | --- |
| Purchase register | Excel or CSV | any period |
| Sales register | Excel or CSV | any period |
| GL dump / day book | Excel or CSV | any period |
| Customer list / ledger master | Excel or CSV | not period-bound |

- The tool checks that the file can be read as that slot (for example, a purchase register needs supplier and tax columns after mapping) and says what is missing if not. It never moves a file to another slot.
- **Books files are replaceable**: a newer file replaces the older one after showing how many items change; the older file stays in history.

For both kinds:

1. The months a file covers are read from its content and shown on the Files screen and the Overview grid.
2. A file can be excluded with a reason instead of deleted; it stays listed and greyed.
3. Each section marks only the files it needs as required; the Overview shows which sections each missing file blocks.

**With a client folder** (section 7): the tool creates a `GST portal` subfolder (any portal file saved there is identified as above) and one subfolder per books slot (`Purchase register`, `Sales register`, `GL dump`, `Masters`). The same checks run when the case is opened. Files lying loose in the client folder are listed as "not in a folder the tool reads" and are not used.

## 5. Set-up (once per client, used everywhere)

- Client details, filing frequency (monthly or quarterly).
- Books source, chosen separately for purchases and for sales: the register, or the ledger dump with the chart of accounts (see `books-from-ledger-dump.md`). Never switched automatically. Column mapping is asked only for a layout the tool has not seen for this client.
- Ledger roles and GST accounts: one list, used by Purchases, Sales and GST ledgers. (Today the same choices are kept three times and can disagree.)
- Matching rules (catalogue in `matching-rules.md`): a preset (Standard by default), with tolerances and date window under "Advanced". One set for the case; a section may override only where the rule is genuinely different, and the override is shown on that section's status line.

Options appear in Set-up and nowhere else. Section screens do not carry settings.

## 6. Decisions

A decision is anything a person chooses: a manual match, keeping two items apart, a reason for a difference, marking ITC ineligible or blocked, tagging a supplier unregistered, a sales category, moving an entry to another month, a ledger role.

- Every decision is stored in the case once, with who, when and an optional remark, and it applies everywhere that item appears (one owner per decision).
- Decisions are listed in a **Decision log** (filter by section, month, user) and each can be undone.
- A decision is tied to a stable key (invoice, voucher, supplier), so it survives a corrected books file. A decision whose item disappeared is shown as "no longer applies", never dropped silently.
- Reviewer notes are separate from preparer remarks.

## 7. Saving

- **Save** (button and Ctrl+S) writes the case file. In Chrome and Edge, after the first save the app writes to the same file in place with no download dialog. In other browsers Save downloads the file.
- **Autosave draft**: the browser keeps a draft every minute. On reopening the app, it offers to restore an unsaved draft. The top bar always shows "Saved 10:42" or "Unsaved changes".
- **Export reports**: the current workpapers (ITC, Sales, GST ledger flow, GSTR-9 / 9C workbook) and the GSTR-9 JSON are produced from the case on request, in the formats reviewers use today.
- **Excel round trip**: a reviewer can work in an exported report (the yellow columns). Importing it back into the case shows what will change and asks before applying.

## 8. Predictability rules

1. Same case file + same app version = same numbers, on any computer.
2. Nothing hidden: the browser keeps only the draft and personal preferences (theme, last opened file). It never holds client decisions or settings.
3. One place for each setting and each decision.
4. Every number can be clicked down to the items and the source line in the file it came from.
5. Results update when files or decisions change; the status line says when something is out of date and what changed.
6. The case records the app version that last saved it. An older case is upgraded on opening, and the user is told. A case from a newer version is refused with "open it in the latest version".
7. Messages say what to do next in plain words, not what failed inside the tool.
8. Every action that changes numbers is in the Decision log or the Files history; nothing changes numbers without a trace.

## 9. Walk-through: a preparer with a full set of files

Files in hand: 12 GSTR-2B JSON, 12 GSTR-1 JSON, 12 GSTR-3B PDF, purchase register, sales register.

1. Start a new case: GSTIN and FY 2025-26.
2. Drop the 36 portal files into the GST portal upload in one go, and the two registers into the Purchase register and Sales register slots (or save them into the matching subfolders of the client folder). The months fill in the grid. If the registers are a layout new to this client, Set-up asks for the column mapping once.
3. Overview: Purchases and Sales show "needs a look" with counts per month.
4. Purchases, April: summary (ITC as per 2B, books, claimable), 6 exceptions. Work them: confirm two suggested matches, mark one supplier unregistered, note three for the client. Mark April reviewed. Move to May with the month picker.
5. Sales, the same way.
6. Save. Next day: open the case file and continue where the grid shows open months.
7. Reviewer opens the same case file, goes to Review & export, sees open exceptions and the decision log, adds notes, signs off months.
8. Annual return reads the reviewed months directly, shows the GSTR-9 tables with their sources and the cross-checks, then produces the upload JSON.

## 10. Existing workpapers

- Dropping an old ITC, Revenue, Flow or GSTR-9 workpaper into a new case imports its settings, decisions and source files (today's `state.ts` reader is kept for this). The import result lists what came in and anything it could not place.
- Old workpapers keep opening for as long as any client file of those versions exists (standing rule).

## 11. From today's screens to the new ones

| Today | New |
| --- | --- |
| Start screen with four task cards; tabs Input Reco, GST ledger flow, Revenue reco, Annual return | Start screen: open or start a case. Sections in a fixed menu inside the case |
| "Add files" step on each tab; files recognised by guessing, with a type picker to correct it | One Files screen per case: one upload for all portal files (identified with certainty), a named slot for each books file (never guessed) |
| "Client & year" step on each tab | Case creation and Set-up, once |
| "Settings" step on each tab, saved per tab in the browser | One set of matching rules in Set-up, stored in the case |
| Review matches, Compare invoices, sub-tabs per tab | Summary, Exceptions, All items, the same in every section |
| Download step per tab, then drop workpapers into Annual return | Save the case; Annual return reads the case directly; reports exported on request |
| Client checklist page and client pack zip | Overview month grid; the case file is the pack |
| Choices kept in the browser and copied into workpapers | Decisions in the case, with a Decision log |

## 12. Later phase (agreed, not in this build)

Tobin, 9 Dec 2026: these come after the restructure.

1. Carry forward into the next year's case: party mappings, ledger classes, GSTIN-to-customer links, URD tags, rule settings.
2. Reviewer sign-off per month, with a month lock and "changed after review" for later changes.
3. Materiality threshold: differences under a set amount accepted automatically and logged.
4. Monthly reviewer pack: open exceptions, decisions (who and why), sign-off status.
5. One case model shared with the monthly filing tool.
6. Parallel pilot of two or three real clients on the new screens against the current tool, with anonymised files kept outside the public repo.

## 13. Open questions for Tobin

1. Is one case per GSTIN per FY right, or do some clients need several GSTINs in one case?
2. Should the case file carry the source files (simplest, but larger: a big client's GL dump may push the file to tens of MB), or only the reconciled data with the source files kept beside it in a folder?
3. GST ledgers: is it part of the monthly routine or a year-end check only? (Decides whether it sits in the month grid.)
4. Review: is "mark reviewed" per month enough, or do reviewers approve individual exceptions?
5. Which reports must stay in today's exact Excel layout for reviewers, and which can change?
6. Anything in the current tool that staff rely on and that this spec drops?
