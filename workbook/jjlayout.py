"""Moves a finished workbook (built with the tables starting in column A and a heading from row 1) into the "B2" layout of the
J&J workpapers: a margin column A, a firm banner on row 2, then the client line, the sheet title and the table.
Cells, styles, widths, merges, hyperlinks and every formula reference are moved together, so the workbook computes the same.
Used by build_itc_template.py (the ITC workbook, from Dec 2026); the loader writes it in this layout (loader/src/reconsheets.ts B2)."""
import re
from copy import copy
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter as CL, column_index_from_string as CI
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.worksheet.cell_range import CellRange

BRAND = '2C388E'
REF = re.compile(r"((?:'[^']+'|[A-Za-z_][A-Za-z0-9_]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?::(\$?)([A-Z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(])")


def rewrite(formula, own, maps):
    """formula text with every cell reference moved as the sheet it points at is moved"""
    parts = re.split(r'("(?:[^"]|"")*")', formula)
    for i in range(0, len(parts), 2):
        def sub(m):
            sh = m.group(1)
            name = sh[:-1].strip("'") if sh else own
            mp = maps.get(name)
            if not mp:
                return m.group(0)
            def mv(d1, c, d2, r):
                nr, nc = mp(int(r), CI(c))
                return f'{d1}{CL(nc)}{d2}{nr}'
            out = (sh or '') + mv(m.group(2), m.group(3), m.group(4), m.group(5))
            if m.group(7):
                out += ':' + mv(m.group(6), m.group(7), m.group(8), m.group(9))
            return out
        parts[i] = REF.sub(sub, parts[i])
    return ''.join(parts)


def relayout(wb, maps, widths_a=3, banner='JAMES & JAMES LLP', banner_sheets=()):
    """maps: sheet name -> f(row, col) -> (row, col); sheets not listed stay where they are"""
    ident = lambda r, c: (r, c)
    for ws in wb.worksheets:
        mp = maps.get(ws.title)
        # formulas everywhere point at moved cells, even on sheets that do not move
        if mp is None:
            for row in ws.iter_rows():
                for c in row:
                    if isinstance(c.value, str) and c.value.startswith('='):
                        c.value = rewrite(c.value, ws.title, maps)
            continue
        cells = [(c.row, c.column, c.value, copy(c._style)) for row in ws.iter_rows() for c in row if c.has_style or c.value is not None]
        links = {(h.ref): h for h in ws._hyperlinks}
        merged = [str(m) for m in ws.merged_cells.ranges]
        for m in merged:
            ws.unmerge_cells(m)
        ws._cells.clear()
        ws._hyperlinks = []
        for r, c, v, st in cells:
            nr, nc = mp(r, c)
            n = ws.cell(row=nr, column=nc)
            n._style = st
            if isinstance(v, str) and v.startswith('='):
                v = rewrite(v, ws.title, maps)
            n.value = v
            h = links.get(f'{CL(c)}{r}')
            if h is not None:
                n.hyperlink = Hyperlink(ref=n.coordinate, location=h.location, display=h.display)
        for m in merged:
            cr = CellRange(m)
            (r1, c1), (r2, c2) = mp(cr.min_row, cr.min_col), mp(cr.max_row, cr.max_col)
            ws.merge_cells(start_row=r1, start_column=c1, end_row=r2, end_column=c2)
        # column widths: shifted by the same column move; row heights by the row move
        old = {k: (v.width, v.hidden) for k, v in ws.column_dimensions.items()}
        for k in list(ws.column_dimensions.keys()):
            del ws.column_dimensions[k]
        for k, (w, hid) in old.items():
            _, nc = mp(1, CI(k))
            ws.column_dimensions[CL(nc)].width = w
            ws.column_dimensions[CL(nc)].hidden = hid
        ws.column_dimensions['A'].width = widths_a
        oldr = {k: v.height for k, v in ws.row_dimensions.items() if v.height}
        for k in list(ws.row_dimensions.keys()):
            del ws.row_dimensions[k]
        for k, h in oldr.items():
            ws.row_dimensions[mp(k, 1)[0]].height = h
        if ws.auto_filter.ref:
            cr = CellRange(ws.auto_filter.ref)
            (r1, c1), (r2, c2) = mp(cr.min_row, cr.min_col), mp(cr.max_row, cr.max_col)
            ws.auto_filter.ref = f'{CL(c1)}{r1}:{CL(c2)}{r2}'
        if ws.title in banner_sheets:
            c = ws['B2']
            c.value = banner
            c.font = Font(name='Aptos', size=10, bold=True, color=BRAND)
