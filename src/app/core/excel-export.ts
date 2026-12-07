/** Fills the D&D/D/01 Excel template (public/templates/dd-plan-template.xlsx) for one ISO doc. */
import type ExcelJSType from 'exceljs';
import { MONTH_SHORT } from './dates';
import { activityText, hoursText, MAX_SHEET_ROWS, sheetMonths, sheetWeeks } from './iso';
import { IsoDoc, Settings } from './models';

type ExcelJS = typeof ExcelJSType;

const FIRST_ROW = 9;
const YELLOW = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } } as const;

/** Date as Excel stores it: midnight UTC of that day, so the sheet shows the same day everywhere. */
function excelDate(day: string | null): Date | null {
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export async function buildWorkbook(
  excel: ExcelJS,
  template: ArrayBuffer,
  doc: IsoDoc,
  settings: Settings,
): Promise<ArrayBuffer> {
  const wb = new excel.Workbook();
  await wb.xlsx.load(template);
  const ws = wb.getWorksheet('PLAN') ?? wb.worksheets[0];
  // Cells loaded from a file share style objects: copy the style before changing it,
  // or the fill lands on every cell that shares it.
  const highlight = (cell: ExcelJSType.Cell) => {
    if (settings.highlightUpdates) cell.style = { ...cell.style, fill: YELLOW };
  };
  const set = (addr: string, value: ExcelJSType.CellValue, hl = false) => {
    const cell = ws.getCell(addr);
    cell.value = value;
    if (hl) highlight(cell);
  };
  /** Lines a text needs in a column of this width (Calibri 9). */
  const lines = (text: string, width: number) =>
    text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / (width * 1.15))), 0);

  set('A1', settings.company);
  set('P1', settings.formNo);
  set('C3', doc.enquiryNo || null);
  set('F3', doc.projectLabel, true);
  set('M3', doc.developedBy, true);
  set('C4', excelDate(doc.receiptDate || null));
  set('F4', hoursText(doc.targetDevHours), true);
  set('M4', hoursText(doc.actualDevHours), true);
  set('F5', hoursText(doc.targetTestHours));
  set('M5', hoursText(doc.actualTestHours));
  if (doc.receiptDate) ws.getCell('C4').style = { ...ws.getCell('C4').style, numFmt: 'dd/mm/yyyy' };

  sheetMonths(doc).forEach((m, i) => set(['F6', 'J6', 'N6'][i], MONTH_SHORT[Number(m.slice(5)) - 1]));
  const weeks = sheetWeeks(doc);
  weeks.forEach((w, i) => (ws.getCell(8, 6 + i).value = w.label));

  doc.rows.slice(0, MAX_SHEET_ROWS).forEach((row, i) => {
    const r = FIRST_ROW + i;
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 2).value = activityText(row);
    set(`C${r}`, row.responsibility, true);
    set(`D${r}`, excelDate(row.start), !!row.start);
    set(`E${r}`, excelDate(row.end), !!row.end);
    weeks.forEach((w, c) => {
      const v = row.weeks[w.key];
      const cell = ws.getCell(r, 6 + c);
      cell.value = v || null;
      if (v) highlight(cell);
    });
    ws.getCell(r, 18).value = row.comment || null;
    const need = Math.max(lines(activityText(row), 19), lines(row.comment, 35), lines(row.responsibility, 11));
    if (need > 3) ws.getRow(r).height = need * 11.5 + 4;
  });

  set('A23', `Prepared by ${doc.preparedBy}`.trim());
  set('G23', `Approved by ${doc.approvedBy}`.trim());
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
