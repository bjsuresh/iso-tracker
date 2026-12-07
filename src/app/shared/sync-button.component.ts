import { Component, inject } from '@angular/core';
import { IonButton, IonIcon, IonSpinner, ModalController } from '@ionic/angular';
import { SyncService } from '../core/sync.service';
import { SyncModal } from '../pages/sync.modal';

/** Toolbar button: opens the Sync review. Shows how many found items wait for you. */
@Component({
  selector: 'app-sync-button',
  imports: [IonButton, IonIcon, IonSpinner],
  template: `
    <ion-button class="sync-btn" (click)="open()" title="Sync daily works from Claude Code sessions and git commits">
      @if (sync.busy()) { <ion-spinner slot="start" name="crescent" /> } @else { <ion-icon slot="start" name="sync-outline" /> }
      <span class="hide-sm">Sync</span>
      @if (sync.pending()) { <span class="sync-count" [attr.aria-label]="sync.pending() + ' to review'">{{ sync.pending() }}</span> }
    </ion-button>
  `,
})
export class SyncButtonComponent {
  readonly sync = inject(SyncService);
  private readonly modalCtrl = inject(ModalController);

  async open(): Promise<void> {
    const m = await this.modalCtrl.create({ component: SyncModal, cssClass: 'sync-modal' });
    await m.present();
  }
}
