import { inject, Injectable } from '@angular/core';
import { buildWorkbook } from './excel-export';
import { FilesService } from './files.service';
import { docFileName, sheetHtml } from './iso';
import { IsoDoc, Work } from './models';
import { StoreService } from './store.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly store = inject(StoreService);
  private readonly files = inject(FilesService);
  private template?: ArrayBuffer;

  /** The ISO doc as an Excel file in the D&D/D/01 layout. */
  async excel(doc: IsoDoc): Promise<string> {
    const [excel, template] = await Promise.all([
      import('exceljs').then((m) => m.default),
      this.loadTemplate(),
    ]);
    const buf = await buildWorkbook(excel, template, doc, this.store.settings());
    const name = docFileName(doc);
    await this.files.save(name, buf, XLSX);
    return name;
  }

  /** Opens the sheet in a new window and starts printing (Save as PDF is in the print dialog). */
  print(doc: IsoDoc): boolean {
    const w = window.open('', '_blank');
    if (!w) return false;
    w.document.write(sheetHtml(doc, this.store.settings()));
    w.document.close();
    return true;
  }

  /** Daily works as CSV, for Excel. */
  async worksCsv(works: Work[], name: string): Promise<void> {
    const cell = (v: string | number) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['Date', 'Project', 'Activity', 'Task', 'Hours', 'Type', 'Status', 'Responsibility', 'Comment'];
    const lines = [...works]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((w) =>
        [w.date, this.store.project(w.projectId)?.name ?? '', w.activity, w.task, w.hours, w.kind, w.status, w.responsibility, w.comment]
          .map(cell)
          .join(','),
      );
    await this.files.save(name, '﻿' + [head.join(','), ...lines].join('\r\n'), 'text/csv');
  }

  private async loadTemplate(): Promise<ArrayBuffer> {
    if (!this.template) {
      const res = await fetch('templates/dd-plan-template.xlsx');
      if (!res.ok) throw new Error(`Excel template: HTTP ${res.status}`);
      this.template = await res.arrayBuffer();
    }
    return this.template;
  }
}
