import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonItemDivider,
  IonItemGroup, IonItemOption, IonItemOptions, IonItemSliding, IonLabel, IonList, IonSearchbar, IonSelect,
  IonSelectOption, IonTitle, IonToolbar, ModalController, ToastController,
} from '@ionic/angular';
import { dayLabel, monthLabel, round2, thisMonth, today } from '../core/dates';
import { ExportService } from '../core/export.service';
import { Work } from '../core/models';
import { StoreService } from '../core/store.service';
import { MonthNavComponent } from '../shared/month-nav.component';
import { SyncButtonComponent } from '../shared/sync-button.component';
import { WorkEditModal } from './work-edit.modal';

interface DayGroup { day: string; label: string; hours: number; works: Work[]; }

@Component({
  selector: 'app-works',
  imports: [
    FormsModule, DecimalPipe, MonthNavComponent, SyncButtonComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon,
    IonContent, IonSearchbar, IonSelect, IonSelectOption, IonList, IonItemGroup, IonItemDivider, IonItemSliding,
    IonItem, IonLabel, IonItemOptions, IonItemOption, IonFab, IonFabButton,
  ],
  template: `
    <ion-header>
      <ion-toolbar class="app-bar">
        <ion-title>Daily works<span class="title-sub">Work log</span></ion-title>
        <ion-buttons slot="end">
          <app-month-nav [(month)]="month" />
          <app-sync-button />
          <ion-button (click)="exportCsv()" title="Export this month to CSV (Excel)" aria-label="Export CSV">
            <ion-icon slot="icon-only" name="download-outline" />
          </ion-button>
          <ion-button class="tb-primary wide-only" fill="solid" color="primary" (click)="add()"><ion-icon slot="start" name="add-outline" />Add work</ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar class="sub-bar">
        <div class="filter-bar">
          <ion-searchbar placeholder="Search works" [debounce]="150" [ngModel]="query()" (ngModelChange)="query.set($event ?? '')" />
          <ion-select aria-label="Project" interface="popover" [ngModel]="projectFilter()" (ngModelChange)="projectFilter.set($event)">
            <ion-select-option value="">All projects</ion-select-option>
            @for (p of store.projects(); track p.id) {
              <ion-select-option [value]="p.id">{{ p.name }}</ion-select-option>
            }
          </ion-select>
          <div class="summary-line wide-only">
            <strong>{{ total() | number: '1.0-2' }} h</strong> · {{ count() }} works on {{ groups().length }} days
          </div>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <div class="summary-line narrow-only">
          <strong>{{ total() | number: '1.0-2' }} h</strong> in {{ monthName() }} · {{ count() }} works on {{ groups().length }} days
        </div>
        @if (groups().length) {
          <div class="log">
            <div class="log-cols" aria-hidden="true">
              <span></span><span>Work done</span><span>Project</span><span>ISO activity</span><span class="r">Hours</span><span>Status</span>
            </div>
            <ion-list lines="full">
              @for (g of groups(); track g.day) {
                <ion-item-group>
                  <ion-item-divider sticky class="log-day">
                    <ion-label>{{ g.label }}</ion-label>
                    <span slot="end" class="day-hours" [class.full]="g.hours >= store.settings().dailyTargetHours">{{ g.hours | number: '1.0-2' }} h</span>
                  </ion-item-divider>
                  @for (w of g.works; track w.id) {
                    <ion-item-sliding #slide>
                      <ion-item class="log-row" [button]="true" (click)="edit(w)" [detail]="false">
                        <div class="log-grid">
                          <i class="dot" [style.background]="color(w.projectId)"></i>
                          <div class="log-task">{{ w.task }}@if (w.comment) { <small>{{ w.comment }}</small> }</div>
                          <div class="log-meta">
                            <span>{{ projectName(w.projectId) }}</span>
                            <span>{{ w.activity }}{{ w.kind === 'testing' ? ' · testing' : '' }}@if (w.source === 'sync') { <span class="synced" title="Filled by Sync from Claude Code"><ion-icon name="sync-outline" />synced</span> }</span>
                          </div>
                          <div class="log-hrs">{{ w.hours }} h</div>
                          <div class="log-status"><span class="pill" [attr.data-s]="w.status === 'Completed' ? 'Completed' : 'InProgress'">{{ w.status === 'Completed' ? 'Completed' : 'In progress' }}</span></div>
                        </div>
                      </ion-item>
                      <ion-item-options side="end">
                        <ion-item-option color="medium" (click)="copyToToday(w); slide.close()"><ion-icon slot="top" name="copy-outline" />Today</ion-item-option>
                        <ion-item-option color="danger" (click)="remove(w)"><ion-icon slot="top" name="trash-outline" />Delete</ion-item-option>
                      </ion-item-options>
                    </ion-item-sliding>
                  }
                </ion-item-group>
              }
            </ion-list>
          </div>
        } @else {
          <div class="empty">
            <ion-icon name="calendar-outline" />
            <p>No works in {{ monthName() }}{{ query() || projectFilter() ? ' that match' : '' }}.</p>
            <ion-button (click)="add()"><ion-icon slot="start" name="add-outline" />Add today's work</ion-button>
          </div>
        }
      </div>
      <ion-fab class="narrow-only" slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="add()" aria-label="Add work"><ion-icon name="add-outline" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
})
export class WorksPage {
  readonly store = inject(StoreService);
  private readonly modal = inject(ModalController);
  private readonly toast = inject(ToastController);
  private readonly exporter = inject(ExportService);

  readonly month = signal(thisMonth());
  readonly query = signal('');
  readonly projectFilter = signal('');
  readonly monthName = computed(() => monthLabel(this.month(), true));

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store.works().filter(
      (w) =>
        w.date.startsWith(this.month()) &&
        (!this.projectFilter() || w.projectId === this.projectFilter()) &&
        (!q || `${w.task} ${w.activity} ${w.comment} ${this.projectName(w.projectId)}`.toLowerCase().includes(q)),
    );
  });
  readonly count = computed(() => this.filtered().length);
  readonly total = computed(() => round2(this.filtered().reduce((s, w) => s + w.hours, 0)));
  readonly groups = computed<DayGroup[]>(() => {
    const m = new Map<string, Work[]>();
    this.filtered().forEach((w) => m.set(w.date, [...(m.get(w.date) ?? []), w]));
    return [...m.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([day, works]) => ({
        day,
        label: (day === today() ? 'Today · ' : '') + dayLabel(day),
        hours: round2(works.reduce((s, w) => s + w.hours, 0)),
        works: works.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      }));
  });

  projectName(id: string): string {
    return this.store.project(id)?.name ?? 'Unknown project';
  }
  color(id: string): string {
    return this.store.project(id)?.color ?? '#94a3b8';
  }

  async add(): Promise<void> {
    const date = this.month() === thisMonth() ? today() : `${this.month()}-01`;
    const m = await this.modal.create({
      component: WorkEditModal,
      componentProps: { date, defaultProjectId: this.projectFilter() || undefined },
    });
    await m.present();
  }

  async edit(work: Work): Promise<void> {
    const m = await this.modal.create({ component: WorkEditModal, componentProps: { work } });
    await m.present();
  }

  copyToToday(w: Work): void {
    this.store.saveWork({
      ...w, id: '', date: today(), createdAt: '', status: 'InProgress', source: undefined, syncKey: undefined, syncedAt: undefined,
    });
    void this.say(`Copied to today: ${w.task}`);
  }

  remove(w: Work): void {
    this.store.deleteWork(w.id);
    void this.toast
      .create({
        message: `Deleted: ${w.task}`,
        duration: 4000,
        buttons: [{ text: 'Undo', handler: () => this.store.restoreWork(w) }],
      })
      .then((t) => t.present());
  }

  async exportCsv(): Promise<void> {
    if (!this.filtered().length) return this.say(`No works in ${this.monthName()} to export.`);
    await this.exporter.worksCsv(this.filtered(), `Daily works ${this.month()}.csv`);
  }

  private async say(message: string): Promise<void> {
    await (await this.toast.create({ message, duration: 2000 })).present();
  }
}
