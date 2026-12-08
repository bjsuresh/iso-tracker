import { Component, computed, inject, signal } from '@angular/core';
import { IonIcon, IonLabel, IonTabBar, IonTabButton, IonTabs, ModalController, ToastController } from '@ionic/angular';
import { SyncService } from '../core/sync.service';
import { SyncModal } from './sync.modal';

/** Tab bar at the bottom on phones, at the top on wide screens. */
@Component({
  selector: 'app-tabs',
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel],
  template: `
    <ion-tabs>
      <ion-tab-bar [slot]="wide() ? 'top' : 'bottom'" [class.wide]="wide()">
        @if (wide()) {
          <div class="brand"><img src="icon.svg" alt="" width="26" height="26" /> ISO Tracker</div>
        }
        <ion-tab-button tab="dashboard" [layout]="layout()"><ion-icon name="speedometer-outline" /><ion-label>Dashboard</ion-label></ion-tab-button>
        <ion-tab-button tab="works" [layout]="layout()"><ion-icon name="list-outline" /><ion-label>Daily works</ion-label></ion-tab-button>
        <ion-tab-button tab="docs" [layout]="layout()"><ion-icon name="document-text-outline" /><ion-label>ISO docs</ion-label></ion-tab-button>
        <ion-tab-button tab="projects" [layout]="layout()"><ion-icon name="briefcase-outline" /><ion-label>Projects</ion-label></ion-tab-button>
        <ion-tab-button tab="settings" [layout]="layout()"><ion-icon name="settings-outline" /><ion-label>Settings</ion-label></ion-tab-button>
      </ion-tab-bar>
    </ion-tabs>
  `,
})
export class TabsPage {
  private readonly mq = window.matchMedia('(min-width: 992px)');
  readonly wide = signal(this.mq.matches);
  readonly layout = computed(() => (this.wide() ? 'icon-start' : 'icon-top'));

  private readonly sync = inject(SyncService);
  private readonly toast = inject(ToastController);
  private readonly modalCtrl = inject(ModalController);

  constructor() {
    this.mq.addEventListener('change', (e) => this.wide.set(e.matches));
    void this.autoSync(true);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.autoSync(false);
    });
  }

  /** Adds work from folders already linked to a project; tells you when there is more to review. */
  private async autoSync(force: boolean): Promise<void> {
    const r = await this.sync.auto(force);
    if (!r) return;
    const seen = `${r.review}`;
    const newReview = r.review > 0 && sessionStorage.getItem('iso-sync-review') !== seen;
    if (!r.added && !r.updated && !newReview) return;
    sessionStorage.setItem('iso-sync-review', seen);
    const done = [r.added ? `${r.added} works added` : '', r.updated ? `${r.updated} updated` : ''].filter(Boolean).join(', ');
    const message = `Sync from Claude Code: ${done || 'nothing added'}${r.review ? ` · ${r.review} to review` : ''}`;
    const t = await this.toast.create({
      message,
      duration: 6000,
      position: 'top',
      buttons: r.review ? [{ text: 'Review', handler: () => void this.openReview() }] : [{ text: 'OK', role: 'cancel' }],
    });
    await t.present();
  }

  private async openReview(): Promise<void> {
    const m = await this.modalCtrl.create({ component: SyncModal, cssClass: 'sync-modal' });
    await m.present();
  }
}
