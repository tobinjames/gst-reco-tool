"""GSTR-9 category sheets of the ITC reconciliation workbook (Dec 2026): Lists (the pick lists and what each treatment means),
GSTR9_Bridge (credit as classified vs GSTR-3B, by head and by month) and RAW_3B (the GSTR-3B Table 4 figures the Loader reads
from the PDFs). Called by build_itc_template.py before the B2 re-layout; the loader writes only the month labels (bridge) and RAW_3B."""
import json, os
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import PatternFill, Font

HERE = os.path.dirname(os.path.abspath(__file__))
CAT = json.load(open(os.path.join(HERE, '..', 'loader', 'src', 'gstr9cat.json')))
NATURES = [f"{n['code']} {n['text']}" for n in CAT['natures']]
TREATS = CAT['treatments']
NREC = 20000
# legacy (pre-B2) coordinates; the re-layout moves every cell one column right and two rows down
BRIDGE_MONTH_ROW = 50   # first of the 12 month rows (legacy row)
SUMMARY_MONTH_ROW = 40  # ITC_Summary: first of the 12 month rows (legacy row)


def rg(col):
    return f"Recon_Purchases!${col}$16:${col}${NREC}"


def build(wb, S):
    """S: style helpers from build_itc_template (cell, title, fonts, fills, NUM, center, wrap, CL)"""
    cell, title, CL, NUM = S['cell'], S['title'], S['CL'], S['NUM']
    f_norm, f_bold, f_sub, f_hdr, f_input = S['f_norm'], S['f_bold'], S['f_sub'], S['f_hdr'], S['f_input']
    fill_hdr, fill_sub, fill_input, center, wrap = S['fill_hdr'], S['fill_sub'], S['fill_input'], S['center'], S['wrap']

    # ------------------------------------------------------------ Lists (hidden)
    ls = wb.create_sheet('Lists')
    for j, h in enumerate(['Treatment', 'Table 6/8/13 key (* = the nature\'s own; 13* = next-FY claim: 8C for 6B, 8H1 for 6E, else 13)', 'Table 7 key', 'Net credit (1 taken, 0 none / taken and reversed, -1 earlier-year reversal)', '', 'Nature']):
        if h:
            cell(ls, f'{CL(j + 1)}1', h, f_hdr, fill_hdr, align=center)
    for i, t in enumerate(TREATS):
        r = 2 + i
        key = t.get('key')
        cell(ls, f'A{r}', t['label'])
        cell(ls, f'B{r}', '*' if key is None else ('-' if key == '' else key))
        cell(ls, f'C{r}', t.get('t7') or None)
        cell(ls, f'D{r}', t['net'])
    for i, n in enumerate(NATURES):
        cell(ls, f'F{2 + i}', n)
    cell(ls, 'G1', 'GSTR-3B line of a reversal (4B1 rules 38, 42, 43, 17(5); 4B2 others)', f_hdr, fill_hdr, align=center)
    cell(ls, 'H1', 'Reversal rules (drop-down of the Reversals sheet)', f_hdr, fill_hdr, align=center)
    rev_rows = [i for i, t in enumerate(TREATS) if t.get('rev')]
    assert rev_rows == list(range(rev_rows[0], rev_rows[-1] + 1)), 'reversal treatments are listed together'
    for i, t in enumerate(TREATS):
        if t.get('rev'):
            cell(ls, f'G{2 + i}', '4B' + t['rev'])
    for k, i in enumerate(rev_rows):
        cell(ls, f'H{2 + k}', TREATS[i]['label'])
    cell(ls, 'I1', 'Credit taken in 3B 4A (1 yes, 0 no)', f_hdr, fill_hdr, align=center)
    for i, t in enumerate(TREATS):
        cell(ls, f'I{2 + i}', 1 if t['taken'] else 0)
    for j, h in enumerate(['Correct position', 'Not allowable (1 yes)', '3B 4B line of the reversal (1 = 4B(1), 2 = 4B(2))', 'Meaning']):
        cell(ls, f'{"KLMN"[j]}1', h, f_hdr, fill_hdr, align=center)
    for i, p in enumerate(CAT['positions']):
        cell(ls, f'K{2 + i}', p['label'])
        cell(ls, f'L{2 + i}', 1 if p['excl'] else 0)
        cell(ls, f'M{2 + i}', p.get('line') or None)
        cell(ls, f'N{2 + i}', p['note'])
    REV_LIST = f'=Lists!$H$2:$H${1 + len(rev_rows)}'
    for c, w in zip('ABCDEFGHIJKLMN', [44, 30, 12, 40, 3, 60, 30, 44, 18, 3, 30, 14, 20, 80]):
        ls.column_dimensions[c].width = w
    ls.sheet_state = 'hidden'

    # ------------------------------------------------------------ RAW_3B
    r3 = wb.create_sheet('RAW_3B')
    title(r3, 'RAW 3B', 'GSTR-3B Table 4 (eligible ITC) read by the Loader from the GSTR-3B PDFs of the year. Key = 3B table (4A1-4A5, 4B1, 4B2, 4D1, 4D2).')
    hd = ['Key (3B table)', 'Taxable', 'Central Tax', 'State/UT Tax', 'Integrated Tax', 'Cess', 'Return FY', 'Return period', 'ARN date', '3B label', 'Source file']
    for j, (h, w) in enumerate(zip(hd, [12, 10, 14, 14, 14, 12, 10, 11, 11, 40, 24])):
        cell(r3, f'{CL(j + 1)}5', h, f_hdr, fill_hdr, align=center)
        r3.column_dimensions[CL(j + 1)].width = w
        c = r3[f'{CL(j + 1)}6']
        c.font = f_norm
        if 2 <= j + 1 <= 6:
            c.number_format = NUM
    r3.row_dimensions[5].height = 30
    r3.freeze_panes = 'A6'
    r3.auto_filter.ref = 'A5:K5'

    # ------------------------------------------------------------ Reversals (lines not tied to an invoice)
    rv = wb.create_sheet('Reversals')
    title(rv, 'Reversals', 'Reversals of credit that are not tied to one invoice (proportional reversal under rule 42 / 43, rule 37 interest-free instalments, section 17(5) clean-up ...). One line per month and rule. They feed GSTR9_Bridge (GSTR-3B 4B) and the annual return (Table 7 / 12). Whole-invoice reversals are set on the invoice (treatment), not here. Rule 42 worked out on the Rule42 sheet is added automatically: do not type it here as well.')
    for j, (h, w) in enumerate(zip(['Month', 'Rule', 'Narration', 'CGST', 'SGST', 'IGST', 'Cess', 'Total', 'Table 7 / 12 key', 'GSTR-3B line'],
                                   [11, 40, 40, 14, 14, 14, 12, 14, 12, 12])):
        cell(rv, f'{CL(j + 1)}5', h, f_hdr, fill_hdr, align=center)
        rv.column_dimensions[CL(j + 1)].width = w
    NREV = 100
    for r in range(6, 6 + NREV):
        for j in range(7):
            cell(rv, f'{CL(j + 1)}{r}', None, f_input, fill_input, NUM if j >= 3 else None)
        cell(rv, f'H{r}', f'=SUM(D{r}:G{r})', f_norm, None, NUM)
        cell(rv, f'I{r}', f'=IF(B{r}="","",IFERROR(INDEX(Lists!$C$2:$C$40,MATCH(B{r},Lists!$A$2:$A$40,0))&"",""))', f_norm)
        cell(rv, f'J{r}', f'=IF(B{r}="","",IFERROR(INDEX(Lists!$G$2:$G$40,MATCH(B{r},Lists!$A$2:$A$40,0))&"",""))', f_norm)
    rv.freeze_panes = 'A6'
    rv.auto_filter.ref = f'A5:J{5 + NREV}'

    # ------------------------------------------------------------ Rule42 (provisional monthly reversal and the annual true-up)
    r4 = wb.create_sheet('Rule42')
    title(r4, 'Rule42', 'Rule 42 CGST Rules: credit on inputs and input services used for taxable and exempt / non-business supplies. A: exempt and total turnover of each month. B: the monthly reversal by head (T, T3 and the month come from the invoices; T1, T2, T4 are yours). C: the final calculation for the year, the difference to the monthly reversals, and when to settle it.')
    for c, w in zip('ABCDEFGHIJKLMNO', [26, 11, 13, 14, 14, 14, 14, 14, 14, 14, 11, 14, 14, 16, 40]):
        r4.column_dimensions[c].width = w
    # where the figures come from (drop-downs): turnover from GSTR-3B Table 3.1 or typed; T from the invoices or GSTR-3B 4A
    cell(r4, 'A4', 'Turnover (E, F) from', f_bold, fill_sub)
    cell(r4, 'B4', 'GSTR-3B', f_input, fill_input)
    cell(r4, 'D4', 'T from', f_bold, fill_sub)
    cell(r4, 'E4', 'Invoices', f_input, fill_input)
    cell(r4, 'F4', 'A month without a GSTR-3B loaded uses your own figures (turnover) or the invoices (T).', f_sub, border=False)
    cell(r4, 'A5', 'A. Turnover of the month. E = GSTR-3B 3.1(c) nil / exempt + 3.1(e) non-GST; F = 3.1(a) + (b) + (c) + (e)', f_bold, fill_sub)
    for j, h in enumerate(['Month', 'Period', 'E: exempt supplies (used)', 'F: total turnover (used)', 'E / F', 'E: yours', 'F: yours', 'E: from GSTR-3B', 'F: from GSTR-3B']):
        cell(r4, f'{CL(j + 1)}6', h, f_hdr, fill_hdr, align=center)
    r4.row_dimensions[6].height = 40
    r3b = lambda key, r: (f'SUMIFS(RAW_3B!$B$6:$B$2000,RAW_3B!$A$6:$A$2000,"{key}",RAW_3B!$H$6:$H$2000,SUBSTITUTE(B{r},"/",""))')
    for i in range(12):
        r = 7 + i
        cell(r4, f'A{r}', None)
        cell(r4, f'B{r}', None)
        has3b = f'COUNTIF(RAW_3B!$H$6:$H$2000,SUBSTITUTE(B{r},"/",""))>0'
        cell(r4, f'C{r}', f'=IF(AND($B$4="GSTR-3B",{has3b}),H{r},F{r})', f_norm, None, NUM)
        cell(r4, f'D{r}', f'=IF(AND($B$4="GSTR-3B",{has3b}),I{r},G{r})', f_norm, None, NUM)
        cell(r4, f'E{r}', f'=IF(D{r}>0,C{r}/D{r},0)', f_norm, None, '0.00%')
        cell(r4, f'F{r}', None, f_input, fill_input, NUM)
        cell(r4, f'G{r}', None, f_input, fill_input, NUM)
        cell(r4, f'H{r}', f'=IF(B{r}="",0,{r3b("3.1c", r)}+{r3b("3.1e", r)})', f_norm, None, NUM)
        cell(r4, f'I{r}', f'=IF(B{r}="",0,{r3b("3.1a", r)}+{r3b("3.1b", r)}+{r3b("3.1c", r)}+{r3b("3.1e", r)})', f_norm, None, NUM)
    cell(r4, 'A19', 'Total', f_bold, fill_sub)
    cell(r4, 'B19', None, f_bold, fill_sub)
    cell(r4, 'C19', '=SUM(C7:C18)', f_bold, fill_sub, NUM)
    cell(r4, 'D19', '=SUM(D7:D18)', f_bold, fill_sub, NUM)
    cell(r4, 'E19', '=IF(D19>0,C19/D19,0)', f_bold, fill_sub, '0.00%')
    cell(r4, 'A21', 'B. Monthly reversal (rule 42(1)), by head', f_bold, fill_sub)
    H4 = ['Month', 'Period', 'Head', 'T: input tax on inputs and input services', 'T1: used only for non-business', 'T2: used only for exempt supplies',
          'T3: blocked u/s 17(5)', 'T4: used only for taxable / zero-rated supplies', 'C1 = T - (T1+T2+T3)', 'C2 = C1 - T4', 'E / F',
          'D1 = E/F x C2', 'D2 = 5% of C2', 'Reversal D1 + D2', 'Remarks']
    for j, h in enumerate(H4):
        cell(r4, f'{CL(j + 1)}22', h, f_hdr, fill_hdr, align=center)
    r4.row_dimensions[22].height = 54
    heads4 = ['CGST', 'SGST', 'IGST', 'Cess']
    bk4 = ['J', 'K', 'L', 'M']
    rawc4 = ['C', 'D', 'E', 'F']
    for m in range(12):
        for j, hd in enumerate(heads4):
            r = 23 + m * 4 + j
            t1r = 7 + m
            cell(r4, f'A{r}', f'=A{t1r}', f_norm)
            cell(r4, f'B{r}', f'=B{t1r}', f_norm)
            cell(r4, f'C{r}', hd, f_norm)
            col = rg(bk4[j])
            keys = ['6?-ip', '6?-is', '6F', '6G']
            inv = '+'.join(f'SUMIFS({col},{rg("AU")},B{r},{rg("AS")},"{k}")' for k in keys)
            has3b = f'COUNTIF(RAW_3B!$H$6:$H$2000,SUBSTITUTE(B{r},"/",""))>0'
            tb = f'SUMIFS(RAW_3B!${rawc4[j]}$6:${rawc4[j]}$2000,RAW_3B!$A$6:$A$2000,"4A*",RAW_3B!$H$6:$H$2000,SUBSTITUTE(B{r},"/",""))'
            cell(r4, f'D{r}', f'=IF(B{r}="",0,IF(AND($E$4="GSTR-3B",{has3b}),{tb},{inv}))', f_norm, None, NUM)
            for c in 'EFH':
                cell(r4, f'{c}{r}', None, f_input, fill_input, NUM)
            cell(r4, f'G{r}', f'=IF(B{r}="",0,SUMIFS({col},{rg("AU")},B{r},{rg("AO")},"Blocked u/s 17(5) - availed, to be reversed"))', f_norm, None, NUM)
            cell(r4, f'I{r}', f'=D{r}-(E{r}+F{r}+G{r})', f_norm, None, NUM)
            cell(r4, f'J{r}', f'=I{r}-H{r}', f_norm, None, NUM)
            cell(r4, f'K{r}', f'=E{t1r}', f_norm, None, '0.00%')
            cell(r4, f'L{r}', f'=IF(J{r}>0,K{r}*J{r},0)', f_norm, None, NUM)
            cell(r4, f'M{r}', f'=IF(J{r}>0,0.05*J{r},0)', f_norm, None, NUM)
            cell(r4, f'N{r}', f'=L{r}+M{r}', f_bold, None, NUM)
            cell(r4, f'O{r}', None, f_input, fill_input)
    R3 = 23 + 48 + 2   # section C
    cell(r4, f'A{R3}', 'C. Final calculation for the year (rule 42(2)): reverse any excess, with interest u/s 50(1) from 1 April, in the September return after the year end; claim back any shortfall by then', f_bold, fill_sub)
    H5 = ['Head', 'T (year)', 'T1 (year)', 'T2 (year)', 'T3 (year)', 'T4 (year)', 'C1', 'C2', 'E / F (year)', 'D1', 'D2', 'Final D1 + D2',
          'Reversed monthly', 'To reverse (+) / claim (-)', 'Where it goes']
    for j, h in enumerate(H5):
        cell(r4, f'{CL(j + 1)}{R3 + 1}', h, f_hdr, fill_hdr, align=center)
    r4.row_dimensions[R3 + 1].height = 40
    for j, hd in enumerate(heads4):
        r = R3 + 2 + j
        rows = f'$C$23:$C$70,"{hd}"'
        cell(r4, f'A{r}', hd, f_bold)
        for c, src in zip('BCDEF', 'DEFGH'):
            cell(r4, f'{c}{r}', f'=SUMIFS(${src}$23:${src}$70,{rows})', f_norm, None, NUM)
        cell(r4, f'G{r}', f'=B{r}-(C{r}+D{r}+E{r})', f_norm, None, NUM)
        cell(r4, f'H{r}', f'=G{r}-F{r}', f_norm, None, NUM)
        cell(r4, f'I{r}', '=$E$19', f_norm, None, '0.00%')
        cell(r4, f'J{r}', f'=IF(H{r}>0,I{r}*H{r},0)', f_norm, None, NUM)
        cell(r4, f'K{r}', f'=IF(H{r}>0,0.05*H{r},0)', f_norm, None, NUM)
        cell(r4, f'L{r}', f'=J{r}+K{r}', f_bold, None, NUM)
        cell(r4, f'M{r}', f'=SUMIFS($N$23:$N$70,{rows})', f_norm, None, NUM)
        cell(r4, f'N{r}', f'=L{r}-M{r}', f_bold, fill_sub, NUM)
        cell(r4, f'O{r}', f'=IF(ABS(N{r})<0.5,"Nothing to settle",IF(N{r}>0,"Reverse by the September return (3B 4B(1) or DRC-03) with interest","Claim back by the September return"))', f_norm)
    cell(r4, f'A{R3 + 7}', 'T from GSTR-3B is the whole of 4A, which includes capital goods (3B does not split them): use "Invoices" to leave capital goods out. T1, T2, T3 and T4 are not in GSTR-3B.', f_sub, border=False)
    cell(r4, f'A{R3 + 6}', 'The true-up is settled in the next year, so it is not part of the GSTR-3B check of this year. Rule 43 (capital goods) is not calculated here: enter it as a line on the Reversals sheet.', f_sub, border=False)
    r4.freeze_panes = 'A7'

    # ------------------------------------------------------------ GSTR9_Bridge
    ws = wb.create_sheet('GSTR9_Bridge')
    title(ws, 'GSTR9 Bridge', 'Net credit as classified (GSTR-9 nature and treatment of every invoice) against GSTR-3B Table 4. The difference should be nil; each line says where to look when it is not.')
    for c, w in zip('ABCDEFGHIJKLMNOPQR', [58, 14, 14, 14, 14, 15, 14, 14, 14, 14, 15, 14, 14, 14, 14, 15, 14, 14]):
        ws.column_dimensions[c].width = w
    TOLC = '$B$4'
    cell(ws, 'A4', 'Tolerance for a difference (Rs)', f_bold, fill_sub)
    cell(ws, 'B4', 1, f_input, fill_input, NUM)
    heads = ['CGST', 'SGST', 'IGST', 'Cess']
    bk = ['J', 'K', 'L', 'M']           # books tax columns of Recon_Purchases
    rawc = ['C', 'D', 'E', 'F']         # RAW_3B tax columns

    def hdr(r, first, extra=('Total',), note=None):
        cell(ws, f'A{r}', first, f_hdr, fill_hdr, align=center)
        for j, h in enumerate(heads + list(extra)):
            cell(ws, f'{CL(2 + j)}{r}', h, f_hdr, fill_hdr, align=center)
        if note:
            cell(ws, f'G{r}', note, f_hdr, fill_hdr, align=center)

    def sec(r, text):
        cell(ws, f'A{r}', text, f_bold, fill_sub)
        for j in range(1, 7):
            cell(ws, f'{CL(1 + j)}{r}', None, f_bold, fill_sub)

    def tot(r, bold=False):
        cell(ws, f'F{r}', f'=SUM(B{r}:E{r})', f_bold if bold else f_norm, fill_sub if bold else None, NUM)

    # ---- A. classification: credit taken by 3B line
    sec(6, 'A. As classified: credit taken (books tax by GSTR-9 key, Recon_Purchases column AT) less reversals (Table 7 key, column AU)')
    hdr(7, 'GSTR-3B line', note='Keys used')
    A_LINES = [('4A(1) Import of goods', ['6E-*']), ('4A(2) Import of services', ['6F']), ('4A(3) Inward supplies liable to reverse charge', ['6C-*', '6D-*']),
               ('4A(4) Inward supplies from ISD', ['6G']), ('4A(5) All other ITC', ['6B-*', '6A1', '6H'])]
    for i, (lab, keys) in enumerate(A_LINES):
        r = 8 + i
        cell(ws, f'A{r}', lab)
        for j in range(4):
            cell(ws, f'{CL(2 + j)}{r}', '=' + '+'.join(f'SUMIFS({rg(bk[j])},{rg("AS")},"{k}")' for k in keys), fmt=NUM)
        tot(r)
        cell(ws, f'G{r}', ', '.join(keys), f_sub)
    cell(ws, 'A13', '4A  Total credit taken as classified', f_bold, fill_sub)
    for j in range(5):
        cell(ws, f'{CL(2 + j)}13', f'=SUM({CL(2 + j)}8:{CL(2 + j)}12)', f_bold, fill_sub, NUM)
    B_LINES = [('4B(1) Reversed: rules 38, 42, 43 and section 17(5)', ['7A2', '7C', '7D', '7E']),
               ('4B(2) Reversed: others (rules 37, 37A, 39, other, earlier-year ITC Table 12)', ['7A', '7A1', '7B', '7H', '12'])]
    for i, (lab, keys) in enumerate(B_LINES):
        r = 14 + i
        cell(ws, f'A{r}', lab)
        for j in range(4):
            lines = f'SUMIFS(Reversals!${"DEFG"[j]}$6:${"DEFG"[j]}$105,Reversals!$J$6:$J$105,"4B{i + 1}")'
            r42 = f'+SUMIFS(Rule42!$N$23:$N$70,Rule42!$C$23:$C$70,"{heads[j]}")' if i == 0 else ''
            cell(ws, f'{CL(2 + j)}{r}', '=' + '+'.join(f'SUMIFS({rg(bk[j])},{rg("AT")},"{k}")' for k in keys) + '+' + lines + r42, fmt=NUM)
        tot(r)
        cell(ws, f'G{r}', ', '.join(keys) + ' + Reversals sheet' + (' + Rule42 sheet' if i == 0 else ''), f_sub)
    cell(ws, 'A16', '4B  Total reversed as classified', f_bold, fill_sub)
    for j in range(5):
        cell(ws, f'{CL(2 + j)}16', f'=SUM({CL(2 + j)}14:{CL(2 + j)}15)', f_bold, fill_sub, NUM)
    cell(ws, 'A17', 'Net ITC as classified (4A less 4B)', f_bold, S['fill_blk'])
    for j in range(5):
        cell(ws, f'{CL(2 + j)}17', f'={CL(2 + j)}13-{CL(2 + j)}16', f_bold, S['fill_blk'], NUM)

    # ---- B. GSTR-3B
    sec(19, 'B. As filed: GSTR-3B Table 4 (RAW_3B, read from the PDFs)')
    hdr(20, 'GSTR-3B line')
    for i, (lab, _) in enumerate(A_LINES):
        r = 21 + i
        cell(ws, f'A{r}', lab)
        for j in range(4):
            cell(ws, f'{CL(2 + j)}{r}', f"=SUMIFS(RAW_3B!${rawc[j]}$6:${rawc[j]}$2000,RAW_3B!$A$6:$A$2000,\"4A{i + 1}\")", fmt=NUM)
        tot(r)
    cell(ws, 'A26', '4A  Total credit taken in GSTR-3B', f_bold, fill_sub)
    for j in range(5):
        cell(ws, f'{CL(2 + j)}26', f'=SUM({CL(2 + j)}21:{CL(2 + j)}25)', f_bold, fill_sub, NUM)
    for i, (lab, _) in enumerate(B_LINES):
        r = 27 + i
        cell(ws, f'A{r}', '4B(1) Reversed: rules 38, 42, 43 and section 17(5)' if i == 0 else '4B(2) Reversed: others')
        for j in range(4):
            cell(ws, f'{CL(2 + j)}{r}', f"=SUMIFS(RAW_3B!${rawc[j]}$6:${rawc[j]}$2000,RAW_3B!$A$6:$A$2000,\"4B{i + 1}\")", fmt=NUM)
        tot(r)
    cell(ws, 'A29', '4B  Total reversed in GSTR-3B', f_bold, fill_sub)
    for j in range(5):
        cell(ws, f'{CL(2 + j)}29', f'=SUM({CL(2 + j)}27:{CL(2 + j)}28)', f_bold, fill_sub, NUM)
    cell(ws, 'A30', 'Net ITC as per GSTR-3B (4A less 4B)', f_bold, S['fill_blk'])
    for j in range(5):
        cell(ws, f'{CL(2 + j)}30', f'={CL(2 + j)}26-{CL(2 + j)}29', f_bold, S['fill_blk'], NUM)

    # ---- C. difference
    sec(32, 'C. Difference (as classified less GSTR-3B)')
    hdr(33, 'Line', note='Check')
    D = [('4A  Credit taken', 13, 26), ('4B  Reversed', 16, 29), ('Net ITC', 17, 30)]
    for i, (lab, a, b) in enumerate(D):
        r = 34 + i
        cell(ws, f'A{r}', lab, f_bold if i == 2 else f_norm, fill_sub if i == 2 else None)
        for j in range(5):
            cell(ws, f'{CL(2 + j)}{r}', f'={CL(2 + j)}{a}-{CL(2 + j)}{b}', f_bold if i == 2 else f_norm, fill_sub if i == 2 else None, NUM)
        cell(ws, f'G{r}', f'=IF(COUNTA(RAW_3B!$A$6:$A$2000)=0,"No GSTR-3B loaded",IF(MAX(ABS(B{r}),ABS(C{r}),ABS(D{r}),ABS(E{r}))<={TOLC},"OK","Check"))', f_bold)
    cell(ws, 'A37', 'Where to look: a difference in 4A is credit booked and not classified (see "To classify" below), classified twice, or a month whose 3B was not loaded; in 4B, reversals not marked with a rule; by month, the claim month in column AV of Recon_Purchases (default: 2B period, else invoice month; you can overtype it).', f_sub, align=wrap, border=False)
    ws.merge_cells('A37:G37')
    ws.row_dimensions[37].height = 40

    # ---- exceptions
    sec(39, 'D. Credit to look at')
    hdr(40, 'Items', extra=('Total', 'Count'))
    EXC = [('Blocked u/s 17(5), availed - to be reversed (shows in 3B 4A, not claimable)', 'Blocked u/s 17(5) - availed, to be reversed'),
           ('Ineligible, availed - to be reversed', 'Ineligible - availed, to be reversed'),
           ('Not yet classified ("To classify")', 'To classify')]
    # month table starts at BRIDGE_MONTH_ROW; the exceptions sit above it on rows 41-43
    for i, (lab, t) in enumerate(EXC):
        r = 41 + i
        cell(ws, f'A{r}', lab)
        for j in range(4):
            cell(ws, f'{CL(2 + j)}{r}', f'=SUMIFS({rg(bk[j])},{rg("AO")},"{t}")', fmt=NUM)
        tot(r)
        cell(ws, f'G{r}', f'=COUNTIF({rg("AO")},"{t}")', fmt='#,##0')
    ws['G40'].value = 'Count'

    # ---- E. month by month
    R0 = BRIDGE_MONTH_ROW
    sec(R0 - 3, 'E. Month by month: net ITC as classified (by claim month, column AV) against GSTR-3B of the month')
    for j, (lab, c0) in enumerate([('As classified', 3), ('As per GSTR-3B', 8), ('Difference', 13)]):
        cell(ws, f'{CL(c0)}{R0 - 2}', lab, f_hdr, fill_hdr, align=center)
        for k in range(1, 5):
            cell(ws, f'{CL(c0 + k)}{R0 - 2}', None, f_hdr, fill_hdr)
    cell(ws, f'A{R0 - 1}', 'Month', f_hdr, fill_hdr, align=center)
    cell(ws, f'B{R0 - 1}', 'Period', f_hdr, fill_hdr, align=center)
    for c0 in (3, 8, 13):
        for j, h in enumerate(heads + ['Total']):
            cell(ws, f'{CL(c0 + j)}{R0 - 1}', h, f_hdr, fill_hdr, align=center)
    cell(ws, f'R{R0 - 1}', 'Check', f_hdr, fill_hdr, align=center)
    nets = ['AV', 'AW', 'AX', 'AY']
    for i in range(12):
        r = R0 + i
        cell(ws, f'A{r}', None)
        cell(ws, f'B{r}', None, f_norm)
        for j in range(4):
            cell(ws, f'{CL(3 + j)}{r}',
                 f'=IF($B{r}="",0,SUMIFS({rg(nets[j])},{rg("AU")},$B{r})-SUMIFS(Reversals!${"DEFG"[j]}$6:${"DEFG"[j]}$105,Reversals!$A$6:$A$105,$B{r})'
                 f'-SUMIFS(Rule42!$N$23:$N$70,Rule42!$B$23:$B$70,$B{r},Rule42!$C$23:$C$70,"{heads[j]}"))', fmt=NUM)
            cell(ws, f'{CL(8 + j)}{r}',
                 f'=IF($B{r}="",0,SUMIFS(RAW_3B!${rawc[j]}$6:${rawc[j]}$2000,RAW_3B!$H$6:$H$2000,SUBSTITUTE($B{r},"/",""),RAW_3B!$A$6:$A$2000,"4A*")'
                 f'-SUMIFS(RAW_3B!${rawc[j]}$6:${rawc[j]}$2000,RAW_3B!$H$6:$H$2000,SUBSTITUTE($B{r},"/",""),RAW_3B!$A$6:$A$2000,"4B*"))', fmt=NUM)
            cell(ws, f'{CL(13 + j)}{r}', f'={CL(3 + j)}{r}-{CL(8 + j)}{r}', fmt=NUM)
        for c0 in (3, 8, 13):
            cell(ws, f'{CL(c0 + 4)}{r}', f'=SUM({CL(c0)}{r}:{CL(c0 + 3)}{r})', f_bold, fill_sub, NUM)
        cell(ws, f'R{r}', None, f_bold)
        ws[f'R{r}'].value = (f'=IF($B{r}="","",IF(COUNTIF(RAW_3B!$H$6:$H$2000,SUBSTITUTE($B{r},"/",""))=0,"3B not loaded",'
                              f'IF(MAX(ABS(M{r}),ABS(N{r}),ABS(O{r}),ABS(P{r}))<={TOLC},"OK","Check")))')
    rT = R0 + 12
    cell(ws, f'A{rT}', 'Total', f_bold, fill_sub)
    cell(ws, f'B{rT}', None, f_bold, fill_sub)
    for c in range(3, 19):
        cell(ws, f'{CL(c)}{rT}', f'=SUM({CL(c)}{R0}:{CL(c)}{rT - 1})' if c < 18 else None, f_bold, fill_sub, NUM)
    cell(ws, f'A{rT + 1}', 'Credit classified in a month outside the twelve above, or with no claim month, is not in this table: the total on the left of section A is the full figure.', f_sub, border=False)
    build_summary(wb, S)
    return ws


