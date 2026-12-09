# Matching rules (spec v1, draft for Tobin)

Status: draft 9 Dec 2026. Written from the rules the tool runs today (`recon.ts` `pair`, `reconPurchases`, `reconSales`, `revenue/engine.ts`, `gstr9cat`), put into one numbered catalogue. Once agreed, every rule here has one code (P1, S4...) that appears on every matched item, in the settings and in the tests; the code is the only place a rule is defined.

## 1. Principles

1. **One ordered list per side.** Rules run in the order below; an item paired by an earlier rule is never re-paired by a later one.
2. **One to one.** One books document pairs with one return document, except the explicit total rules (P8, S7), which pair groups and say so.
3. **Every pair carries its rule code** (for example "P4 GSTIN + date + amount") and the amounts compared, so a reviewer can see why two items were paired.
4. **People first.** A user's decision (manual match, keep apart, category, treatment) is applied before any rule and no rule overrides it.
5. **Same inputs, same pairs.** Ties are broken by a fixed order (return period, then document date, then document number), never by file order.
6. **Notes never pair with invoices.** Credit and debit notes are matched only with notes, invoices only with invoices.
7. **Amendments count once.** Only the latest version of an amended 2B or GSTR-1 document takes part; superseded versions are shown but not matched.
8. **Rules can be switched off, not changed per client.** A client's settings choose a preset and may switch rules off or set tolerances; the logic of a rule is the same for everyone.

## 2. Common definitions

| Term | Definition |
| --- | --- |
| Invoice number | Compared after removing everything but letters and digits, upper case (`INV/23-24/0012` = `INV23240012`) |
| Digits of number | Only the digits, leading zeros removed (`INV/0012` → `12`) |
| Tail | Last 4 characters, or the trailing run of at least 3 digits |
| Amounts agree | Tax (IGST + CGST + SGST + cess) within tolerance, and taxable value within tolerance when the setting "compare taxable value and tax" is on |
| Tolerance | Rupees (default ₹1); rules marked "%" also allow a percentage of the amount (default 1%), whichever is larger |
| Date window | Days by which dates may differ for date-based rules (default ±3) |
| Books period | Document date |
| Return period | The period of the return the document was reported in |
| Supplier / customer key | GSTIN; for books lines without GSTIN, the GSTIN found under section 3.1 or 4.1 |

## 3. Purchases (books vs GSTR-2B)

### 3.1 Before matching

| Code | Step | Rule |
| --- | --- | --- |
| P-A | Scope | Only documents with tax are compared. Zero-tax lines, imports of services and RCM purchases are listed as "Not compared" with the reason |
| P-B | Unregistered suppliers | Suppliers tagged unregistered (with or without RCM) are left out of matching for all their documents |
| P-C | Supplier GSTIN for books lines without one | In this order: the user's choice; the ledger master or chart of accounts; the same name already carrying a GSTIN in the books; an exact normalised name in 2B; invoice number and amount agreeing with 2B documents of exactly one GSTIN. Approximate names are suggested, never applied |
| P-D | Next-year window | 2B of April to October of the next year is searched only for documents of this year not found in this year's 2B (ICAI rule) |

### 3.2 Pairing rules, in order

| Code | Name | Pairs when | Default |
| --- | --- | --- | --- |
| P0 | Your decision | Match code or keep-apart set by the user | always on |
| P1 | Invoice number | Same GSTIN, same invoice number, same document class | on |
| P2 | Digits of number | Same GSTIN, same digits, amounts agree (%) | on |
| P3 | Last digits | Same GSTIN, numbers share the tail, amounts agree (%) | on |
| P4 | GSTIN + date + amount | Same GSTIN, dates within the window, amounts agree | on |
| P5 | Number + amount, other GSTIN | Same invoice number, amounts agree, GSTINs differ (supplier booked under another registration). Automatic; can be switched off in Set-up | on |
| P6 | Bill of entry | Imports: same bill of entry number, amounts agree (no GSTIN) | on |
| P7 | Next-year 2B | Same as P1 to P4 against next year's 2B (P-D) | on |
| P8 | Supplier total | All remaining documents of one supplier add up to the same taxable value and tax on both sides | on |
| P9 | Suggestions | Near misses (amount outside tolerance, similar number) are offered to the user, never paired | on |

