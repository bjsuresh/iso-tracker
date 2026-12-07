"""Make the blank D&D/D/01 template the app fills when it exports an ISO doc.

Takes a filled 2026 sheet (PLAN layout), keeps its layout, fonts, borders and
merges, and clears every value the app writes.

Usage: python build_template.py <filled-2026-sheet.xlsx> <out.xlsx>
"""
import sys

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.properties import PageSetupProperties

src, dst = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src)
ws = wb["PLAN"]

# Header values the app fills (the labels next to them stay).
for coord in ("C3", "F3", "M3", "C4", "F4", "M4", "F5", "M5", "F6", "J6", "N6"):
    ws[coord].value = None
for col in range(6, 18):  # F..Q week labels
    ws.cell(8, col).value = None

# Activity rows 9..22: clear values, no highlight, centred week cells.
no_fill = PatternFill(fill_type=None)
thin = Side(style="thin")
box = Border(left=thin, right=thin, top=thin, bottom=thin)
for r in range(9, 23):
    for col in range(1, 19):  # A..R
        c = ws.cell(r, col)
        c.value = None
        c.fill = no_fill
        c.font = Font(name="Calibri", size=9)
        c.border = box
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        if 6 <= col <= 17:
            c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.cell(r, 2).alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    ws.cell(r, 18).alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    for col in (4, 5):
        ws.cell(r, col).number_format = "dd/mm/yyyy"
for coord in ("F3", "M3", "F4", "M4"):
    ws[coord].fill = no_fill

# Same width for all twelve week columns, wide enough for "InProgress".
for letter in "FGHIJKLMNOPQ":
    ws.column_dimensions[letter].width = 10.3

ws["A23"].value = "Prepared by "
ws["G23"].value = "Approved by "

ws.print_area = "A1:R25"
ws.page_setup.orientation = "landscape"
ws.page_setup.paperSize = ws.PAPERSIZE_A4
ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
ws.page_setup.fitToWidth = 1
ws.page_setup.fitToHeight = 1

wb.save(dst)
print("template written:", dst)
