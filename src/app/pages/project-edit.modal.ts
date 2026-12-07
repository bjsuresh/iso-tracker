import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertController, IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonIcon, IonInput, IonItem, IonLabel,
  IonList, IonListHeader, IonTextarea, IonTitle, IonToggle, IonToolbar, ModalController, ToastController,
} from '@ionic/angular';
import { Project, PROJECT_COLORS } from '../core/models';
import { StoreService } from '../core/store.service';

@Component({
  selector: 'app-project-edit',
  imports: [
    FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonList, IonItem, IonInput,
    IonTextarea, IonToggle, IonListHeader, IonLabel, IonFooter, IonIcon,
  ],
  template: `
    <ion-header>
      <ion-toolbar color="primary">
        <ion-buttons slot="start"><ion-button (click)="close()">Cancel</ion-button></ion-buttons>
        <ion-title>{{ isNew ? 'New project' : 'Edit project' }}</ion-title>
        <ion-buttons slot="end"><ion-button strong (click)="save()">Save</ion-button></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding-vertical">
      <ion-list lines="full" class="form-list">
        <ion-item><ion-input label="Project name" labelPlacement="stacked" placeholder="e.g. SAMA Mobile App" [(ngModel)]="p.name" /></ion-item>
        <ion-item><ion-input label="Current version" labelPlacement="stacked" placeholder="e.g. 2.4" [(ngModel)]="p.version" /></ion-item>
        <ion-item><ion-input label="Enquiry No." labelPlacement="stacked" [(ngModel)]="p.enquiryNo" /></ion-item>
        <ion-item><ion-input label="Developed by" labelPlacement="stacked" [(ngModel)]="p.developedBy" /></ion-item>
        <ion-item>
          <ion-input type="number" label="Target hours per month (for new ISO docs)" labelPlacement="stacked" min="0"
                     placeholder="0 = use the hours actually logged" [(ngModel)]="p.monthlyTargetHours" />
        </ion-item>
        <ion-list-header><ion-label>Colour</ion-label></ion-list-header>
        <div class="swatches">
          @for (c of colors; track c) {
            <button class="swatch" [style.background]="c" [class.sel]="p.color === c" (click)="p.color = c" [attr.aria-label]="'Colour ' + c"></button>
          }
        </div>
        <ion-item><ion-toggle [(ngModel)]="p.active">Active (shown when adding works)</ion-toggle></ion-item>
        <ion-item><ion-textarea label="Notes" labelPlacement="stacked" [autoGrow]="true" [(ngModel)]="p.notes" /></ion-item>
      </ion-list>
    </ion-content>
    @if (!isNew) {
      <ion-footer>
        <ion-toolbar>
          <ion-button slot="start" fill="clear" color="danger" (click)="remove()"><ion-icon slot="start" name="trash-outline" />Delete</ion-button>
        </ion-toolbar>
      </ion-footer>
    }
  `,
})
export class ProjectEditModal implements OnInit {
  private readonly store = inject(StoreService);
  private readonly modalCtrl = inject(ModalController);
  private readonly toast = inject(ToastController);
  private readonly alert = inject(AlertController);

  project?: Project;
  readonly colors = PROJECT_COLORS;
  isNew = true;
  p!: Project;

  ngOnInit(): void {
    this.isNew = !this.project;
    this.p = this.project
      ? { ...this.project }
      : {
          id: '', name: '', version: '', enquiryNo: '', developedBy: this.store.settings().developerName,
          color: PROJECT_COLORS[this.store.projects().length % PROJECT_COLORS.length], active: true,
          monthlyTargetHours: 0, notes: '',
        };
  }

  async save(): Promise<void> {
    const name = this.p.name.trim();
    if (!name) return this.say('Give the project a name.');
    if (this.store.projects().some((q) => q.id !== this.p.id && q.name.toLowerCase() === name.toLowerCase())) {
      return this.say('A project with this name already exists.');
    }
    this.store.saveProject({ ...this.p, name, monthlyTargetHours: Number(this.p.monthlyTargetHours) || 0 });
    await this.modalCtrl.dismiss(null, 'saved');
  }

  async remove(): Promise<void> {
    if (!this.store.canDeleteProject(this.p.id)) {
      const a = await this.alert.create({
        header: 'This project has works or ISO docs',
        message: 'It can’t be deleted without losing them. Archive it instead: it stays in your history but is hidden when you add works.',
        buttons: [
          { text: 'Cancel', role: 'cancel' },
          { text: 'Archive', role: 'confirm', handler: () => this.store.saveProject({ ...this.p, active: false }) },
        ],
      });
      await a.present();
      if ((await a.onDidDismiss()).role === 'confirm') await this.modalCtrl.dismiss(null, 'saved');
      return;
    }
    const a = await this.alert.create({
      header: `Delete ${this.p.name}?`,
      buttons: [{ text: 'Cancel', role: 'cancel' }, { text: 'Delete', role: 'destructive', handler: () => this.store.deleteProject(this.p.id) }],
    });
    await a.present();
    if ((await a.onDidDismiss()).role === 'destructive') await this.modalCtrl.dismiss(null, 'deleted');
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  private async say(message: string): Promise<void> {
    await (await this.toast.create({ message, duration: 2500, color: 'warning', position: 'top' })).present();
  }
}
