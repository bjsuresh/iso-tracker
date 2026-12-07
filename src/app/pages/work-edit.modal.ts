import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertController, IonButton, IonButtons, IonChip, IonContent, IonFooter, IonHeader, IonIcon, IonInput, IonItem,
  IonLabel, IonList, IonListHeader, IonNote, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTextarea,
  IonTitle, IonToolbar, ModalController, ToastController,
} from '@ionic/angular';
import { today } from '../core/dates';
import { ACTIVITIES, Work } from '../core/models';
import { StoreService } from '../core/store.service';

/** Add or edit one daily work. Resolves with role "saved" or "deleted". */
@Component({
  selector: 'app-work-edit',
  imports: [
    FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonList, IonItem, IonInput,
    IonSelect, IonSelectOption, IonTextarea, IonSegment, IonSegmentButton, IonLabel, IonChip, IonFooter, IonIcon,
    IonListHeader, IonNote,
  ],
  template: `
    <ion-header>
      <ion-toolbar color="primary">
        <ion-buttons slot="start"><ion-button (click)="close()">Cancel</ion-button></ion-buttons>
        <ion-title>{{ isNew ? 'Add work' : 'Edit work' }}</ion-title>
        <ion-buttons slot="end"><ion-button strong (click)="save(false)">Save</ion-button></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding-vertical">
      @if (w.source === 'sync') {
        <div class="notice sync-note">Filled by Sync from your Claude Code sessions and git commits. If you change it, Sync keeps your version.</div>
      }
      <ion-list lines="full" class="form-list">
        <ion-item>
          <ion-input type="date" label="Date" labelPlacement="stacked" [(ngModel)]="w.date" />
        </ion-item>
        <ion-item>
          <ion-select label="Project" labelPlacement="stacked" interface="popover" placeholder="Choose a project"
                      [(ngModel)]="w.projectId" (ionChange)="projectId.set(w.projectId)">
            @for (p of projectOptions(); track p.id) {
              <ion-select-option [value]="p.id">{{ p.name }}{{ p.version ? ' · v' + p.version : '' }}</ion-select-option>
            }
          </ion-select>
        </ion-item>
        <ion-item>
          <ion-select label="Activity (ISO form row)" labelPlacement="stacked" interface="popover" [(ngModel)]="w.activity">
            @for (a of activities; track a) {
              <ion-select-option [value]="a">{{ a }}</ion-select-option>
            }
          </ion-select>
        </ion-item>
        <ion-item>
          <ion-textarea label="Work done" labelPlacement="stacked" [autoGrow]="true" rows="2"
                        placeholder="e.g. Login screen redesign, VAPT fix for session tokens" [(ngModel)]="w.task" />
        </ion-item>
        @if (recentTasks().length) {
          <div class="chip-row">
            <ion-note>Recent:</ion-note>
            @for (t of recentTasks(); track t.task) {
              <ion-chip (click)="useRecent(t)">{{ t.task }}</ion-chip>
            }
          </div>
        }
        <ion-item>
          <ion-input type="number" inputmode="decimal" label="Hours" labelPlacement="stacked" min="0" max="24" step="0.25"
                     [(ngModel)]="w.hours" />
        </ion-item>
        <div class="chip-row">
          @for (h of quickHours; track h) {
            <ion-chip [outline]="w.hours !== h" (click)="w.hours = h">{{ h }} h</ion-chip>
          }
        </div>
        <ion-list-header><ion-label>Hours count as</ion-label></ion-list-header>
        <ion-segment [(ngModel)]="w.kind" class="seg">
          <ion-segment-button value="development"><ion-label>Development</ion-label></ion-segment-button>
          <ion-segment-button value="testing"><ion-label>Testing</ion-label></ion-segment-button>
        </ion-segment>
        <ion-list-header><ion-label>Status</ion-label></ion-list-header>
        <ion-segment [(ngModel)]="w.status" class="seg">
          <ion-segment-button value="InProgress"><ion-label>In progress</ion-label></ion-segment-button>
          <ion-segment-button value="Completed"><ion-label>Completed</ion-label></ion-segment-button>
        </ion-segment>
        <ion-item>
          <ion-input label="Responsibility" labelPlacement="stacked" [(ngModel)]="w.responsibility" />
        </ion-item>
        <ion-item>
          <ion-input label="Review comment (optional)" labelPlacement="stacked" placeholder="Shown in Review Comments on the ISO form"
                     [(ngModel)]="w.comment" />
        </ion-item>
      </ion-list>
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        @if (isNew) {
          <ion-button slot="start" fill="clear" (click)="save(true)"><ion-icon slot="start" name="add-outline" />Save and add another</ion-button>
        } @else {
          <ion-button slot="start" fill="clear" color="danger" (click)="remove()"><ion-icon slot="start" name="trash-outline" />Delete</ion-button>
        }
        <ion-button slot="end" (click)="save(false)"><ion-icon slot="start" name="save-outline" />Save</ion-button>
      </ion-toolbar>
    </ion-footer>
  `,
})
export class WorkEditModal implements OnInit {
  private readonly store = inject(StoreService);
  private readonly modalCtrl = inject(ModalController);
  private readonly toast = inject(ToastController);
  private readonly alert = inject(AlertController);