def build_summary(wb, S):
    """ITC_Summary (Dec 2026, Tobin): credit taken per invoice comparison vs GSTR-3B 4A and reversals vs 4B, by month and head, against
    what the credit should have been (Correct position, Recon_Purchases AZ). GSTR-9 never reads it."""
    cell, title, CL, NUM = S['cell'], S['title'], S['CL'], S['NUM']
    f_norm, f_bold, f_sub, f_hdr, f_input = S['f_norm'], S['f_bold'], S['f_sub'], S['f_hdr'], S['f_input']
    fill_hdr, fill_sub, fill_input, center, wrap = S['fill_hdr'], S['fill_sub'], S['fill_input'], S['center'], S['wrap']
    ws = wb.create_sheet('ITC_Summary')
    title(ws, 'ITC Summary', 'Credit taken as per the invoice comparison (books, by claim month) against GSTR-3B 4A, and reversals against 4B, with what the credit should have been (Correct position). Independent of the GSTR-9 category: GSTR-9 reports what was taken and reversed.')
    for c, w in zip('ABCDEFGHIJKLMNOP', [58, 13, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15]):
        ws.column_dimensions[c].width = w
    heads = ['CGST', 'SGST', 'IGST', 'Cess']
    bk = ['J', 'K', 'L', 'M']
    rawc = ['C', 'D', 'E', 'F']
    rev = ['D', 'E', 'F', 'G']
    cell(ws, 'A4', 'Head shown in the monthly table (section D)', f_bold, fill_sub)
    cell(ws, 'B4', 'All', f_input, fill_input)
    dv = DataValidation(type='list', formula1='"All,CGST,SGST,IGST,Cess"', allow_blank=False)
    ws.add_data_validation(dv)
    dv.add('B4')
    for j, h in enumerate(heads):
        cell(ws, f'{CL(4 + j)}3', h, f_sub, border=False)
        cell(ws, f'{CL(4 + j)}4', f'=IF(OR($B$4="All",$B$4="{h}"),1,0)', f_sub, border=False)
    cell(ws, 'C4', 'Shown (1):', f_sub, border=False)
    cell(ws, 'A5', 'Interest rate u/s 50(1), per year', f_bold, fill_sub)
    cell(ws, 'B5', 0.18, f_input, fill_input, '0%')
    cell(ws, 'A6', 'Interest runs up to (month end of the reversal)', f_bold, fill_sub)
    cell(ws, 'B6', None, f_input, fill_input, 'dd-mmm-yyyy')

    def hdr(r, first, extra=('Total',)):
        cell(ws, f'A{r}', first, f_hdr, fill_hdr, align=center)
        for j, h in enumerate(heads + list(extra)):
            cell(ws, f'{CL(2 + j)}{r}', h, f_hdr, fill_hdr, align=center)

    def sec(r, text):
        cell(ws, f'A{r}', text, f_bold, fill_sub)
        for j in range(1, 6):
            cell(ws, f'{CL(1 + j)}{r}', None, f_bold, fill_sub)

    def line(r, label, fn, bold=False, total=True):
        cell(ws, f'A{r}', label, f_bold if bold else f_norm, fill_sub if bold else None)
        for j in range(4):
            cell(ws, f'{CL(2 + j)}{r}', '=' + fn(j), f_bold if bold else f_norm, fill_sub if bold else None, NUM)
        if total:
            cell(ws, f'F{r}', f'=SUM(B{r}:E{r})', f_bold if bold else f_norm, fill_sub if bold else None, NUM)

    sumifs = lambda j, *crit: 'SUMIFS(' + rg(bk[j]) + ''.join(f',{rg(c)},{v}' for c, v in crit) + ')'
    raw3b = lambda j, k: f'SUMIFS(RAW_3B!${rawc[j]}$6:${rawc[j]}$2000,RAW_3B!$A$6:$A$2000,"{k}")'
    rev_lines = lambda j, k: f'SUMIFS(Reversals!${rev[j]}$6:${rev[j]}$105,Reversals!$J$6:$J$105,"{k}")'
    rule42 = lambda j: f'SUMIFS(Rule42!$N$23:$N$70,Rule42!$C$23:$C$70,"{heads[j]}")'

    sec(8, 'A. ITC availed: invoices (books, by claim month) against GSTR-3B 4A, and what was allowable')
    hdr(9, 'Line')
    line(10, 'Credit taken as per invoices (books)', lambda j: sumifs(j, ('BB', '1')))
    line(11, 'Credit taken as per GSTR-3B 4A', lambda j: '+'.join(raw3b(j, f'4A{i}') for i in range(1, 6)))
    line(12, 'In 3B, not mapped to an invoice (3B less invoices)', lambda j: f'{CL(2 + j)}11-{CL(2 + j)}10', True)
    line(13, 'Not allowable: taken, but the correct position says it should not be', lambda j: sumifs(j, ('BD', '"4B*"')))
    line(14, 'Allowable (invoices less not allowable)', lambda j: f'{CL(2 + j)}10-{CL(2 + j)}13')
    line(15, 'Excess taken in 3B (3B 4A less allowable)', lambda j: f'{CL(2 + j)}11-{CL(2 + j)}14', True)

    sec(17, 'B. ITC reversed: books against GSTR-3B 4B, and what should have been reversed')
    hdr(18, 'Line')
    line(19, 'Reversed in books: 4B(1) rules 38, 42, 43, 17(5)', lambda j: sumifs(j, ('BC', '"4B1"')) + '+' + rev_lines(j, '4B1') + '+' + rule42(j))
    line(20, 'Reversed in books: 4B(2) others', lambda j: sumifs(j, ('BC', '"4B2"')) + '+' + rev_lines(j, '4B2'))
    line(21, 'Reversed in books, total', lambda j: f'{CL(2 + j)}19+{CL(2 + j)}20', True)
    line(22, 'Reversed as per GSTR-3B 4B', lambda j: raw3b(j, '4B1') + '+' + raw3b(j, '4B2'))
    line(23, 'Books less GSTR-3B (reversed in books, not in 3B)', lambda j: f'{CL(2 + j)}21-{CL(2 + j)}22')
    line(24, 'Short reversal: credit taken that should be reversed', lambda j: f'{CL(2 + j)}13')
    line(25, 'Should be reversed (books reversals + short reversal)', lambda j: f'{CL(2 + j)}21+{CL(2 + j)}24', True)
    line(26, 'Reversal still to make against 3B (should be less 3B)', lambda j: f'{CL(2 + j)}25-{CL(2 + j)}22')
    cell(ws, 'A27', 'Interest u/s 50(1) on the short reversal (estimate, from the claim month)', f_norm)
    cell(ws, 'F27', f'=SUM({rg("BE")})', f_bold, fill_sub, NUM)

    sec(29, 'C. Net ITC (4A less 4B)')
    hdr(30, 'Line')
    line(31, 'As per invoices and books reversals', lambda j: f'{CL(2 + j)}10-{CL(2 + j)}21')
    line(32, 'As per GSTR-3B', lambda j: f'{CL(2 + j)}11-{CL(2 + j)}22')
    line(33, 'As it should be (allowable less books reversals)', lambda j: f'{CL(2 + j)}14-{CL(2 + j)}21', True)
    line(34, 'Net excess in 3B (3B less should be)', lambda j: f'{CL(2 + j)}32-{CL(2 + j)}33', True)
    cell(ws, 'A35', 'Where to look: invoices with a short reversal are on Recon_Purchases, column BD (filter it), or tick "Should be reversed" in Compare invoices. Credit with no claim month, or in a month outside the year, is not in the monthly table; the totals above are the full figures.', f_sub, align=wrap, border=False)
    ws.merge_cells('A35:H35')
    ws.row_dimensions[35].height = 40

    R0 = SUMMARY_MONTH_ROW
    sec(R0 - 3, 'D. Month by month (head shown: see B4). Credit by claim month (Recon_Purchases AV: 2B period, else invoice month; overtype it if taken in another month)')
    hd = ['3B 4A credit', 'Mapped to invoices', 'In 3B, no invoice', '% mapped', 'Not allowable (short reversal)', 'Allowable', '3B 4B reversed', 'Books reversed', 'Books, not in 3B', 'Interest (est.)', 'Net as per 3B', 'Net as it should be', 'Net excess in 3B']
    cell(ws, f'A{R0 - 1}', 'Month', f_hdr, fill_hdr, align=center)
    cell(ws, f'B{R0 - 1}', 'Period', f_hdr, fill_hdr, align=center)
    for k, h in enumerate(hd):
        cell(ws, f'{CL(3 + k)}{R0 - 1}', h, f_hdr, fill_hdr, align=center)
    flag = ['$D$4', '$E$4', '$F$4', '$G$4']
    mix = lambda per: lambda fn: '+'.join(f'{flag[j]}*({fn(j, per)})' for j in range(4))
    for i in range(12):
        r = R0 + i
        per = f'$B{r}'
        m = mix(per)
        cell(ws, f'A{r}', None)
        cell(ws, f'B{r}', None, f_norm)
        raw_m = lambda j, k: f'SUMIFS(RAW_3B!${rawc[j]}$6:${rawc[j]}$2000,RAW_3B!$H$6:$H$2000,SUBSTITUTE({per},"/",""),RAW_3B!$A$6:$A$2000,"{k}*")'
        f4a = m(lambda j, p: raw_m(j, '4A'))
        f4b = m(lambda j, p: raw_m(j, '4B'))
        fmap = m(lambda j, p: sumifs(j, ('AU', p), ('BB', '1')))
        fna = m(lambda j, p: sumifs(j, ('AU', p), ('BD', '"4B*"')))
        fbr = m(lambda j, p: sumifs(j, ('AU', p), ('BC', '"4B*"')) + f'+SUMIFS(Reversals!${rev[j]}$6:${rev[j]}$105,Reversals!$A$6:$A$105,{p})+SUMIFS(Rule42!$N$23:$N$70,Rule42!$B$23:$B$70,{p},Rule42!$C$23:$C$70,"{heads[j]}")')
        fin = f'SUMIFS({rg("BE")},{rg("AU")},{per})'
        F = {
            'C': f'=IF({per}="",0,{f4a})', 'D': f'=IF({per}="",0,{fmap})', 'E': f'=C{r}-D{r}', 'F': f'=IF(C{r}=0,"",D{r}/C{r})',
            'G': f'=IF({per}="",0,{fna})', 'H': f'=D{r}-G{r}', 'I': f'=IF({per}="",0,{f4b})', 'J': f'=IF({per}="",0,{fbr})',
            'K': f'=J{r}-I{r}', 'L': f'=IF({per}="",0,{fin})', 'M': f'=C{r}-I{r}', 'N': f'=H{r}-J{r}', 'O': f'=M{r}-N{r}'}
        for c, fx in F.items():
            cell(ws, f'{c}{r}', fx, f_norm, None, '0%' if c == 'F' else NUM)
    rT = R0 + 12
    cell(ws, f'A{rT}', 'Total', f_bold, fill_sub)
    cell(ws, f'B{rT}', None, f_bold, fill_sub)
    for c in range(3, 16):
        L = CL(c)
        cell(ws, f'{L}{rT}', f'=IF(C{rT}=0,"",D{rT}/C{rT})' if L == 'F' else f'=SUM({L}{R0}:{L}{rT - 1})', f_bold, fill_sub, '0%' if L == 'F' else NUM)
    cell(ws, f'A{rT + 1}', 'Interest is not split by head: it is the same for every head shown. Credit in a claim month outside the twelve above is not in this table.', f_sub, border=False)
    return ws


