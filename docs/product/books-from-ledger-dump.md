# Books from the ledger dump (spec v1, draft for Tobin)

Status: draft 9 Dec 2026, from Tobin's description in the project thread. Some clients have no purchase or sales register; their only books data is the ledger dump (Tally day book or GL dump, Zoho detailed GL, ERPNext GL). This route turns the dump into purchase and sales documents that the matching rules in `matching-rules.md` can use.

## 1. Choosing the route

- In Set-up, the user chooses the books source **separately for purchases and for sales**: "Purchase register" or "Ledger dump", and "Sales register" or "Ledger dump". Any mix is allowed (for example purchases from the dump, sales from the register).
- The choice is explicit. The tool never switches to the dump on its own because a register is missing (today it does).
- The ledger-dump route needs two books files: the **ledger dump** (GL dump slot) and the **chart of accounts** (Masters slot: ledger name, group, and GSTIN where the books hold it).

## 2. Step 1: classify the accounts

The chart of accounts can come from any software (Tally, Zoho, ERPNext, Excel). The user maps its columns once per client (ledger name, group or account type, parent group, GSTIN, state), the same way registers are mapped today.

Classification is confirmed in two passes:

1. **Groups**: the tool lists every group in the chart of accounts with the class it proposes (Sales Accounts = sales, Purchase Accounts and Direct / Indirect Expenses = expense, Fixed Assets = fixed asset, Duties and Taxes = GST account by name, Sundry Debtors / Creditors = party, Bank and Cash = not in scope...). The user confirms or changes each group.
2. **Ledgers**: every ledger takes its group's class, and the tool shows where it has taken something different from its name (for example "Output IGST" under Duties and Taxes = GST output IGST; "Interest received" under Indirect Incomes = other income). The user confirms the list and changes any ledger, singly or in bulk.

| Class | Used for |
| --- | --- |
| Sales: taxable / export / SEZ / deemed export / nil / exempt / non-GST / not a supply | Sales documents and their category |
| Other income | Shown in the dashboard; not a supply unless reclassed |
| Expense (purchases and expenses) | In scope for 2B comparison |
| Fixed asset | In scope for 2B comparison, as capital goods |
| GST account: input CGST / SGST / IGST / cess | ITC lines |
| GST account: output CGST / SGST / IGST / cess | Output tax lines |
| GST account: RCM payable, electronic cash ledger, refund receivable, interest, late fee, penalty | GST ledger flow |
| Party: creditor / debtor | Supplier or customer of a voucher |
| Bank and cash, other balance-sheet | Not in scope |

Classes are stored once in the case and used by Purchases, Sales and GST ledgers (today three separate stores: ledger roles, revenue classes and GST account types).

Unclassified ledgers never block the work or saving (the case can be saved at any time). They are listed first as open exceptions, and their entries stay out of documents until they are classified.

## 3. Step 2: the books dashboard

After classification, before any matching, the user sees the books as the tool understands them:

- Total sales by category and month, with the sales accounts behind each figure.
- Sales accounts list: account, class, total, GST charged on it.
- Expense and fixed-asset accounts in scope: account, total, GST booked on it, share of entries with no GST.
- GST accounts: opening, debits, credits, closing, by head.
- Checks: entries posted to GST accounts with no purchase or sales leg; vouchers with GST but no party; ledgers still unclassified.

Every figure drills down to vouchers and lines.

## 4. Step 3: the GST ledger view (entry categories)

Every line posted to a GST account gets an **entry category**, proposed from the voucher type and the other accounts in the voucher. The user can change any line, or many at once with filters.

| Entry category | Meaning |
| --- | --- |
| Purchase | ITC on a purchase or expense |
| Purchase - RCM | Tax on reverse charge |
| Purchase return / debit note | ITC reduced |
| Sale | Output tax on a sale |
| Sale return / credit note | Output tax reduced |
| Tax payment (cash) | Deposit or payment from the cash ledger |
| Set-off | ITC used against output tax, and every journal that moves GST between GST accounts (including year-end transfers) |
| ITC reversal / reclaim | Rule-based reversal or reclaim |
| Refund | Refund claimed or received |
| Interest / late fee / penalty | Charged or paid |
| Opening / adjustment | Opening balance |
| Other | Not GST-related; excluded with a reason |