### 3.3 Outcome of each document

Matched; Matched - invoice no. differs (P2/P3/P4); Matched - supplier GSTIN differs (P5); Matched - supplier total (P8); Matched - in next FY 2B (P7); Matched - value difference (paired but amounts outside tolerance via P0); Matched - manual (P0); In books, not in 2B; In 2B, not in books; Not compared (with reason).

### 3.4 ITC treatment (separate from matching)

Matching says whether 2B and books agree; the filed-return category says how the credit was taken in 3B; the GSTR-9 category (nature and treatment) says how it should be reported in the annual return. The GSTR-9 category is auto-filled and the user can change it; see `books-from-ledger-dump.md` section 4a for the three layers, which apply to register documents too. Each item gets a nature (GSTR-9 Table 6 row) and a treatment from the existing list (`gstr9cat.json`): availed, reversed (rule 37, 37A, 38, 39, 42, 43, 17(5), other), ineligible, blocked 17(5), not availed, claimed in next FY, no ITC (unregistered), to classify.

| Code | Rule |
| --- | --- |
| T1 | The user's treatment wins |
| T2 | From the books: ITC type and status columns of the register, or the entry category of the GST line (ledger-dump route) |
| T3 | Blocked 17(5) suggested from supplier-name and ledger keywords (editable list in Set-up) |
| T4 | Capital goods when the books leg is a fixed-asset account |
| T5 | 2B-only items: "To classify" until someone decides |
| T6 | Claimable credit per head = the lower of books and 2B on matched, availed items; zero for ineligible, blocked or not availed |

## 4. Sales (books vs GSTR-1, then GSTR-1 vs GSTR-3B)

### 4.1 Before matching

| Code | Step | Rule |
| --- | --- | --- |
| S-A | Category | Every books document has one sales category: B2B, B2CL, B2CS, Export (with or without payment), SEZ (with or without payment), Deemed export, Nil rated, Exempt, Non-GST, Not a supply. Source: the user; then the account class (ledger-dump route) or the register's type column; then GSTIN present = B2B. For documents without a GSTIN the user sets the rule in Set-up: B2CL or B2CS by invoice value against the period's B2CL threshold (default), always B2CS, or follow how GSTR-1 reported them |
| S-A2 | Books without GSTINs | If no books sales document (or very few) carries a GSTIN, the tool treats it as a problem with the books report, says so, and opens a **party mapping** step before matching: each books customer is mapped to a GSTR-1 customer GSTIN. The tool proposes mappings (customer list or chart of accounts GSTIN; names learnt from invoice number and amount agreeing with GSTR-1; similar names), the user confirms one by one or in bulk, and the mapping is kept for the client. GSTR-1 itself carries no customer names, so where no proposal exists the screen also works the other way round: it lists every GSTR-1 customer GSTIN with its invoice count and value, and the user picks the matching customer from the ledger dump or sales register |
| S-B | Customer GSTIN | In this order: the user's choice; customer list or chart of accounts; the same name carrying a GSTIN in the books; invoice number and amount agreeing with GSTR-1 documents of exactly one GSTIN (applied or only suggested, per Set-up) |
| S-C | Next-year window | Documents of this year reported in next year's GSTR-1 (April to October) are found and shown as reported late |

### 4.2 Pairing rules for invoice-level sections (B2B, B2CL, exports, SEZ, credit and debit notes)