def finish(wb):
    """after the B2 re-layout (validations, conditional formats and freeze panes are not moved by it): final coordinates"""
    ws = wb['GSTR9_Bridge']
    R0 = BRIDGE_MONTH_ROW + 2
    ws.freeze_panes = 'C9'
    red = PatternFill('solid', bgColor='F8CBAD', fgColor='F8CBAD')
    green = PatternFill('solid', bgColor='C6E0B4', fgColor='C6E0B4')
    for rng in ('H36:H38', f'S{R0}:S{R0 + 11}'):
        top = rng.split(':')[0]
        ws.conditional_formatting.add(rng, FormulaRule(formula=[f'{top}="Check"'], fill=red))
        ws.conditional_formatting.add(rng, FormulaRule(formula=[f'{top}="OK"'], fill=green))
    r4 = wb['Rule42']
    for ref, lst in (('C6', '"GSTR-3B,Mine"'), ('F6', '"Invoices,GSTR-3B"')):
        d = DataValidation(type='list', formula1=lst, allow_blank=False)
        r4.add_data_validation(d)
        d.add(ref)
    rv = wb['Reversals']
    dv = DataValidation(type='list', formula1='=Rule42!$C$9:$C$20', allow_blank=True)
    rv.add_data_validation(dv)
    dv.add('B8:B107')
    dv2 = DataValidation(type='list', formula1=f'=Lists!$H$2:$H${1 + sum(1 for t in TREATS if t.get("rev"))}', allow_blank=True)
    rv.add_data_validation(dv2)
    dv2.add('C8:C107')
    rp = wb['Recon_Purchases']
    dvp = DataValidation(type='list', formula1=f'=Lists!$K$2:$K${1 + len(CAT["positions"])}', allow_blank=True)
    rp.add_data_validation(dvp)
    dvp.add(f'BA19:BA{NREC + 3}')
    wb['ITC_Summary'].freeze_panes = 'C8'
    for col, src in (('AO', f'=Lists!$F$2:$F${1 + len(NATURES)}'), ('AP', f'=Lists!$A$2:$A${1 + len(TREATS)}')):
        dv = DataValidation(type='list', formula1=src, allow_blank=True)
        rp.add_data_validation(dv)
        dv.add(f'{col}19:{col}{NREC + 3}')

