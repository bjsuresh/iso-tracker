import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton, IonButtons, IonCard, IonCardContent, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonLabel, IonSegment,
  IonSegmentButton, IonTitle, IonToolbar, ModalController,
} from '@ionic/angular';
import { monthLabel, periodLabel, round2, thisMonth } from '../core/dates';
import { Project } from '../core/models';
import { StoreService } from '../core/store.service';
import { ProjectEditModal } from './project-edit.modal';

interface ProjectStats { p: Project; month: number; total: number; days: number; docs: number; lastDoc: string; lastWork: string; }

@Component({
  selector: 'app-projects',
  imports: [
    FormsModule, DecimalPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonSegment, IonSegmentButton, IonLabel,
    IonCard, IonCardContent, IonIcon, IonFab, IonFabButton,
  ],
  template: `
    <ion-header>
      <ion-toolbar class="app-bar">
        <ion-title>Projects<span class="title-sub">Project list</span></ion-title>
        <ion-buttons slot="end">
          <ion-button class="tb-primary wide-only" fill="solid" color="primary" (click)="edit()"><ion-icon slot="start" name="add-outline" />New project</ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar class="sub-bar">
        <ion-segment [ngModel]="tab()" (ngModelChange)="tab.set($event)">
          <ion-segment-button value="active"><ion-label>Active ({{ count(true) }})</ion-label></ion-segment-button>
          <ion-segment-button value="archived"><ion-label>Archived ({{ count(false) }})</ion-label></ion-segment-button>
        </ion-segment>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <div class="project-grid">
          @for (s of stats(); track s.p.id) {
            <ion-card button (click)="edit(s.p)" class="project-card" [style.--accent-c]="s.p.color">
              <ion-card-content>
                <div class="pc-head">
                  <div class="grow"><h2>{{ s.p.name }}</h2><p>{{ s.p.developedBy }}</p></div>
                  <span class="reg-ver">{{ s.p.version ? 'v' + s.p.version : 'No version' }}</span>
                </div>
                <div class="pc-stats">
                  <div><span class="l">{{ monthName }}</span><span class="v">{{ s.month | number: '1.0-2' }} h</span></div>
                  <div><span class="l">All time</span><span class="v">{{ s.total | number: '1.0-0' }} h</span></div>
                  <div><span class="l">ISO docs</span><span class="v">{{ s.docs }}</span></div>
                </div>
                <p class="pc-foot">
                  {{ s.lastWork ? 'Last work ' + s.lastWork : 'No daily works yet' }}{{ s.lastDoc ? ' · last ISO doc ' + s.lastDoc : '' }}
                </p>
              </ion-card-content>
            </ion-card>
          } @empty {
            <div class="empty"><ion-icon name="briefcase-outline" /><p>No {{ tab() }} projects.</p></div>
          }
        </div>
      </div>
      <ion-fab class="narrow-only" slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="edit()" aria-label="New project"><ion-icon name="add-outline" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
})
export class ProjectsPage {
  private readonly store = inject(StoreService);
  private readonly modal = inject(ModalController);

  readonly tab = signal<'active' | 'archived'>('active');
  readonly monthName = monthLabel(thisMonth());

  readonly stats = computed<ProjectStats[]>(() => {
    const m = thisMonth();
    return this.store
      .projects()
      .filter((p) => p.active === (this.tab() === 'active'))
      .map((p) => {
        const works = this.store.works().filter((w) => w.projectId === p.id);
        const docs = this.store.docs().filter((d) => d.projectId === p.id);
        const lastWork = works.reduce((a, w) => (w.date > a ? w.date : a), '');
        const lastDoc = docs[0];
        return {
          p,
          month: round2(works.filter((w) => w.date.startsWith(m)).reduce((s, w) => s + w.hours, 0)),
          total: round2(works.reduce((s, w) => s + w.hours, 0)),
          days: new Set(works.map((w) => w.date)).size,
          docs: docs.length,
          lastDoc: lastDoc ? periodLabel(lastDoc.periodFrom, lastDoc.periodTo) : '',
          lastWork,
        };
      });
  });

  count(active: boolean): number {
    return this.store.projects().filter((p) => p.active === active).length;
  }

  async edit(project?: Project): Promise<void> {
    const m = await this.modal.create({ component: ProjectEditModal, componentProps: { project } });
    await m.present();
  }
}
