import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonList, IonNote, IonSelect,
  IonSelectOption, IonTitle, IonToolbar, ModalController,
} from '@ionic/angular';
import { monthRange, periodLabel, thisMonth } from '../core/dates';
import { generateDoc, hoursOf, worksInPeriod } from '../core/iso';
import { StoreService } from '../core/store.service';

/** Choose project and months, then make the ISO doc from the daily works. */
@Component({
  selector: 'app-doc-new',
  imports: [
    FormsModule, DecimalPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonList, IonItem,
    IonSelect, IonSelectOption, IonInput, IonNote,
  ],
  template: `
    <ion-header>
      <ion-toolbar color="primary">
        <ion-buttons slot="start"><ion-button (click)="close()">Cancel</ion-button></ion-buttons>
        <ion-title>New ISO doc</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <p class="muted">Makes a D&amp;D/D/01 Design &amp; Development Timing Plan from your daily works. You can edit every field afterwards.</p>
      <ion-list lines="full" class="form-list">
        <ion-item>
          <ion-select label="Project" labelPlacement="stacked" interface="popover" [ngModel]="projectSig()" (ngModelChange)="projectSig.set($event)">
            @for (p of store.projects(); track p.id) {
              <ion-select-option [value]="p.id">{{ p.name }}{{ p.active ? '' : ' (archived)' }}</ion-select-option>
            }
          </ion-select>
        </ion-item>
        <ion-item>
          <ion-input type="month" label="From month" labelPlacement="stacked" [ngModel]="fromSig()" (ngModelChange)="fromSig.set($event)" />
        </ion-item>
        <ion-item>
          <ion-input type="month" label="To month" labelPlacement="stacked" [ngModel]="toSig()" (ngModelChange)="toSig.set($event)" />
        </ion-item>
      </ion-list>
      @if (problem(); as p) {
        <p class="error">{{ p }}</p>
      } @else {
        <div class="summary-box">
          <strong>{{ label() }}</strong>
          <span>{{ count() }} daily {{ count() === 1 ? 'work' : 'works' }} · {{ hours().dev | number: '1.0-2' }} h development · {{ hours().test | number: '1.0-2' }} h testing</span>
          @if (existing(); as d) {
            <ion-note color="warning">A doc for this project and period already exists. Opening it.</ion-note>
          } @else if (!count()) {
            <ion-note>No daily works in this period. The doc starts empty; add rows by hand or log works first.</ion-note>
          }
        </div>
      }
      <ion-button expand="block" class="ion-margin-top" [disabled]="!!problem()" (click)="create()">
        {{ existing() ? 'Open doc' : 'Make doc' }}
      </ion-button>
    </ion-content>
  `,
})
export class NewDocModal implements OnInit {
  readonly store = inject(StoreService);
  private readonly modalCtrl = inject(ModalController);
  private readonly router = inject(Router);

  projectId?: string;
  from?: string;
  to?: string;

  readonly projectSig = signal('');
  readonly fromSig = signal(thisMonth());
  readonly toSig = signal(thisMonth());

  readonly problem = computed(() => {
    const f = this.fromSig(), t = this.toSig();
    if (!this.projectSig()) return 'Choose a project.';
    if (!/^\d{4}-\d{2}$/.test(f) || !/^\d{4}-\d{2}$/.test(t)) return 'Choose both months.';
    if (t < f) return 'The "to" month is before the "from" month.';
    if (monthRange(f, t).length > 3) return 'The form has three month columns: choose at most 3 months.';
    return null;
  });
  readonly works = computed(() => worksInPeriod(this.store.works(), this.projectSig(), this.fromSig(), this.toSig()));
  readonly count = computed(() => this.works().length);
  readonly hours = computed(() => hoursOf(this.works()));
  readonly label = computed(() => `${this.store.project(this.projectSig())?.name ?? ''}, ${periodLabel(this.fromSig(), this.toSig())}`);
  readonly existing = computed(() =>
    this.store.docs().find((d) => d.projectId === this.projectSig() && d.periodFrom === this.fromSig() && d.periodTo === this.toSig()),
  );

  ngOnInit(): void {
    this.projectSig.set(this.projectId ?? this.store.activeProjects()[0]?.id ?? '');
    if (this.from) this.fromSig.set(this.from);
    if (this.to) this.toSig.set(this.to);
  }

  async create(): Promise<void> {
    if (this.problem()) return;
    let id = this.existing()?.id;
    if (!id) {
      const project = this.store.project(this.projectSig())!;
      const doc = generateDoc(project, this.store.works(), this.fromSig(), this.toSig(), this.store.settings());
      this.store.saveDoc(doc);
      id = doc.id;
    }
    await this.modalCtrl.dismiss(id, 'created');
    await this.router.navigate(['/tabs/docs', id]);
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
