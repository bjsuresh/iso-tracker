import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  IonBadge, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonItemDivider, IonItemGroup, IonLabel,
  IonList, IonSearchbar, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTitle, IonToolbar,
  ModalController,
} from '@ionic/angular';
import { periodLabel } from '../core/dates';
import { DocStatus, IsoDoc } from '../core/models';
import { StoreService } from '../core/store.service';
import { NewDocModal } from './doc-new.modal';

@Component({
  selector: 'app-docs',
  imports: [
    FormsModule, DecimalPipe, RouterLink, IonHeader, IonToolbar, IonTitle, IonContent, IonSearchbar, IonSelect,
    IonSelectOption, IonSegment, IonSegmentButton, IonLabel, IonList, IonItemGroup, IonItemDivider, IonItem, IonBadge,
    IonIcon, IonFab, IonFabButton,
  ],
  template: `
    <ion-header>
      <ion-toolbar color="primary"><ion-title>ISO audit docs</ion-title></ion-toolbar>
      <ion-toolbar>
        <div class="filter-bar">
          <ion-searchbar placeholder="Search" [debounce]="150" [ngModel]="query()" (ngModelChange)="query.set($event ?? '')" />
          <ion-select aria-label="Project" interface="popover" [ngModel]="projectFilter()" (ngModelChange)="projectFilter.set($event)">
            <ion-select-option value="">All projects</ion-select-option>
            @for (p of store.projects(); track p.id) {
              <ion-select-option [value]="p.id">{{ p.name }}</ion-select-option>
            }
          </ion-select>
        </div>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [ngModel]="statusFilter()" (ngModelChange)="statusFilter.set($event)">
          <ion-segment-button value=""><ion-label>All ({{ store.docs().length }})</ion-label></ion-segment-button>
          @for (s of statuses; track s) {
            <ion-segment-button [value]="s"><ion-label>{{ s }} ({{ countOf(s) }})</ion-label></ion-segment-button>
          }
        </ion-segment>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page narrow">
        <ion-list>
          @for (y of years(); track y.year) {
            <ion-item-group>
              <ion-item-divider sticky><ion-label>{{ y.year }}</ion-label><ion-badge slot="end" color="medium">{{ y.docs.length }}</ion-badge></ion-item-divider>
              @for (d of y.docs; track d.id) {
                <ion-item [routerLink]="['/tabs/docs', d.id]" [detail]="true">
                  <i class="dot" slot="start" [style.background]="color(d.projectId)"></i>
                  <ion-label class="ion-text-wrap">
                    <h3>{{ d.projectName }}{{ d.version ? ' · v' + d.version : '' }}</h3>
                    <p>{{ period(d) }} · {{ d.actualDevHours + d.actualTestHours | number: '1.0-2' }} h of {{ d.targetDevHours + d.targetTestHours | number: '1.0-2' }} h target · {{ d.rows.length }} rows</p>
                    @if (d.source === 'imported') { <p class="muted small">From {{ d.fileName }}</p> }
                  </ion-label>
                  <ion-badge slot="end" [color]="statusColor(d.status)">{{ d.status }}</ion-badge>
                </ion-item>
              }
            </ion-item-group>
          } @empty {
            <div class="empty">
              <ion-icon name="document-text-outline" />
              <p>No ISO docs{{ query() || projectFilter() || statusFilter() ? ' that match' : ' yet' }}.</p>
            </div>
          }
        </ion-list>
      </div>
      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="create()" aria-label="New ISO doc"><ion-icon name="add-outline" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
})
export class DocsPage {
  readonly store = inject(StoreService);
  private readonly modal = inject(ModalController);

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
  statusColor(s: string): string {
    return s === 'Approved' ? 'success' : s === 'Submitted' ? 'primary' : 'medium';
  }

  async create(): Promise<void> {
    const m = await this.modal.create({
      component: NewDocModal,
      componentProps: { projectId: this.projectFilter() || undefined },
    });
    await m.present();
  }
}
