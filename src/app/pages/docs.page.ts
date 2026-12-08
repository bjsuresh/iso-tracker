import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonLabel, IonSearchbar, IonSegment,
  IonSegmentButton, IonSelect, IonSelectOption, IonTitle, IonToolbar, ModalController,
} from '@ionic/angular';
import { periodLabel } from '../core/dates';
import { DocStatus, IsoDoc } from '../core/models';
import { StoreService } from '../core/store.service';
import { NewDocModal } from './doc-new.modal';

@Component({
  selector: 'app-docs',
  imports: [
    FormsModule, DecimalPipe, RouterLink, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonSearchbar,
    IonSelect, IonSelectOption, IonSegment, IonSegmentButton, IonLabel, IonIcon, IonFab, IonFabButton,
  ],
  template: `
    <ion-header>
      <ion-toolbar class="app-bar">
        <ion-title>ISO audit docs<span class="title-sub">Document register</span></ion-title>
        <ion-buttons slot="end">
          <ion-button class="tb-primary wide-only" fill="solid" color="primary" (click)="create()"><ion-icon slot="start" name="add-outline" />New ISO doc</ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar class="sub-bar">
        <div class="filter-bar">
          <ion-searchbar placeholder="Search docs" [debounce]="150" [ngModel]="query()" (ngModelChange)="query.set($event ?? '')" />
          <ion-select aria-label="Project" interface="popover" [ngModel]="projectFilter()" (ngModelChange)="projectFilter.set($event)">
            <ion-select-option value="">All projects</ion-select-option>
            @for (p of store.projects(); track p.id) {
              <ion-select-option [value]="p.id">{{ p.name }}</ion-select-option>
            }
          </ion-select>
        </div>
      </ion-toolbar>
      <ion-toolbar class="sub-bar">
        <ion-segment [ngModel]="statusFilter()" (ngModelChange)="statusFilter.set($event)">
          <ion-segment-button value=""><ion-label>All ({{ store.docs().length }})</ion-label></ion-segment-button>
          @for (s of statuses; track s) {
            <ion-segment-button [value]="s"><ion-label>{{ s }} ({{ countOf(s) }})</ion-label></ion-segment-button>
          }
        </ion-segment>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (years().length) {
          <div class="register-wrap" role="region" aria-labelledby="register-caption">
            <table class="register">
              <caption id="register-caption" class="ion-hide">ISO audit documents, newest year first</caption>
              <thead>
                <tr><th scope="col">Project</th><th scope="col">Period</th><th scope="col" class="num">Hours, actual of target</th><th scope="col" class="num">Rows</th><th scope="col">Status</th></tr>
              </thead>
              @for (y of years(); track y.year) {
                <tbody>
                  <tr class="group"><th colspan="5" scope="rowgroup">{{ y.year }}<span class="count">{{ y.docs.length }} {{ y.docs.length === 1 ? 'doc' : 'docs' }}</span></th></tr>
                  @for (d of y.docs; track d.id) {
                    <tr class="doc" (click)="open(d)">
                      <th scope="row">
                        <span class="reg-name">
                          <i class="dot" [style.background]="color(d.projectId)"></i>
                          <a [routerLink]="['/tabs/docs', d.id]" (click)="$event.stopPropagation()">{{ d.projectName }}</a>
                          @if (d.version) { <span class="reg-ver">v{{ d.version }}</span> }
                        </span>
                        @if (d.source === 'imported') { <span class="reg-file">From {{ d.fileName }}</span> }
                      </th>
                      <td>{{ period(d) }}</td>
                      <td class="num">
                        {{ d.actualDevHours + d.actualTestHours | number: '1.0-2' }} of {{ d.targetDevHours + d.targetTestHours | number: '1.0-2' }} h
                        <span class="meter" [class.over]="pct(d) >= 100" aria-hidden="true"><i [style.width.%]="pct(d)"></i></span>
                      </td>
                      <td class="num">{{ d.rows.length }}</td>
                      <td><span class="pill" [attr.data-s]="d.status">{{ d.status }}</span></td>
                    </tr>
                  }
                </tbody>
              }
            </table>
          </div>
        } @else {
          <div class="empty">
            <ion-icon name="document-text-outline" />
            <p>No ISO docs{{ query() || projectFilter() || statusFilter() ? ' that match' : ' yet' }}.</p>
          </div>
        }
      </div>
      <ion-fab class="narrow-only" slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="create()" aria-label="New ISO doc"><ion-icon name="add-outline" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
})
export class DocsPage {
  readonly store = inject(StoreService);
  private readonly modal = inject(ModalController);
  private readonly router = inject(Router);

  readonly statuses: DocStatus[] = ['Draft', 'Submitted', 'Approved'];
  readonly query = signal('');
  readonly projectFilter = signal('');
  readonly statusFilter = signal<DocStatus | ''>('');

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store.docs().filter(
      (d) =>
        (!this.projectFilter() || d.projectId === this.projectFilter()) &&
        (!this.statusFilter() || d.status === this.statusFilter()) &&
        (!q || `${d.projectName} ${d.version} ${d.fileName ?? ''} ${this.period(d)}`.toLowerCase().includes(q)),
    );
  });
  readonly years = computed(() => {
    const m = new Map<string, IsoDoc[]>();
    this.filtered().forEach((d) => m.set(d.periodTo.slice(0, 4), [...(m.get(d.periodTo.slice(0, 4)) ?? []), d]));
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, docs]) => ({ year, docs }));
  });

  countOf(s: DocStatus): number {
    return this.store.docs().filter((d) => d.status === s).length;
  }
  period(d: IsoDoc): string {
    return periodLabel(d.periodFrom, d.periodTo);
  }
  color(id: string): string {
    return this.store.project(id)?.color ?? '#94a3b8';
  }
  /** Actual hours as a share of the target, for the small bar. */
  pct(d: IsoDoc): number {
    const target = d.targetDevHours + d.targetTestHours;
    return target > 0 ? Math.min(100, ((d.actualDevHours + d.actualTestHours) / target) * 100) : 0;
  }
  open(d: IsoDoc): void {
    void this.router.navigate(['/tabs/docs', d.id]);
  }

  async create(): Promise<void> {
    const m = await this.modal.create({
      component: NewDocModal,
      componentProps: { projectId: this.projectFilter() || undefined },
    });
    await m.present();
  }
}
