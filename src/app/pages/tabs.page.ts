import { Component, computed, inject, signal } from '@angular/core';
import { IonIcon, IonLabel, IonTabBar, IonTabButton, IonTabs, ModalController, ToastController } from '@ionic/angular';
import { CloudService } from '../core/cloud.service';
import { StoreService } from '../core/store.service';
import { SyncService } from '../core/sync.service';
import { SyncModal } from './sync.modal';

/** Tab bar at the bottom on phones; a sidebar with the same tabs on wide screens. */
@Component({
  selector: 'app-tabs',
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel],
  template: `
    <ion-tabs [class.shell-wide]="wide()">
      <ion-tab-bar [slot]="wide() ? 'top' : 'bottom'" [class.side]="wide()">
        @if (wide()) {
          <div class="side-brand">
            <img src="icon.svg" alt="" width="34" height="34" />
            <div><b>ISO Tracker</b><small>D&amp;D timing plans</small></div>
          </div>
          <div class="side-caption">Records</div>
        }
        <ion-tab-button tab="dashboard" [layout]="layout()"><ion-icon name="speedometer-outline" /><ion-label>Dashboard</ion-label></ion-tab-button>
        <ion-tab-button tab="works" [layout]="layout()"><ion-icon name="list-outline" /><ion-label>Daily works</ion-label></ion-tab-button>
        <ion-tab-button tab="docs" [layout]="layout()"><ion-icon name="document-text-outline" /><ion-label>ISO docs</ion-label></ion-tab-button>
        <ion-tab-button tab="projects" [layout]="layout()"><ion-icon name="briefcase-outline" /><ion-label>Projects</ion-label></ion-tab-button>
        @if (wide()) { <div class="side-caption">System</div> }
        <ion-tab-button tab="settings" [layout]="layout()"><ion-icon name="settings-outline" /><ion-label>Settings</ion-label></ion-tab-button>
        @if (wide()) {
          <div class="side-foot">
            <div class="side-user">
              <span class="side-avatar" aria-hidden="true">{{ initials() }}</span>
              <div class="grow"><b>{{ userName() }}</b><small>{{ store.settings().company }}</small></div>
            </div>
            <div class="side-sync" [attr.data-s]="cloudState().key"><i></i>{{ cloudState().text }}</div>
          </div>
        }
      </ion-tab-bar>
    </ion-tabs>
  `,
})
export class TabsPage {
  private readonly mq = window.matchMedia('(min-width: 992px)');
  readonly wide = signal(this.mq.matches);
  readonly layout = computed(() => (this.wide() ? 'icon-start' : 'icon-top'));

  readonly store = inject(StoreService);
  private readonly cloud = inject(CloudService);
  private readonly sync = inject(SyncService);

  readonly userName = computed(() => this.store.settings().developerName.trim() || 'Your name not set');
  readonly initials = computed(() => {
    const parts = this.store.settings().developerName.trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '–';
  });
  /** One line on where the data lives, for the foot of the sidebar. */
  readonly cloudState = computed(() => {
    if (!this.cloud.signedIn()) return { key: 'off', text: 'Data on this device only' };
    switch (this.cloud.state()) {
      case 'syncing': return { key: 'syncing', text: 'Syncing with the cloud…' };
      case 'error': return { key: 'error', text: 'Cloud sync failed' };
      default: return { key: 'ok', text: this.cloud.pending() ? `${this.cloud.pending()} changes to sync` : 'Synced with the cloud' };
    }
  });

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
