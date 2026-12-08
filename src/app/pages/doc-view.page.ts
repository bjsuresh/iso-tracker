import { DecimalPipe } from '@angular/common';
import { Component, inject, input, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  ActionSheetController, AlertController, IonBackButton, IonButton, IonButtons, IonCard, IonCardContent, IonCardHeader,
  IonCardSubtitle, IonCardTitle, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonList, IonNote,
  IonSelect, IonSelectOption, IonTitle, IonToolbar, ToastController,
  ViewWillLeave,
} from '@ionic/angular';
import { addMonths, formDate, monthRange, MONTH_SHORT, periodLabel } from '../core/dates';
import { ExportService } from '../core/export.service';
import { FilesService } from '../core/files.service';
import { generateDoc, hiddenMarks, hoursOf, MAX_SHEET_ROWS, sheetMonths, sheetWeeks, worksInPeriod } from '../core/iso';
import { ACTIVITIES, DOC_STATUSES, DocRow, IsoDoc } from '../core/models';
import { StoreService } from '../core/store.service';

const CYCLE: Record<string, string> = { '': 'InProgress', InProgress: 'Completed', Completed: '' };

@Component({
  selector: 'app-doc-view',
  imports: [
    FormsModule, DecimalPipe, IonHeader, IonToolbar, IonButtons, IonBackButton, IonTitle, IonButton, IonIcon,
    IonContent, IonCard, IonCardHeader, IonCardTitle, IonCardSubtitle, IonCardContent, IonList, IonItem, IonInput, IonSelect, IonSelectOption, IonNote,
  ],
  template: `
    <ion-header>
      <ion-toolbar class="app-bar">
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/docs" /></ion-buttons>
        <ion-title>{{ d ? d.projectName + ' · ' + period() : 'ISO doc' }}</ion-title>
        @if (d) {
          <ion-buttons slot="end">
            <ion-button (click)="excel()" title="Export Excel (D&D/D/01)"><ion-icon slot="start" name="download-outline" /><span class="hide-sm">Excel</span></ion-button>
            @if (!files.native) {
              <ion-button (click)="print()" title="Print or save as PDF"><ion-icon slot="icon-only" name="print-outline" /></ion-button>
            }
            <ion-button (click)="more()" title="More"><ion-icon slot="icon-only" name="ellipsis-vertical" /></ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (d) {
        <div class="page">
          @if (d.source === 'imported') {
            <div class="notice">Imported from <b>{{ d.fileName }}</b>.{{ d.notes ? ' ' + d.notes : '' }}</div>
          }
          @if (d.rows.length > maxRows) {
            <div class="notice warn">The form has room for {{ maxRows }} rows. Rows {{ maxRows + 1 }}–{{ d.rows.length }} are left out of the Excel file.</div>
          }
          @if (hidden(); as n) {
            <div class="notice warn">{{ n }} week marks fall outside the three month columns ({{ sheetLabel() }}). Change "Sheet months" to show them.</div>
          }

          <header class="doc-control">
            <div class="dc-top">
              <span class="dc-form">{{ store.settings().formNo }}</span>
              <div class="dc-title"><small>{{ store.settings().company }}</small><b>Design &amp; Development Timing Plan</b></div>
              <span class="pill" [attr.data-s]="d.status">{{ d.status }}</span>
            </div>
            <dl class="dc-meta">
              <div class="span"><dt>Project</dt><dd>{{ d.projectLabel || d.projectName }}</dd></div>
              <div><dt>Period</dt><dd>{{ period() }}</dd></div>
              <div><dt>Developed by</dt><dd>{{ d.developedBy || '–' }}</dd></div>
              <div><dt>Hours, actual of target</dt><dd>{{ d.actualDevHours + d.actualTestHours | number: '1.0-2' }} of {{ d.targetDevHours + d.targetTestHours | number: '1.0-2' }} h</dd></div>
              <div><dt>Activity rows</dt><dd>{{ d.rows.length }}</dd></div>
            </dl>
          </header>

          <ol class="workflow" aria-label="Status of this document">
            @for (s of statuses; track s; let i = $index) {
              <li [class.done]="i < step()" [class.cur]="i === step()">
                <button type="button" (click)="setStatus(s)" [attr.aria-current]="i === step() ? 'step' : null">
                  <span class="wf-n">@if (i < step()) { <ion-icon name="checkmark-outline" aria-label="done" /> } @else { {{ i + 1 }} }</span>
                  <span class="wf-t"><b>{{ s }}</b><small>{{ stepHints[i] }}</small></span>
                </button>
              </li>
            }
          </ol>

          <ion-card>
            <ion-card-header>
              <ion-card-title>Details</ion-card-title>
              <ion-card-subtitle>{{ works().length }} daily {{ works().length === 1 ? 'work' : 'works' }} in {{ period() }}: {{ fromWorks().dev | number: '1.0-2' }} h development, {{ fromWorks().test | number: '1.0-2' }} h testing</ion-card-subtitle>
            </ion-card-header>
            <ion-card-content>
              <ion-list lines="full" class="form-grid">
                <ion-item><ion-input label="Project No, Name & Version" labelPlacement="stacked" [(ngModel)]="d.projectLabel" (ngModelChange)="touch()" /></ion-item>
                <ion-item><ion-input label="Developed by" labelPlacement="stacked" [(ngModel)]="d.developedBy" (ngModelChange)="touch()" /></ion-item>
                <ion-item><ion-input label="Enquiry No." labelPlacement="stacked" [(ngModel)]="d.enquiryNo" (ngModelChange)="touch()" /></ion-item>
                <ion-item><ion-input type="date" label="Date of receipt" labelPlacement="stacked" [(ngModel)]="d.receiptDate" (ngModelChange)="touch()" /></ion-item>
                <ion-item><ion-input type="month" label="Period from" labelPlacement="stacked" [ngModel]="d.periodFrom" (ngModelChange)="setPeriod($event, d.periodTo)" /></ion-item>
                <ion-item><ion-input type="month" label="Period to" labelPlacement="stacked" [ngModel]="d.periodTo" (ngModelChange)="setPeriod(d.periodFrom, $event)" /></ion-item>
                <ion-item>
                  <ion-select label="Sheet months (3 columns)" labelPlacement="stacked" interface="popover" [(ngModel)]="d.sheetStart" (ngModelChange)="touch()">
                    @for (o of sheetOptions(); track o.value) {
                      <ion-select-option [value]="o.value">{{ o.label }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item><ion-input label="Prepared by" labelPlacement="stacked" [(ngModel)]="d.preparedBy" (ngModelChange)="touch()" /></ion-item>
                <ion-item><ion-input type="number" label="Target hours – development" labelPlacement="stacked" [(ngModel)]="d.targetDevHours" (ngModelChange)="touch()" /></ion-item>
                <ion-item>
                  <ion-input type="number" label="Actual hours – development" labelPlacement="stacked" [(ngModel)]="d.actualDevHours" (ngModelChange)="touch()" />
                  @if (works().length && d.actualDevHours !== fromWorks().dev) {
                    <ion-button slot="end" size="small" fill="clear" (click)="d.actualDevHours = fromWorks().dev; touch()">Use {{ fromWorks().dev }}</ion-button>
                  }
                </ion-item>
                <ion-item><ion-input type="number" label="Target hours – testing" labelPlacement="stacked" [(ngModel)]="d.targetTestHours" (ngModelChange)="touch()" /></ion-item>
                <ion-item>
                  <ion-input type="number" label="Actual hours – testing" labelPlacement="stacked" [(ngModel)]="d.actualTestHours" (ngModelChange)="touch()" />
                  @if (works().length && d.actualTestHours !== fromWorks().test) {
                    <ion-button slot="end" size="small" fill="clear" (click)="d.actualTestHours = fromWorks().test; touch()">Use {{ fromWorks().test }}</ion-button>
                  }
                </ion-item>
                <ion-item><ion-input label="Approved by" labelPlacement="stacked" [(ngModel)]="d.approvedBy" (ngModelChange)="touch()" /></ion-item>
                <ion-item><ion-input label="Notes (not on the form)" labelPlacement="stacked" [(ngModel)]="d.notes" (ngModelChange)="touch()" /></ion-item>
              </ion-list>
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header>
              <ion-card-title>Form preview</ion-card-title>
              <ion-card-subtitle>Tap a week cell to set it: empty → InProgress → Completed → empty</ion-card-subtitle>
            </ion-card-header>
            <ion-card-content>
              <div class="sheet-wrap">
                <table class="sheet">
                  <colgroup>
                    <col style="width: 3.4%" /><col style="width: 16%" /><col style="width: 7.6%" /><col style="width: 6.4%" /><col style="width: 6.4%" />
                    @for (w of weeks(); track w.key) { <col style="width: 4.1%" /> }
                    <col style="width: 11%" />
                  </colgroup>
                  <tr><td colspan="2" class="big">{{ store.settings().company }}</td><td colspan="15" class="big">DESIGN &amp; DEVELOPMENT TIMING PLAN</td><td>{{ store.settings().formNo }}</td></tr>
                  <tr><td colspan="2" class="b">Enquiry No.</td><td colspan="3">{{ d.enquiryNo }}</td><td colspan="4" class="b hl">{{ d.projectLabel }}</td><td colspan="3" class="b">Developed by</td><td colspan="6" class="b hl">{{ d.developedBy }}</td></tr>
                  <tr><td colspan="2" class="b">Date of receipt</td><td colspan="3">{{ fmt(d.receiptDate) }}</td><td colspan="4">Target dev: <b>{{ d.targetDevHours | number: '1.2-2' }} h</b></td><td colspan="3">Actual dev:</td><td colspan="6" class="b hl">{{ d.actualDevHours | number: '1.2-2' }} hours</td></tr>
                  <tr><td colspan="5"></td><td colspan="4">Target test: <b>{{ d.targetTestHours | number: '1.2-2' }} h</b></td><td colspan="3">Actual test:</td><td colspan="6" class="b">{{ d.actualTestHours | number: '1.2-2' }} hours</td></tr>
                  <tr class="b">
                    <td rowspan="2">S No</td><td rowspan="2">Activity</td><td rowspan="2">Responsibility</td><td rowspan="2">Start</td><td rowspan="2">End</td>
                    @for (m of months(); track m) { <td colspan="4">{{ short(m) }}</td> }
                    <td rowspan="2">Review Comments</td>
                  </tr>
                  <tr class="b small">@for (w of weeks(); track w.key) { <td>{{ w.label }}</td> }</tr>
                  @for (r of d.rows; track $index; let i = $index) {
                    <tr [class.over]="i >= maxRows">
                      <td>{{ i + 1 }}</td>
                      <td class="l"><b>{{ r.activity }}</b>@if (r.detail) {<br>– {{ r.detail }}}</td>
                      <td>{{ r.responsibility }}</td><td>{{ fmt(r.start) }}</td><td>{{ fmt(r.end) }}</td>
                      @for (w of weeks(); track w.key) {
                        <td class="wk {{ cls(r.weeks[w.key]) }}" (click)="cycle(r, w.key)" [title]="w.month + ' ' + w.label">{{ r.weeks[w.key] }}</td>
                      }
                      <td class="l">{{ r.comment }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="18" class="muted">No activity rows. Add one below, or rebuild from daily works.</td></tr>
                  }
                  <tr><td colspan="6" class="l foot">Prepared by {{ d.preparedBy }}</td><td colspan="12" class="l foot">Approved by {{ d.approvedBy }}</td></tr>
                </table>
              </div>
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header>
              <ion-card-title>Activity rows</ion-card-title>
              <ion-card-subtitle>One row of the form for each ISO activity</ion-card-subtitle>
              <div class="row-tools">
                <ion-button size="small" fill="outline" (click)="addRow()"><ion-icon slot="start" name="add-outline" />Add row</ion-button>
                <ion-button size="small" fill="outline" (click)="regenerate()" [disabled]="!works().length"><ion-icon slot="start" name="refresh-outline" />Rebuild from daily works</ion-button>
              </div>
            </ion-card-header>
            <ion-card-content>
              @for (r of d.rows; track $index; let i = $index) {
                <div class="row-editor">
                  <div class="row-editor-head"><strong>Row {{ i + 1 }}</strong>
                    <ion-button size="small" fill="clear" color="danger" (click)="removeRow(i)"><ion-icon slot="icon-only" name="trash-outline" /></ion-button></div>
                  <ion-list lines="full" class="form-grid">
                    <ion-item>
                      <ion-select label="Activity" labelPlacement="stacked" interface="popover" [(ngModel)]="r.activity" (ngModelChange)="touch()">
                        @for (a of activityOptions(r); track a) { <ion-select-option [value]="a">{{ a }}</ion-select-option> }
                      </ion-select>
                    </ion-item>
                    <ion-item><ion-input label="Detail (2nd line)" labelPlacement="stacked" [(ngModel)]="r.detail" (ngModelChange)="touch()" /></ion-item>
                    <ion-item><ion-input label="Responsibility" labelPlacement="stacked" [(ngModel)]="r.responsibility" (ngModelChange)="touch()" /></ion-item>
                    <ion-item><ion-input label="Review comment" labelPlacement="stacked" [(ngModel)]="r.comment" (ngModelChange)="touch()" /></ion-item>
                    <ion-item><ion-input type="date" label="Start date" labelPlacement="stacked" [(ngModel)]="r.start" (ngModelChange)="touch()" /></ion-item>
                    <ion-item><ion-input type="date" label="End date" labelPlacement="stacked" [(ngModel)]="r.end" (ngModelChange)="touch()" /></ion-item>
                  </ion-list>
                </div>
              } @empty {
                <ion-note>No rows yet.</ion-note>
              }
            </ion-card-content>
          </ion-card>
        </div>
      } @else {
        <div class="empty"><ion-icon name="alert-circle-outline" /><p>This doc was not found.</p></div>
      }
    </ion-content>
  `,
})
export class DocViewPage implements OnInit, ViewWillLeave {
  readonly store = inject(StoreService);
  readonly files = inject(FilesService);
  private readonly exporter = inject(ExportService);
  private readonly toast = inject(ToastController);
  private readonly alert = inject(AlertController);
  private readonly sheet = inject(ActionSheetController);
  private readonly router = inject(Router);

