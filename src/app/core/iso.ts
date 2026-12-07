/** Builds the D&D/D/01 timing plan from daily works. No Angular here, so it can be tested in Node. */
import { addMonths, formDate, monthLabel, monthRange, MONTH_SHORT, round2, weekKey, weekLabels } from './dates';
import { ACTIVITIES, DocRow, IsoDoc, Project, Settings, uid, Work } from './models';

export const MAX_SHEET_ROWS = 14;

export function worksInPeriod(works: Work[], projectId: string, from: string, to: string): Work[] {
  return works
    .filter((w) => w.projectId === projectId && w.date.slice(0, 7) >= from && w.date.slice(0, 7) <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/** One row per activity, in form order. A week shows Completed if a work that week was completed. */
export function buildRows(works: Work[]): DocRow[] {
  const order = (a: string) => {
    const i = (ACTIVITIES as readonly string[]).indexOf(a);
    return i < 0 ? 99 : i;
  };
  const groups = new Map<string, Work[]>();
  for (const w of works) groups.set(w.activity, [...(groups.get(w.activity) ?? []), w]);

  return [...groups.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([activity, ws]) => {
      const weeks: Record<string, string> = {};
      for (const w of ws) {
        const k = weekKey(w.date);
        if (w.status === 'Completed') weeks[k] = 'Completed';
        else weeks[k] ??= 'InProgress';
      }
      const tasks = uniq(ws.map((w) => w.task));
      return {
        activity,
        detail: tasks.slice(0, 4).join(', ') + (tasks.length > 4 ? ` (+${tasks.length - 4} more)` : ''),
        responsibility: uniq(ws.map((w) => w.responsibility)).join(', '),
        start: ws[0].date,
        end: ws[ws.length - 1].date,
        weeks,
        comment: uniq(ws.map((w) => w.comment)).join('; '),
      };
    });
}

export function hoursOf(works: Work[]) {
  const sum = (kind: Work['kind']) => round2(works.filter((w) => w.kind === kind).reduce((s, w) => s + w.hours, 0));
  return { dev: sum('development'), test: sum('testing') };
}

export function projectLabel(p: Pick<Project, 'name' | 'version'>): string {
  return p.version ? `${p.name}, V - ${p.version}` : p.name;
}

/** A new doc, or `existing` with its rows and actual hours rebuilt from the works. */
export function generateDoc(
  project: Project,
  allWorks: Work[],
  from: string,
  to: string,
  settings: Settings,
  existing?: IsoDoc,
): IsoDoc {
  const works = worksInPeriod(allWorks, project.id, from, to);
  const { dev, test } = hoursOf(works);
  const months = monthRange(from, to).length;
  const now = new Date().toISOString();
  if (existing) {
    return { ...existing, rows: buildRows(works), actualDevHours: dev, actualTestHours: test, updatedAt: now };
  }
  return {
    id: uid('doc-'),
    projectId: project.id,
    projectName: project.name,
    projectLabel: projectLabel(project),
    version: project.version,
    enquiryNo: project.enquiryNo,
    receiptDate: '',
    developedBy: project.developedBy || settings.developerName,
    periodFrom: from,
    periodTo: to,
    sheetStart: from,
    targetDevHours: project.monthlyTargetHours ? project.monthlyTargetHours * months : dev,
    actualDevHours: dev,
    targetTestHours: test,
    actualTestHours: test,
    rows: buildRows(works),
    preparedBy: settings.developerName,
    approvedBy: '',
    status: 'Draft',
    source: 'generated',
    notes: '',
    updatedAt: now,
  };
}

export function sheetMonths(doc: Pick<IsoDoc, 'sheetStart'>): string[] {
  return [0, 1, 2].map((i) => addMonths(doc.sheetStart, i));
}

/** The 12 week columns of the sheet: key and label. */
export function sheetWeeks(doc: Pick<IsoDoc, 'sheetStart'>): { key: string; month: string; label: string }[] {
  return sheetMonths(doc).flatMap((m) => weekLabels(m).map((label, w) => ({ key: `${m}#${w}`, month: m, label })));
}

/** Marks that fall outside the three month columns, so they would not show on the sheet. */
export function hiddenMarks(doc: IsoDoc): number {
  const shown = new Set(sheetWeeks(doc).map((w) => w.key));
  return doc.rows.reduce((n, r) => n + Object.keys(r.weeks).filter((k) => !shown.has(k)).length, 0);
}

export function activityText(row: DocRow): string {
  return row.detail ? `${row.activity}\n - ${row.detail}` : row.activity;
}

export function hoursText(n: number): string {
  return `${(n || 0).toFixed(2)} hours`;
}

export function docFileName(doc: IsoDoc): string {
  const months = monthRange(doc.periodFrom, doc.periodTo).map((m) => MONTH_SHORT[Number(m.slice(5)) - 1]);
  const name = doc.projectName.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return `D&D ${name} ${months.join(' ')} Month ${doc.periodTo.slice(0, 4)}.xlsx`;
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A print-ready HTML page of the sheet (A4 landscape). */
export function sheetHtml(doc: IsoDoc, settings: Settings): string {
  const months = sheetMonths(doc);
  const weeks = sheetWeeks(doc);
  const rows = [...doc.rows];
  while (rows.length < Math.max(MAX_SHEET_ROWS, doc.rows.length)) rows.push(null as unknown as DocRow);
  const mark = (v: string | undefined) => (v ? `<td class="wk ${v === 'Completed' ? 'c' : v === 'InProgress' ? 'i' : 't'}">${esc(v)}</td>` : '<td class="wk"></td>');
  const body = rows
    .map((r, i) =>
      r
        ? `<tr><td>${i + 1}</td><td class="l">${esc(activityText(r)).replace(/\n/g, '<br>')}</td><td>${esc(r.responsibility)}</td><td>${formDate(r.start)}</td><td>${formDate(r.end)}</td>${weeks.map((w) => mark(r.weeks[w.key])).join('')}<td class="l">${esc(r.comment)}</td></tr>`
        : `<tr>${'<td></td>'.repeat(18)}</tr>`,
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(docFileName(doc).replace(/\.xlsx$/, ''))}</title>
<style>
@page{size:A4 landscape;margin:10mm}
body{font-family:Calibri,Arial,sans-serif;margin:0;color:#000}
table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:9pt}
td{border:1px solid #000;text-align:center;vertical-align:middle;padding:2px 3px;height:26px;overflow-wrap:anywhere}
.l{text-align:left}.b{font-weight:bold}.big{font-size:18pt;font-weight:bold;height:48px}
.wk{padding:1px}.wk.c,.wk.i{font-size:6.5pt;white-space:nowrap;overflow:hidden}.wk.t{font-size:6.5pt;text-align:left}
.hl{background:${settings.highlightUpdates ? '#ffff00' : 'transparent'}}
.foot td{height:60px;vertical-align:top;text-align:left}
</style></head><body>
<table>
<colgroup><col style="width:3%"><col style="width:14%"><col style="width:7%"><col style="width:5.5%"><col style="width:5.5%">${'<col style="width:4.2%">'.repeat(12)}<col style="width:14.6%"></colgroup>
<tr><td colspan="2" class="big">${esc(settings.company)}</td><td colspan="13" class="big">DESIGN &amp; DEVELOPMENT TIMING PLAN</td><td colspan="2">${esc(settings.formNo)}</td><td></td></tr>
<tr><td colspan="2" class="b">Enquiry No.</td><td colspan="2">${esc(doc.enquiryNo)}</td><td class="b">Project No, Name &amp; Version</td><td colspan="3" class="b hl">${esc(doc.projectLabel)}</td><td colspan="4" class="b">Developed by</td><td colspan="5" class="b hl">${esc(doc.developedBy)}</td><td></td></tr>
<tr><td colspan="2" class="b">Date of receipt</td><td colspan="2">${formDate(doc.receiptDate)}</td><td class="b">Target manhours – Development</td><td colspan="3" class="b hl">${hoursText(doc.targetDevHours)}</td><td colspan="4" class="b">Actual manhours – Development</td><td colspan="5" class="b hl">${hoursText(doc.actualDevHours)}</td><td></td></tr>
<tr><td colspan="4"></td><td class="b">Target manhours – Testing</td><td colspan="3" class="b">${hoursText(doc.targetTestHours)}</td><td colspan="4" class="b">Actual manhours – Testing</td><td colspan="5" class="b">${hoursText(doc.actualTestHours)}</td><td></td></tr>
<tr class="b"><td rowspan="3">S No</td><td rowspan="3">Activity</td><td rowspan="3">Responsibility</td><td rowspan="3">Start Date</td><td rowspan="3">End date</td>${months.map((m) => `<td colspan="4">${MONTH_SHORT[Number(m.slice(5)) - 1]}</td>`).join('')}<td rowspan="3">Review Comments</td></tr>
<tr class="b">${months.map(() => '<td colspan="4">WEEK</td>').join('')}</tr>
<tr class="b">${weeks.map((w) => `<td>${w.label}</td>`).join('')}</tr>
${body}
<tr class="foot"><td colspan="6">Prepared by ${esc(doc.preparedBy)}</td><td colspan="12">Approved by ${esc(doc.approvedBy)}</td></tr>
</table>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`;
}

export { monthLabel };