## 4a. Three layers of classification

Work happens in two passes: first map the books to the returns **as filed**, then decide how everything **should be reported** in GSTR-9. So each line or document carries three separate categories:

| Layer | Question it answers | Values | Set by |
| --- | --- | --- | --- |
| Entry category | What is this entry in the books? | The list above (purchase, sale, tax payment, set-off, refund...) | Proposed from the voucher, user can change |
| Filed-return category | How does it appear in the returns as filed? | Purchases: as in 2B and 3B (ITC availed, blocked 17(5), ineligible, reversed, not availed). Sales: as in GSTR-1 and 3B (B2B, B2CL, B2CS, export, SEZ, nil, exempt, non-GST) | Proposed from the matched 2B / GSTR-1 document and the books, user can change |
| GSTR-9 category | How should it be reported in the annual return? | Purchases: GSTR-9 Table 6 nature and treatment (`gstr9cat.json`). Sales: GSTR-9 Tables 4 to 5 and 10 to 11 | Auto-filled from the filed-return category and the rules, user can change; a change never alters the filed-return category |

The entry category drives the GST ledger flow; the filed-return category drives the matching with 2B, GSTR-1 and 3B; the GSTR-9 category drives the annual return. Where the GSTR-9 category differs from the filed-return category, the annual return shows it as a difference to be explained (an amendment through GSTR-9 or a later return).

All three can be changed in bulk with filters, and every change is in the decision log.

## 5. Step 4: building documents

- **Purchases**: one document per voucher that touches an in-scope expense or fixed-asset account, **with or without a supplier party**. Supplier = the creditor party; without one (cash and bank expenses), the expense ledger name is shown as the supplier and the document is matched on date and amount only; GSTIN from the chart of accounts; taxable value = the expense and asset legs; tax by head = the Purchase lines of that voucher; number = voucher reference, else voucher number. All in-scope expense and asset vouchers are documents, **including those with no GST booked and those with no supplier**, so that 2B items booked without credit are found (outcome "In 2B, booked without GST"). The user can exclude documents or change their category in bulk (by ledger, party, month, amount, search).
- **Sales**: one document per voucher that touches a sales account. Customer = the debtor party; GSTIN from the chart of accounts; category from the sales account's class unless the line's reconciliation category says otherwise; tax by head from the Sale lines.
- Every document links back to its voucher and lines, and every voucher that produced no document is listed with the reason.

## 6. Step 5: matching

The documents go through the same rules as register documents (`matching-rules.md`), plus the ledger-dump rules P4L and P8L, because dumps carry no supplier invoice numbers. The system also maps every 2B and GSTR-1 document to the voucher it was matched with, so the GST ledger view shows each line's 2B or GSTR-1 status.

## 7. What exists today and what changes

| Today | In this design |
| --- | --- |
| Dump used automatically when no register is loaded | Explicit choice per side in Set-up |
| Ledger master optional (`Customer list` file kind) | Chart of accounts required in the Masters slot |
| Three stores for ledger roles, revenue classes and GST account types, kept in step by `glshared.ts` | One account class per ledger in the case |
| "Check the GL dump" panel (ledgers, voucher types, vouchers, reconcile) | Becomes steps 1 to 4 of this route, with the dashboard added |
| Purchases only from vouchers that debit an input-tax account | All in-scope expense and asset vouchers, with or without GST |
| Flow rows chosen in the GST ledger flow tab | Entry category on each GST line, shared with matching and GSTR-9 |

## 8. Decided (Tobin, 9 Dec 2026)

1. Purchase documents include vouchers without a supplier; the user can exclude them or change their category in bulk.
2. GSTR-9 treatment is a separate category from the filed-return category: auto-filled, changeable by the user.
3. Unclassified ledgers do not block anything; work can be saved at any time.
4. Journals moving GST between GST accounts, year-end transfers included, are "Set-off".
5. The chart of accounts can come from any software: the user maps its columns, then confirms the group classes and the ledger classes the tool has taken.