  readonly id = input.required<string>();
  readonly statuses = DOC_STATUSES;
  readonly maxRows = MAX_SHEET_ROWS;
  readonly stepHints = ['Being prepared', 'Sent for approval', 'Signed off'];
  d: IsoDoc | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Where the doc is on Draft → Submitted → Approved. */
  step(): number {
    return this.d ? this.statuses.indexOf(this.d.status) : 0;
  }
  setStatus(s: IsoDoc['status']): void {
    if (!this.d || this.d.status === s) return;
    this.d.status = s;
    this.touch();
  }

  /** Daily works of this doc's project and period. */
  works() {
    return this.d ? worksInPeriod(this.store.works(), this.d.projectId, this.d.periodFrom, this.d.periodTo) : [];
  }
  fromWorks() {
    return hoursOf(this.works());
  }

  ngOnInit(): void {
    const doc = this.store.doc(this.id());
    this.d = doc ? structuredClone(doc) : null;
  }

  ionViewWillLeave(): void {
    this.saveNow();
  }

  period(): string {
    return this.d ? periodLabel(this.d.periodFrom, this.d.periodTo) : '';
  }
  months(): string[] {
    return this.d ? sheetMonths(this.d) : [];
  }
  weeks() {
    return this.d ? sheetWeeks(this.d) : [];
  }
  sheetLabel(): string {
    return this.months().map((m) => this.short(m)).join('/');
  }
  hidden(): number {
    return this.d ? hiddenMarks(this.d) : 0;
  }
  sheetOptions() {
    if (!this.d) return [];
    const starts = monthRange(addMonths(this.d.periodTo, -2), this.d.periodFrom);
    if (!starts.includes(this.d.sheetStart)) starts.unshift(this.d.sheetStart);
    return starts.map((s) => {
      const end = addMonths(s, 2);
      const years = s.slice(0, 4) === end.slice(0, 4) ? s.slice(0, 4) : `${s.slice(0, 4)}–${end.slice(2, 4)}`;
      return { value: s, label: `${[0, 1, 2].map((i) => this.short(addMonths(s, i))).join(' / ')} ${years}` };
    });
  }
  activityOptions(r: DocRow): string[] {
    return (ACTIVITIES as readonly string[]).includes(r.activity) ? [...ACTIVITIES] : [r.activity, ...ACTIVITIES];
  }
  short(m: string): string {
    return MONTH_SHORT[Number(m.slice(5)) - 1];
  }
  fmt(day: string | null): string {
    return formDate(day);
  }
  cls(v: string | undefined): string {
    return v === 'Completed' ? 'c' : v === 'InProgress' ? 'i' : v ? 't' : '';
  }

