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


def rg(col):
    return f"Recon_Purchases!${col}$16:${col}${NREC}"


def build(wb, S):
    """S: style helpers from build_itc_template (cell, title, fonts, fills, NUM, center, wrap, CL)"""
    cell, title, CL, NUM = S['cell'], S['title'], S['CL'], S['NUM']
    f_norm, f_bold, f_sub, f_hdr, f_input = S['f_norm'], S['f_bold'], S['f_sub'], S['f_hdr'], S['f_input']
    fill_hdr, fill_sub, fill_input, center, wrap = S['fill_hdr'], S['fill_sub'], S['fill_input'], S['center'], S['wrap']

    # ------------------------------------------------------------ Lists (hidden)
    ls = wb.create_sheet('Lists')
    for j, h in enumerate(['Treatment', 'Table 6/8/13 key (* = the nature\'s own)', 'Table 7 key', 'Net credit (1 taken, 0 none / taken and reversed, -1 earlier-year reversal)', '', 'Nature']):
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
    for c, w in zip('ABCDEF', [44, 30, 12, 40, 3, 60]):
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
            cell(ws, f'{CL(2 + j)}{r}', '=' + '+'.join(f'SUMIFS({rg(bk[j])},{rg("AT")},"{k}")' for k in keys), fmt=NUM)
        tot(r)
        cell(ws, f'G{r}', ', '.join(keys), f_sub)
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
            cell(ws, f'{CL(3 + j)}{r}', f'=IF($B{r}="",0,SUMIFS({rg(nets[j])},{rg("AU")},$B{r}))', fmt=NUM)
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
    rp = wb['Recon_Purchases']
    for col, src in (('AO', f'=Lists!$F$2:$F${1 + len(NATURES)}'), ('AP', f'=Lists!$A$2:$A${1 + len(TREATS)}')):
        dv = DataValidation(type='list', formula1=src, allow_blank=True)
        rp.add_data_validation(dv)
        dv.add(f'{col}19:{col}{NREC + 3}')

