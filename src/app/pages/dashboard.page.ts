import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton, IonButtons, IonCard, IonCardContent, IonCardHeader, IonCardSubtitle, IonCardTitle, IonContent,
  IonFab, IonFabButton, IonHeader, IonIcon, IonTitle, IonToolbar, ModalController,
} from '@ionic/angular';
import {
  addMonths, dayLabel, daysInMonth, monthLabel, monthRange, MONTH_SHORT, periodLabel, round2, thisMonth, today,
} from '../core/dates';
import { worksInPeriod } from '../core/iso';
import { IsoDoc, Project, Work } from '../core/models';
import { StoreService } from '../core/store.service';
import { MonthNavComponent } from '../shared/month-nav.component';
import { SyncButtonComponent } from '../shared/sync-button.component';
import { NewDocModal } from './doc-new.modal';
import { WorkEditModal } from './work-edit.modal';

interface Bar { label: string; hours: number; pct: number; color: string; }
interface CalDay { day: string; n: number; hours: number; level: number; today: boolean; future: boolean; }
interface TrendMonth { month: string; label: string; works: number; sheets: number; total: number; pct: number; current: boolean; }
interface IsoRow { project: Project; hours: number; doc?: IsoDoc; }

@Component({
  selector: 'app-dashboard',
  imports: [
    DecimalPipe, MonthNavComponent, SyncButtonComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent,
    IonCard, IonCardHeader, IonCardTitle, IonCardSubtitle, IonCardContent, IonFab, IonFabButton,
  ],
  template: `
    <ion-header>
      <ion-toolbar class="app-bar">
        <ion-title>Dashboard<span class="title-sub">Hours and ISO documents for the month</span></ion-title>
        <ion-buttons slot="end">
          <app-month-nav [(month)]="month" /><app-sync-button />
          <ion-button class="tb-primary wide-only" fill="solid" color="primary" (click)="addWork(selected())"><ion-icon slot="start" name="add-outline" />Add work</ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <div class="kpis">
          <div class="kpi"><ion-icon class="kpi-icon" name="time-outline" aria-hidden="true" />
            <span class="kpi-label">Hours in {{ monthShort() }}</span><span class="kpi-value">{{ total() | number: '1.0-2' }}<small>h</small></span>
            <span class="kpi-sub">{{ dev() | number: '1.0-2' }} development · {{ test() | number: '1.0-2' }} testing</span></div>
          <div class="kpi"><ion-icon class="kpi-icon" name="calendar-outline" aria-hidden="true" />
            <span class="kpi-label">Days worked</span><span class="kpi-value">{{ daysWorked() }}</span>
            <span class="kpi-sub">{{ avg() | number: '1.1-1' }} h a day on average</span></div>
          <div class="kpi"><ion-icon class="kpi-icon" name="briefcase-outline" aria-hidden="true" />
            <span class="kpi-label">Projects</span><span class="kpi-value">{{ byProject().length }}</span>
            <span class="kpi-sub">with work this month</span></div>
          <div class="kpi" [class.warn]="isoMissing() > 0" [class.ok]="isoRows().length > 0 && !isoMissing()">
            <ion-icon class="kpi-icon" name="document-text-outline" aria-hidden="true" />
            <span class="kpi-label">ISO docs</span>
            <span class="kpi-value">{{ isoRows().length - isoMissing() }}<small>of {{ isoRows().length }}</small></span>
            <span class="kpi-sub">{{ isoMissing() ? isoMissing() + ' still to make' : isoRows().length ? 'all made' : 'none due yet' }}</span></div>
        </div>

        <div class="grid-2">
          <ion-card>
            <ion-card-header>
              <ion-card-title>Daily works calendar</ion-card-title>
              <ion-card-subtitle>Tap a day to see its works</ion-card-subtitle>
            </ion-card-header>
            <ion-card-content>
              <div class="cal">
                @for (d of weekdays; track d) { <div class="cal-head">{{ d }}</div> }
                @for (c of calendar(); track $index) {
                  @if (c) {
                    <button class="cal-day lv{{ c.level }}" [class.today]="c.today" [class.sel]="c.day === selected()"
                            [class.future]="c.future" (click)="selected.set(c.day)"
                            [attr.aria-label]="c.day + ', ' + c.hours + ' hours'">
                      <span class="n">{{ c.n }}</span>
                      @if (c.hours) { <span class="h">{{ c.hours | number: '1.0-1' }}h</span> }
                    </button>
                  } @else { <div></div> }
                }
              </div>
              <div class="legend">
                <span><i class="sw lv0"></i>none</span><span><i class="sw lv1"></i>under 4 h</span>
                <span><i class="sw lv2"></i>4 to 7 h</span><span><i class="sw lv3"></i>7 h or more</span>
                <span><i class="sw today"></i>today</span>
              </div>
              <div class="day-list">
                <div class="day-list-head">
                  <strong>{{ dayTitle() }}</strong><span class="muted num">{{ selectedHours() | number: '1.0-2' }} h</span>
                  <ion-button size="small" fill="outline" (click)="addWork(selected())"><ion-icon slot="start" name="add-outline" />Add</ion-button>
                </div>
                @for (w of selectedWorks(); track w.id) {
                  <button class="work-line" (click)="editWork(w)">
                    <i class="dot" [style.background]="color(w.projectId)"></i>
                    <span class="grow"><b>{{ w.task }}</b><small>{{ projectName(w.projectId) }} · {{ w.activity }}</small></span>
                    <span class="hrs">{{ w.hours }} h</span>
                  </button>
                } @empty { <p class="muted">No works on this day.</p> }
              </div>
            </ion-card-content>
          </ion-card>

          <div>
            <ion-card>
              <ion-card-header>
                <ion-card-title>ISO docs for {{ monthShort() }}</ion-card-title>
                <ion-card-subtitle>One D&amp;D timing plan per project</ion-card-subtitle>
              </ion-card-header>
              <ion-card-content class="flush">
                @for (r of isoRows(); track r.project.id) {
                  <button class="iso-line" (click)="openIso(r)">
                    <i class="dot" [style.background]="r.project.color"></i>
                    <span class="grow"><b>{{ r.project.name }}</b>
                      <small>{{ r.hours | number: '1.0-2' }} h logged{{ r.doc ? ' · ' + period(r.doc) : '' }}</small></span>
                    @if (r.doc) {
                      <span class="pill" [attr.data-s]="r.doc.status">{{ r.doc.status }}</span>
                    } @else {
                      <span class="pill" data-s="todo">Make doc</span>
                    }
                    <ion-icon name="chevron-forward" aria-hidden="true" />
                  </button>
                } @empty {
                  <p class="panel-empty">No works or docs this month yet.</p>
                }
              </ion-card-content>
            </ion-card>

            <ion-card>
              <ion-card-header><ion-card-title>Hours by project</ion-card-title></ion-card-header>
              <ion-card-content>
                @for (b of byProject(); track b.label) {
                  <div class="hbar"><span class="hbar-label">{{ b.label }}</span>
                    <span class="hbar-track"><span class="hbar-fill" [style.width.%]="b.pct" [style.background]="b.color"></span></span>
                    <span class="hbar-val">{{ b.hours | number: '1.0-2' }} h</span></div>
                } @empty { <p class="muted">No hours logged in {{ monthShort() }}.</p> }
              </ion-card-content>
            </ion-card>

            <ion-card>
              <ion-card-header><ion-card-title>Hours by ISO activity</ion-card-title></ion-card-header>
              <ion-card-content>
                @for (b of byActivity(); track b.label) {
                  <div class="hbar"><span class="hbar-label">{{ b.label }}</span>
                    <span class="hbar-track"><span class="hbar-fill" [style.width.%]="b.pct" [style.background]="b.color"></span></span>
                    <span class="hbar-val">{{ b.hours | number: '1.0-2' }} h</span></div>
                } @empty { <p class="muted">No hours logged in {{ monthShort() }}.</p> }
              </ion-card-content>
            </ion-card>
          </div>
        </div>

        <ion-card>
          <ion-card-header>
            <ion-card-title>Hours per month</ion-card-title>
            <ion-card-subtitle>12 months to {{ monthShort() }}. Months with no daily works use the hours on that month's ISO sheets.</ion-card-subtitle>
          </ion-card-header>
          <ion-card-content>
            <div class="trend">
              @for (t of trend(); track t.month) {
                <button class="trend-col" [class.cur]="t.current" (click)="month.set(t.month)" [title]="t.label + ': ' + t.total + ' h'" [attr.aria-label]="t.label + ': ' + t.total + ' hours'">
                  <span class="trend-val">{{ t.total ? (t.total | number: '1.0-0') : '' }}</span>
                  <span class="trend-bar" [style.height.%]="t.pct * 0.86" [class.sheet]="!t.works && t.sheets" [class.none]="!t.total"></span>
                </button>
              }
            </div>
            <div class="trend-labels" aria-hidden="true">
              @for (t of trend(); track t.month) { <span [class.cur]="t.current">{{ t.label }}</span> }
            </div>
            <div class="legend"><span><i class="sw works"></i>daily works</span><span><i class="sw sheet"></i>from ISO sheets</span></div>
          </ion-card-content>
        </ion-card>
      </div>
      <ion-fab class="narrow-only" slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="addWork(selected())" aria-label="Add work"><ion-icon name="add-outline" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
})
export class DashboardPage {
  private readonly store = inject(StoreService);
  private readonly modal = inject(ModalController);
  private readonly router = inject(Router);

  readonly month = signal(thisMonth());
  readonly selected = signal(today());
  readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  readonly monthShort = computed(() => monthLabel(this.month()));
  readonly monthWorks = computed(() => this.store.works().filter((w) => w.date.startsWith(this.month())));
  readonly total = computed(() => round2(this.monthWorks().reduce((s, w) => s + w.hours, 0)));
  readonly dev = computed(() => round2(this.monthWorks().filter((w) => w.kind === 'development').reduce((s, w) => s + w.hours, 0)));
  readonly test = computed(() => round2(this.total() - this.dev()));
  readonly daysWorked = computed(() => new Set(this.monthWorks().map((w) => w.date)).size);
  readonly avg = computed(() => (this.daysWorked() ? this.total() / this.daysWorked() : 0));

  readonly byProject = computed<Bar[]>(() => {
    const m = new Map<string, number>();
    this.monthWorks().forEach((w) => m.set(w.projectId, (m.get(w.projectId) ?? 0) + w.hours));
    const max = Math.max(1, ...m.values());
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, h]) => ({ label: this.projectName(id), hours: round2(h), pct: (h / max) * 100, color: this.color(id) }));
  });

  readonly byActivity = computed<Bar[]>(() => {
    const m = new Map<string, number>();
    this.monthWorks().forEach((w) => m.set(w.activity, (m.get(w.activity) ?? 0) + w.hours));
    const max = Math.max(1, ...m.values());
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([a, h]) => ({ label: a, hours: round2(h), pct: (h / max) * 100, color: 'var(--ion-color-primary)' }));
  });

  /** Monday-first grid of the month; null pads the first week. */
  readonly calendar = computed<(CalDay | null)[]>(() => {
    const m = this.month();
    const hours = new Map<string, number>();
    this.monthWorks().forEach((w) => hours.set(w.date, (hours.get(w.date) ?? 0) + w.hours));
    const [y, mo] = m.split('-').map(Number);
    const lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
    const t = today();
    const days: (CalDay | null)[] = Array(lead).fill(null);
    for (let n = 1; n <= daysInMonth(m); n++) {
      const day = `${m}-${String(n).padStart(2, '0')}`;
      const h = round2(hours.get(day) ?? 0);
      days.push({ day, n, hours: h, level: h === 0 ? 0 : h < 4 ? 1 : h < 7 ? 2 : 3, today: day === t, future: day > t });
    }
    return days;
  });

  readonly selectedWorks = computed(() =>
    this.store.works().filter((w) => w.date === this.selected()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  );
  readonly selectedHours = computed(() => this.selectedWorks().reduce((s, w) => s + w.hours, 0));
  readonly dayTitle = computed(() => (this.selected() === today() ? 'Today, ' : '') + dayLabel(this.selected()));

  /** Projects with works this month or a doc covering it, and that doc. */
  readonly isoRows = computed<IsoRow[]>(() => {
    const m = this.month();
    const docs = this.store.docs().filter((d) => d.periodFrom <= m && d.periodTo >= m);
    const ids = new Set([...this.monthWorks().map((w) => w.projectId), ...docs.map((d) => d.projectId)]);
    return [...ids]
      .map((id) => this.store.project(id))
      .filter((p): p is Project => !!p)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((project) => ({
        project,
        hours: round2(worksInPeriod(this.monthWorks(), project.id, m, m).reduce((s, w) => s + w.hours, 0)),
        doc: docs.find((d) => d.projectId === project.id),
      }));
  });
  readonly isoMissing = computed(() => this.isoRows().filter((r) => !r.doc).length);

  readonly trend = computed<TrendMonth[]>(() => {
    const end = this.month();
    const months = monthRange(addMonths(end, -11), end);
    const works = new Map<string, number>();
    this.store.works().forEach((w) => works.set(w.date.slice(0, 7), (works.get(w.date.slice(0, 7)) ?? 0) + w.hours));
    const sheets = new Map<string, number>();
    this.store.docs().forEach((d) => {
      const span = monthRange(d.periodFrom, d.periodTo);
      const h = (d.actualDevHours + d.actualTestHours) / span.length;
      span.forEach((m) => sheets.set(m, (sheets.get(m) ?? 0) + h));
    });
    const rows = months.map((m) => {
      const wk = round2(works.get(m) ?? 0);
      const sh = round2(sheets.get(m) ?? 0);
      return { month: m, label: MONTH_SHORT[Number(m.slice(5)) - 1], works: wk, sheets: sh, total: wk || sh, pct: 0, current: m === end };
    });
    const max = Math.max(1, ...rows.map((r) => r.total));
    return rows.map((r) => ({ ...r, pct: (r.total / max) * 100 }));
  });

  constructor() {
    // Keep the chosen day inside the month on screen.
    effect(() => {
      const m = this.month();
      untracked(() => {
        if (!this.selected().startsWith(m)) this.selected.set(m === thisMonth() ? today() : `${m}-01`);
      });
    });
  }

  projectName(id: string): string {
    return this.store.project(id)?.name ?? 'Unknown project';
  }
  color(id: string): string {
    return this.store.project(id)?.color ?? '#94a3b8';
  }
  period(d: IsoDoc): string {
    return periodLabel(d.periodFrom, d.periodTo);
  }

  async addWork(date: string): Promise<void> {
    const m = await this.modal.create({ component: WorkEditModal, componentProps: { date } });
    await m.present();
  }

  async editWork(work: Work): Promise<void> {
    const m = await this.modal.create({ component: WorkEditModal, componentProps: { work } });
    await m.present();
  }

  async openIso(r: IsoRow): Promise<void> {
    if (r.doc) {
      await this.router.navigate(['/tabs/docs', r.doc.id]);
      return;
    }
    const m = await this.modal.create({
      component: NewDocModal,
      componentProps: { projectId: r.project.id, from: this.month(), to: this.month() },
    });
    await m.present();
  }
}