  /** Set by the caller through componentProps. */
  work?: Work;
  date?: string;
  defaultProjectId?: string;

  readonly activities = ACTIVITIES;
  readonly quickHours = [1, 2, 4, 6, 8, 9];
  isNew = true;
  w!: Work;
  readonly projectId = signal('');

  readonly projectOptions = computed(() =>
    this.store.projects().filter((p) => p.active || p.id === this.projectId()),
  );

  /** Last few different tasks on this project, newest first. */
  readonly recentTasks = computed(() => {
    const seen = new Set<string>();
    return this.store
      .works()
      .filter((w) => w.projectId === this.projectId() && w.task)
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))
      .filter((w) => !seen.has(w.task) && seen.add(w.task))
      .slice(0, 4);
  });

  ngOnInit(): void {
    this.isNew = !this.work;
    this.w = this.work ? { ...this.work } : this.blank(this.date ?? today(), this.defaultProjectId);
    this.projectId.set(this.w.projectId);
  }

  private blank(date: string, projectId?: string): Work {
    const last = [...this.store.works()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const pid = projectId ?? last?.projectId ?? this.store.activeProjects()[0]?.id ?? '';
    return {
      id: '',
      date,
      projectId: pid,
      activity: last?.projectId === pid ? last.activity : 'Program development',
      task: '',
      hours: 8,
      kind: 'development',
      status: 'InProgress',
      responsibility: this.store.settings().developerName,
      comment: '',
      createdAt: '',
      updatedAt: '',
    };
  }

  useRecent(t: Work): void {
    this.w.task = t.task;
    this.w.activity = t.activity;
    this.w.kind = t.kind;
  }

  private async problem(): Promise<string | null> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.w.date)) return 'Choose a date.';
    if (!this.w.projectId) return 'Choose a project (add one on the Projects tab).';
    if (!this.w.task.trim()) return 'Write what you worked on.';
    const h = Number(this.w.hours);
    if (!(h > 0 && h <= 24)) return 'Hours must be more than 0 and at most 24.';
    return null;
  }

  async save(another: boolean): Promise<void> {
    const msg = await this.problem();
    if (msg) {
      await (await this.toast.create({ message: msg, duration: 2500, color: 'warning', position: 'top' })).present();
      return;
    }
    this.store.saveWork({ ...this.w, task: this.w.task.trim(), hours: Number(this.w.hours) });
    if (another) {
      const { date, projectId, activity } = this.w;
      this.w = { ...this.blank(date, projectId), activity };
      await (await this.toast.create({ message: 'Saved. Add the next one.', duration: 1500, position: 'top' })).present();
      return;
    }
    await this.modalCtrl.dismiss(null, 'saved');
  }

  async remove(): Promise<void> {
    const a = await this.alert.create({
      header: 'Delete this work?',
      message: `${this.w.date} · ${this.w.hours} h · ${this.w.task}`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive', handler: () => this.store.deleteWork(this.w.id) },
      ],
    });
    await a.present();
    if ((await a.onDidDismiss()).role === 'destructive') await this.modalCtrl.dismiss(null, 'deleted');
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