| Code | Name | Pairs when | Default |
| --- | --- | --- | --- |
| S0 | Your decision | Match code or keep-apart set by the user | always on |
| S1 | Invoice number | Same customer GSTIN (none for B2CL and exports), same number, same class | on |
| S2 | Digits of number | As P2 | on |
| S3 | Last digits | As P3 | on |
| S4 | GSTIN + date + amount | As P4 | on |
| S5 | Number + amount, other GSTIN | As P5 (wrong customer GSTIN reported). Automatic; can be switched off | on |
| S6 | Next-year GSTR-1 | As S1 to S4 against next year's GSTR-1 | on |

### 4.3 Sections without invoices

| Code | Section | Compared by |
| --- | --- | --- |
| S7 | B2CS | Month, rate and place of supply totals. Each books B2C document belongs to a B2CS month (its invoice month by default; the user can move it) |
| S8 | Nil, exempt, non-GST (Table 8) | Month totals by type |
| S9 | E-commerce 9(5) | Month totals |

### 4.4 GSTR-1 to GSTR-3B

| Code | Rule |
| --- | --- |
| S10 | Month by month per 3B table: 3.1(a) vs B2B + B2CL + B2CS + exports with payment + advances; 3.1(b) vs zero-rated; 3.1(c) vs nil and exempt; 3.1(e) vs non-GST; 3.1.1(ii) vs e-commerce |
| S11 | Quarterly filers: compared by quarter |
| S12 | Differences explained in order: RCM supplies, advances, months without a 3B, then by table; the rest is "not explained" |

**Month screen for summary-only sections.** B2CS, Table 8 (nil, exempt, non-GST) and e-commerce 9(5) are reported in GSTR-1 only as monthly totals, so Sales has a month screen for them: for each month, GSTR-1's total next to the books documents counted in it, with the difference. The user can add a books document to the month, remove one (it then counts in no month, and is listed as such) or move it to another month; the totals and the difference update at once, and each change is a decision in the log.

Timing differences between months of the same year are not reconciling items in the year statement; they show only in the month views.

### 4.5 Outcome of each document

Matched; Matched - invoice no. differs; Matched - GSTIN differs; Matched - reported in next FY; Matched - value difference; Matched - manual; In books, not in GSTR-1; In GSTR-1, not in books; counted in a month total (B2CS, Table 8, 9(5)).

## 5. Presets

| Preset | Rules on | Tolerance | % | Date window | Compares |
| --- | --- | --- | --- | --- | --- |
| Strict | P0/S0, P1/S1, P6 | ₹1 | 0% | 0 days | taxable value and tax |
| Standard (default) | all | ₹1 | 1% | ±3 days | taxable value and tax |
| Lenient | all | ₹10 | 2% | ±7 days | taxable value and tax |

## 6. Ledger-dump route

When a side's books come from the ledger dump (see `books-from-ledger-dump.md`), documents have no supplier invoice number (the voucher number or reference is used), so P1 to P3 rarely apply. The same rules run, and two more are added before P8:

| Code | Name | Pairs when |
| --- | --- | --- |
| P4L | Party + date + amount | The party's GSTIN (from the chart of accounts) or name, dates within the window, amounts agree. Documents with no supplier party match on date and amount only, and are shown as such |
| P8L | Party-month total | A party's documents in one month add up to its 2B (or GSTR-1) documents of that month. Paired automatically but marked **to confirm**: they appear in a review list where the user confirms or breaks them, one by one or in bulk |

## 7. Changing a rule

A rule changes only through a pull request that updates this file, the rule's tests and the golden snapshots in the same change, and adds a line to `docs/HANDOVER.md`. New rules get a new code; codes are never reused.

## 8. Decided (Tobin, 9 Dec 2026)

1. P5 and S5 (same number, different GSTIN) pair automatically; the user can switch them off.
2. P8 (supplier total) is on in Standard.
3. Without a GSTIN, B2CL or B2CS follows a rule the user sets (by value, always B2CS, or as in GSTR-1). Books with no GSTINs at all get a party mapping step to GSTR-1 customers first.
4. P8L (party-month total) pairs, marked "to confirm", with a review list for bulk confirmation.