  /** Saves shortly after the last change. */
  touch(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 400);
  }

  private saveNow(): void {
    clearTimeout(this.timer);
    if (this.d) this.store.saveDoc(structuredClone(this.d));
  }

  setPeriod(from: string, to: string): void {
    if (!this.d || !/^\d{4}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}$/.test(to ?? '')) return;
    if (to < from || monthRange(from, to).length > 3) {
      void this.say('Choose 1 to 3 months, "from" first.', 'warning');
      return;
    }
    this.d.periodFrom = from;
    this.d.periodTo = to;
    if (this.d.sheetStart > from || addMonths(this.d.sheetStart, 2) < to) this.d.sheetStart = from;
    this.touch();
  }

  cycle(r: DocRow, key: string): void {
    const v = r.weeks[key] ?? '';
    const next = CYCLE[v] ?? 'InProgress';
    if (next) r.weeks[key] = next;
    else delete r.weeks[key];
    this.touch();
  }

  addRow(): void {
    this.d?.rows.push({ activity: 'Program development', detail: '', responsibility: this.store.settings().developerName, start: null, end: null, weeks: {}, comment: '' });
    this.touch();
  }

  removeRow(i: number): void {
    this.d?.rows.splice(i, 1);
    this.touch();
  }

  async regenerate(): Promise<void> {
    if (!this.d) return;
    const project = this.store.project(this.d.projectId);
    if (!project) return this.say('The project of this doc no longer exists.', 'warning');
    const a = await this.alert.create({
      header: 'Rebuild from daily works?',
      message: `Rows and actual hours are rebuilt from ${this.works().length} daily works in ${this.period()}. Changes you made to the rows are replaced. Header fields stay.`,
      buttons: [{ text: 'Cancel', role: 'cancel' }, { text: 'Rebuild', role: 'confirm' }],
    });
    await a.present();
    if ((await a.onDidDismiss()).role !== 'confirm') return;
    this.d = generateDoc(project, this.store.works(), this.d.periodFrom, this.d.periodTo, this.store.settings(), this.d);
    this.saveNow();
    await this.say('Rows rebuilt from daily works.');
  }

  async excel(): Promise<void> {
    if (!this.d) return;
    this.saveNow();
    try {
      const name = await this.exporter.excel(this.d);
      await this.say(this.files.native ? `Made ${name}` : `Downloaded ${name}`);
    } catch (e) {
      await this.say(`Excel export failed: ${(e as Error).message}`, 'danger');
    }
  }

  print(): void {
    if (this.d && !this.exporter.print(this.d)) void this.say('Allow pop-ups for this site to print.', 'warning');
  }

  async more(): Promise<void> {
    const s = await this.sheet.create({
      header: this.d ? `${this.d.projectName}, ${this.period()}` : '',
      buttons: [
        { text: 'Rebuild rows from daily works', icon: 'refresh-outline', handler: () => void this.regenerate() },
        { text: 'Delete this doc', icon: 'trash-outline', role: 'destructive', handler: () => void this.remove() },
        { text: 'Cancel', role: 'cancel' },
      ],
    });
    await s.present();
  }

  private async remove(): Promise<void> {
    if (!this.d) return;
    const a = await this.alert.create({
      header: 'Delete this ISO doc?',
      message: `${this.d.projectName}, ${this.period()}. Your daily works are not deleted.`,
      buttons: [{ text: 'Cancel', role: 'cancel' }, { text: 'Delete', role: 'destructive' }],
    });
    await a.present();
    if ((await a.onDidDismiss()).role !== 'destructive') return;
    clearTimeout(this.timer);
    this.store.deleteDoc(this.d.id);
    this.d = null;
    await this.router.navigate(['/tabs/docs']);
  }

  private async say(message: string, color?: string): Promise<void> {
    await (await this.toast.create({ message, duration: 2500, color, position: 'top' })).present();
  }

}
