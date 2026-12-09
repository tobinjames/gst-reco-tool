// "GSTR-9 explained": a plain-language guide to the annual return for FY 2025-26, table by table, written from the ICAI
// Technical Guide on GST Annual Return (Form GSTR-9), November 2026 edition (page numbers in brackets refer to it).
// Shown as its own section of Help & guide (#help/h-gstr9). Update it when a new edition of the guide comes out.

export const GSTR9_GUIDE_EDITION = 'ICAI Technical Guide on GSTR-9, November 2026 edition (FY 2025-26)';

export function gstr9HelpHtml(): string {
  return `
  <section id="h-gstr9">
    <h2>GSTR-9 explained (FY 2025-26)</h2>
    <p>This page explains the annual return in plain words: what each table asks for, where the figure comes from, and the traps. It follows the <b>${GSTR9_GUIDE_EDITION}</b>; page numbers in brackets point to that guide. The legal terms are used only where they decide the answer.</p>

    <h3>What GSTR-9 is</h3>
    <p>GSTR-9 is a once-a-year summary of everything you reported during the year in your monthly or quarterly returns: sales (from GSTR-1), tax paid and input tax credit (from GSTR-3B), and what the suppliers reported to you (GSTR-2B). It does not replace those returns. It puts the year in one place, so that you and the department can see whether the pieces agree.</p>
    <ul>
      <li><b>Who files:</b> every regular taxpayer whose aggregate turnover for the year is <b>more than ₹2 crore</b>. Up to ₹2 crore, filing is optional (Notification 15/2025-CT). Turnover is counted for the whole PAN, so if the PAN crosses ₹2 crore, every GSTIN under it files, even one with no business (a "nil" return) (p.9).</li>
      <li><b>Who does not:</b> composition dealers (they file GSTR-9A), Input Service Distributors, TDS / TCS deductors, casual and non-resident taxable persons.</li>
      <li><b>Due date:</b> 31 December 2026 for FY 2025-26. The portal opens the form only after every GSTR-1 / IFF / GSTR-1A and GSTR-3B of the year is filed (p.8-9).</li>
      <li><b>No second chance:</b> once filed, GSTR-9 cannot be revised. It also cannot be filed more than three years after the due date (section 44(2); the portal enforces this) (p.8-9).</li>
      <li><b>GSTR-9C</b> (the reconciliation with the audited accounts) is needed above ₹5 crore and is self-certified.</li>
      <li><b>Late fee</b> (section 47(2), per day, CGST + SGST each): turnover up to ₹5 crore ₹25 each, capped at 0.02% of turnover each; ₹5-20 crore ₹50 each, same cap; above ₹20 crore ₹100 each, capped at 0.25% each (p.31). The fee runs until both GSTR-9 and, where needed, GSTR-9C are filed (Circular 246/03/2025).</li>
    </ul>

    <h3>The one rule to remember: the year of the transaction</h3>
    <p>Tables 4 to 8 are about <b>this year's</b> transactions only. Something that belongs to this year but was reported in next year's returns goes in the separate Part V (Tables 10 to 14). Something that belongs to last year but was reported in this year's returns is kept out of this year's figures, with one exception for input tax credit (Table 6A1) (p.10).</p>
    <p>"Next year's returns" means only the returns for <b>April to October 2026, filed by 30 November 2026</b>. That is the last date to claim credit for FY 2025-26 (section 16(4)) (p.12, 84, 92).</p>

    <h3>Part I: basic details (Tables 1 to 3)</h3>
    <p>Financial year, GSTIN, legal and trade name. Filled by the portal.</p>

    <h3>Part II: sales (Tables 4 and 5)</h3>
    <p>The portal fills these from GSTR-1, IFF and GSTR-1A. If you change a figure the portal filled, the portal shows it in <b>red</b>, so a reviewer can see what was edited (p.10).</p>
    <table>
      <tr><th>Table</th><th>What goes here</th><th>Watch out for</th></tr>
      <tr><td>4A</td><td>Sales to unregistered buyers (B2C), with tax</td><td>Advances adjusted against these invoices</td></tr>
      <tr><td>4B</td><td>Sales to registered buyers (B2B), with tax</td><td>Credit notes and amendments go separately in 4I to 4L, not netted off</td></tr>
      <tr><td>4C / 4D / 4E</td><td>Exports with tax paid, supplies to SEZ with tax paid, deemed exports</td><td>Exports without tax go in 5A / 5B</td></tr>
      <tr><td>4F</td><td>Advances received on which tax was paid, but no invoice yet</td><td>Net of advances adjusted</td></tr>
      <tr><td>4G</td><td>Your purchases on which <b>you</b> pay tax under reverse charge (RCM)</td><td>Must match what you paid in 3B Table 3.1(d)</td></tr>
      <tr><td>4G1</td><td>For an e-commerce operator: sales on which it pays tax for the seller (section 9(5)), now including local delivery services from 22 September 2025</td><td>Only the operator fills this</td></tr>
      <tr><td>4I to 4L</td><td>Credit notes (minus), debit notes (plus), upward and downward amendments, for 4B to 4E</td><td>Netting is not allowed</td></tr>
      <tr><td>4N</td><td>Total on which tax is payable</td><td>This is the base for "tax payable" in Table 9</td></tr>
      <tr><td>5A / 5B</td><td>Exports and SEZ supplies without tax (under LUT / bond)</td><td></td></tr>
      <tr><td>5C</td><td>Your sales on which the <b>buyer</b> pays tax under RCM</td><td></td></tr>
      <tr><td>5C1</td><td>For a seller on an e-commerce platform: sales on which the operator paid the tax under section 9(5)</td><td>New since FY 2024-25</td></tr>
      <tr><td>5D / 5E / 5F</td><td>Exempt, nil-rated and non-GST supplies</td><td>Optional; 5D and 5E may be shown together in 5D. From 22 September 2025, individual life and health insurance is exempt</td></tr>
      <tr><td>5H to 5K</td><td>Credit / debit notes and amendments for 5A to 5F</td><td>Optional</td></tr>
      <tr><td>5N</td><td>Total turnover, including advances</td><td>Should tie to the turnover in the books (that is what GSTR-9C checks)</td></tr>
    </table>
    <p><b>Rate changes in the year.</b> Many rates changed from <b>22 September 2025</b> and for tobacco products from 1 February 2026. Keep sales before and after the change apart where the rate differs, especially in Table 17 (p.5-7, 13).</p>

    <h3>Part III: input tax credit (Tables 6, 7 and 8)</h3>
    <p>This is where most mistakes happen. Think of it in three steps: what credit you <b>took</b> (Table 6), what you <b>gave back</b> (Table 7), and how that compares with what your <b>suppliers reported</b> (Table 8).</p>
    <h4>Table 6: credit taken</h4>
    <table>
      <tr><th>Table</th><th>What goes here, in plain words</th></tr>
      <tr><td>6A</td><td>All credit you claimed in this year's GSTR-3B (Table 4A). Filled by the portal; it includes last year's bills you claimed this year.</td></tr>
      <tr><td>6A1</td><td>Credit on <b>last year's</b> bills that you claimed for the first time in this year's 3B (for example a March 2025 bill claimed in April 2025). Reported in full, and also a non-rule-37 reclaim of last year's credit. <b>Not</b> a rule 37 / 37A reclaim, which goes to 6H (p.10, 62-65).</td></tr>
      <tr><td>6A2</td><td>6A minus 6A1: this year's own credit. Worked out by the portal.</td></tr>
      <tr><td>6B</td><td>This year's credit on normal purchases from registered suppliers (and services from SEZ), split into inputs, capital goods and input services</td></tr>
      <tr><td>6C / 6D</td><td>Credit on purchases where you paid tax under RCM: from unregistered (6C) and registered (6D) suppliers</td></tr>
      <tr><td>6E</td><td>IGST credit on imports of goods (and goods from SEZ), split into inputs and capital goods</td></tr>
      <tr><td>6F / 6G</td><td>Import of services (RCM); credit received from an Input Service Distributor</td></tr>
      <tr><td>6H</td><td>Credit you <b>reclaimed</b> this year. A reclaim under rule 37 / 37A (you paid the supplier, or the supplier filed) always goes here, even if the bill is from last year (p.11).</td></tr>
      <tr><td>6J</td><td>6I minus 6A2. Should be <b>zero</b>. If not, the split in 6B to 6H is wrong somewhere. One known exception is described below.</td></tr>
      <tr><td>6K / 6L</td><td>Transition credit (TRAN-1 / TRAN-2)</td></tr>
      <tr><td>6M</td><td>Only credit taken through forms ITC-01, ITC-02 and ITC-02A (p.11)</td></tr>
      <tr><td>6O</td><td>Total credit taken</td></tr>
    </table>
    <p>Optional: you may put input services together with inputs in 6B, 6C and 6D (p.108). The split between <b>inputs and capital goods is required</b>.</p>
    <p><b>The 6J exception.</b> If last year's credit was claimed this year (6A1) and then reversed this year, that reversal does <b>not</b> go in Table 7, because Table 7 is for this year's credit only (GSTN FAQ of 4 December 2025). This leaves a difference in 6J. Some practitioners instead show the reversal in Table 7 to keep 6J at zero. The guide records both views; whichever you follow, explain it in GSTR-9C (p.63-66).</p>

    <h4>Table 7: credit given back (reversed)</h4>
    <table>
      <tr><th>Table</th><th>Reason for reversal</th></tr>
      <tr><td>7A</td><td>Rule 37: supplier not paid within 180 days</td></tr>
      <tr><td>7A1</td><td>Rule 37A: supplier did not file GSTR-3B / pay the tax (new row)</td></tr>
      <tr><td>7A2</td><td>Rule 38: banks and financial institutions opting for 50% credit (new row)</td></tr>
      <tr><td>7B</td><td>Rule 39: credit note received by an ISD</td></tr>
      <tr><td>7C / 7D</td><td>Rules 42 / 43: share of common credit used for exempt or personal purposes (inputs and services / capital goods)</td></tr>
      <tr><td>7E</td><td>Section 17(5): blocked credit (cars, food, club fees, construction of a building and so on)</td></tr>
      <tr><td>7F / 7G</td><td>Reversal of TRAN-1 / TRAN-2 credit</td></tr>
      <tr><td>7H</td><td>Any other reversal, for example ITC-03, or credit reversed because goods had not arrived</td></tr>
      <tr><td>7J</td><td>Net credit available: 6O minus 7I</td></tr>
    </table>
    <p>Rows must be filled reason by reason; putting everything in 7H is no longer allowed (p.11, 76-79). Show a reversal only if the credit was included in Table 6; otherwise it would be counted twice (p.76).</p>
    <p><b>Construction of buildings.</b> The Finance Act 2025 changed section 17(5)(d) from "plant or machinery" to "plant <b>and</b> machinery", <b>retrospectively from 1 July 2017</b>. This undoes the Supreme Court's Safari Retreats ruling. Credit claimed on building an immovable property on the strength of that ruling should be reviewed and reversed in 7E (p.7).</p>

    <h4>Table 8: your credit compared with what suppliers reported</h4>
    <table>
      <tr><th>Table</th><th>What it is</th></tr>
      <tr><td>8A</td><td>Credit shown in your GSTR-2B Table 3(I) for this year's bills (normal purchases, including from e-commerce operators). Filled by the portal and cannot be changed. It includes this year's bills that the supplier reported late, in next year's 2B up to October (p.82-85).</td></tr>
      <tr><td>8B</td><td>Equal to 6B (reclaims in 6H are no longer added) (p.83-84)</td></tr>
      <tr><td>8C</td><td>This year's credit on normal purchases claimed for the <b>first time</b> in next year's 3B (April to October 2026, filed by 30 November 2026). <b>Not</b> a reclaim (p.84-85).</td></tr>
      <tr><td>8D</td><td>8A minus (8B + 8C). Positive: credit available that you did not take. Negative: you took more than suppliers reported; be ready to explain (p.85-86).</td></tr>
      <tr><td>8E / 8F</td><td>Out of a positive 8D: credit available but not taken (8E) and credit not allowed to you (8F). These amounts lapse.</td></tr>
      <tr><td>8G</td><td>IGST paid on imports of goods this year (from the bills of entry)</td></tr>
      <tr><td>8H / 8H1</td><td>Of that, credit taken this year (8H = 6E) and credit taken next year, April to October (8H1) (p.87)</td></tr>
      <tr><td>8I / 8J</td><td>Import IGST never taken: G minus (H + H1). It lapses.</td></tr>
      <tr><td>8K</td><td>Total credit that lapses: 8E + 8F + 8J</td></tr>
    </table>
    <p><b>8A and IMS.</b> From FY 2025-26, the Table 8A download from the GSTR-9 dashboard has a column "Actual ITC amount considered for 8A Summary computation". For an amended bill it shows only the difference (100 changed to 120 shows 20). For a credit note it shows only what was actually reduced in your 3B after your IMS choice. If you said "no reduction" because you had already reversed the credit, it shows nil (p.11-12, 83). Use that column, not the bill amounts, to explain 8D.</p>

    <h3>Part IV: tax paid (Table 9)</h3>
    <p>Table 9 compares the tax you <b>should</b> have paid with what you <b>did</b> pay. "Paid" (in cash and through credit) is filled from your 3B and cannot be changed. "Payable" is filled from the net liability in 3B Table 6.1 (shown as zero if negative). You can and should change it so that it agrees with the tax on Table 4N. Interest and late fee paid during the year also go here. Any shortfall is paid with <b>DRC-03</b>, in cash or from the credit ledger; interest, late fee and penalty only in cash (p.15, 88-91).</p>

    <h3>Part V: this year's items reported in next year's returns (Tables 10 to 14)</h3>
    <table>
      <tr><th>Table</th><th>What goes here</th></tr>
      <tr><td>10</td><td>This year's sales, debit notes or upward amendments reported in next year's GSTR-1 / 1A / IFF, April to October 2026, filed by 30 November 2026</td></tr>
      <tr><td>11</td><td>This year's credit notes or downward amendments reported in that same window</td></tr>
      <tr><td>12</td><td>This year's credit that you reversed in next year's 3B (Table 4B), April to October 2026. It is <b>not</b> shown again in Table 7 (p.92).</td></tr>
      <tr><td>13</td><td>This year's credit that you <b>took</b> in next year's 3B (Table 4A), April to October 2026: first-time claims (the 8C and 8H1 amounts, and RCM / ISD credit), plus a reclaim of credit you took and reversed this year for a reason other than rule 37 / 37A (p.84, 93-94).</td></tr>
      <tr><td>14</td><td>The extra tax payable and paid because of Tables 10 and 11, with interest</td></tr>
    </table>

    <h3>How to report credit that moves between years: worked examples</h3>
    <p>From the guide's decision matrix (p.14-15). "This year" is FY 2025-26.</p>
    <table>
      <tr><th>What happened</th><th>Where it goes in this year's GSTR-9</th></tr>
      <tr><td>This year's bill, credit taken this year</td><td>6B</td></tr>
      <tr><td>Last year's bill, credit first taken in April-October 2025</td><td>6A1 only (not 6B to 6H)</td></tr>
      <tr><td>Last year's credit, reversed last year, reclaimed this year (not rule 37 / 37A)</td><td>6A1</td></tr>
      <tr><td>Last year's credit, reversed last year, reclaimed this year under rule 37 / 37A</td><td>6H</td></tr>
      <tr><td>This year's credit taken, reversed and reclaimed, all this year</td><td>6B, then Table 7, then 6H</td></tr>
      <tr><td>This year's credit taken and reversed this year, reclaimed next year (not rule 37 / 37A), for example goods arrived late</td><td>6B, 7H and Table 13. <b>Not 8C.</b> (Next year it goes in 6A1.)</td></tr>
      <tr><td>Same, but reversed and reclaimed under rule 37 / 37A</td><td>6B and 7A / 7A1. <b>Neither 8C nor 13.</b> (Next year it goes in 6H.)</td></tr>
      <tr><td>This year's bill, missed this year, first taken in April-October 2026</td><td>8C and 13 (imports: 8H1 and 13)</td></tr>
      <tr><td>Supplier reported this year's bill only in next year's 2B (by October), and you claimed it then</td><td>It is already in 8A; report it in 8C and 13. If not claimed, it stays in 8D (and 8E / 8F)</td></tr>
    </table>

    <h3>Part VI: other information (Tables 15 to 19)</h3>
    <ul>
      <li><b>15 Demands and refunds</b> (optional): refunds claimed, sanctioned, rejected and pending; demands raised, paid and pending.</li>
      <li><b>16 Composition purchases, deemed supplies and goods sent on approval</b> (optional).</li>
      <li><b>17 HSN summary of sales.</b> From FY 2025-26 the portal fills it from Table 12 of GSTR-1 / 1A. Check it against the books. Digits: <b>6 digits if last year's turnover was above ₹5 crore, 4 digits otherwise</b> (4 digits are compulsory for B2B sales). Report the same HSN on separate lines where its rate changed during the year, especially before and after 22 September 2025 (p.13, 101). The portal also gives an Excel "Download Table 12 of GSTR-1/1A HSN Details" with a Table 17 sheet.</li>
      <li><b>18 HSN summary of purchases</b> (optional).</li>
      <li><b>19 Late fee</b> payable and paid for the annual return.</li>
    </ul>

    <h3>Tables you may leave blank for FY 2025-26</h3>
    <p>5D to 5F and 5H to 5K, the input services split in 6B to 6D, 15A to 15G, 16A to 16C and 18. These remain optional under Notification 05/2026-CT (p.15, 108).</p>

    <h3>Before you file: a short checklist</h3>
    <ol>
      <li>All GSTR-1 / IFF / 1A and 3B of the year are filed. GSTR-1 and 3B of April to October 2026 are filed too, so Part V and 8C can be completed.</li>
      <li>Turnover in 5N agrees with the books, or every difference is known.</li>
      <li>6J is zero, or the difference is the known exception above.</li>
      <li>8D is positive or zero; if negative, you know why (supplier did not report, or a reclaim wrongly put in 8C).</li>
      <li>Every reversal is under its own rule in Table 7; nothing lumped into 7H.</li>
      <li>Credit on construction of buildings checked against the amended section 17(5)(d).</li>
      <li>Table 9 "payable" equals the tax on 4N; any shortfall paid by DRC-03 before filing.</li>
      <li>Table 17 has the right number of HSN digits and separate lines for rate changes.</li>
    </ol>

    <h3>Words used on this page</h3>
    <table>
      <tr><th>Term</th><th>Meaning</th></tr>
      <tr><td>GSTR-1 / IFF / 1A</td><td>Your monthly or quarterly sales return (IFF is the optional monthly upload for quarterly filers; 1A amends GSTR-1)</td></tr>
      <tr><td>GSTR-3B</td><td>Your monthly or quarterly summary return in which tax is paid and credit taken</td></tr>
      <tr><td>GSTR-2B</td><td>The fixed monthly statement of credit your suppliers reported for you</td></tr>
      <tr><td>IMS</td><td>Invoice Management System: where you accept, reject or keep pending the bills and credit notes suppliers report</td></tr>
      <tr><td>RCM</td><td>Reverse charge: the buyer pays the tax instead of the seller</td></tr>
      <tr><td>ISD</td><td>Input Service Distributor: an office that passes on credit to branches</td></tr>
      <tr><td>E-commerce operator, section 9(5)</td><td>Platforms that pay the tax on behalf of sellers for certain services (for example restaurant, passenger transport and, from 22 September 2025, local delivery)</td></tr>
      <tr><td>DRC-03</td><td>The form for paying tax, interest or penalty voluntarily</td></tr>
      <tr><td>Rule 37 / 37A</td><td>Credit reversed because the supplier was not paid within 180 days (37), or because the supplier did not file 3B (37A); taken again once that is fixed</td></tr>
      <tr><td>Rule 42 / 43</td><td>The share of common credit that belongs to exempt or personal use, worked out every month and trued up at year end</td></tr>
    </table>
    <p>How this tool fills each of these tables is explained under <a href="#help/h-annual" data-help="h-annual">Annual return</a>.</p>
  </section>`;
}
