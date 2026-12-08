import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Capacitor } from '@capacitor/core';
import {
  AlertController, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardSubtitle, IonCardTitle, IonContent,
  IonHeader, IonIcon, IonInput, IonItem, IonList, IonSelect, IonSelectOption, IonTitle, IonToggle, IonToolbar,
  ModalController, ToastController,
} from '@ionic/angular';
import { CloudService, normalizeUrl } from '../core/cloud.service';
import { DEFAULT_CLOUD_URL } from '../core/cloud.config';
import { SyncService } from '../core/sync.service';
import { SyncModal } from './sync.modal';
import { today } from '../core/dates';
import { ExportService } from '../core/export.service';
import { FilesService } from '../core/files.service';
import { Settings } from '../core/models';
import { StoreService } from '../core/store.service';

@Component({
  selector: 'app-settings',
  imports: [
    FormsModule, IonHeader, IonToolbar, IonTitle, IonContent, IonCard, IonCardHeader, IonCardTitle, IonCardSubtitle,
    IonCardContent, IonList, IonItem, IonInput, IonToggle, IonButton, IonIcon, IonSelect, IonSelectOption,
  ],
  template: `
    <ion-header><ion-toolbar class="app-bar"><ion-title>Settings<span class="title-sub">Cloud sync, form details and backup</span></ion-title></ion-toolbar></ion-header>
    <ion-content>
      <div class="page narrow">
        <ion-card>
          <ion-card-header>
            <ion-card-title>Cloud sync</ion-card-title>
            <ion-card-subtitle>
              Keeps the same works, projects, ISO docs and settings on all your devices: the phone app, this computer
              and the public site. Sign in with the same account on each. The Sync from Claude Code address and token
              stay per device.
            </ion-card-subtitle>
          </ion-card-header>
          <ion-card-content>
            @if (cloud.signedIn()) {
              <div class="sync-status" [class.ok]="cloud.state() === 'ok'" [class.bad]="cloud.state() === 'error'">{{ cloudText() }}</div>
              <div class="button-stack">
                <ion-button expand="block" [disabled]="cloud.state() === 'syncing'" (click)="cloudSync()"><ion-icon slot="start" name="sync-outline" />Sync now</ion-button>
                <ion-button expand="block" fill="outline" (click)="cloudSignOut()"><ion-icon slot="start" name="log-out-outline" />Sign out</ion-button>
              </div>
            } @else {
              @if (cloud.error()) {
                <div class="sync-status bad">{{ cloud.error() }}</div>
              }
              <ion-list lines="full" class="form-list">
                <ion-item><ion-input label="Server address" labelPlacement="stacked" inputmode="url" placeholder="https://iso-tracker-api.onrender.com" [(ngModel)]="cloudUrl" /></ion-item>
                <ion-item><ion-input type="email" label="Email" labelPlacement="stacked" autocomplete="username" [(ngModel)]="cloudEmail" /></ion-item>
                <ion-item><ion-input type="password" label="Password" labelPlacement="stacked" autocomplete="current-password" [(ngModel)]="cloudPassword" /></ion-item>
                <ion-item><ion-input label="Sign-up code (only to create the account)" labelPlacement="stacked" [(ngModel)]="cloudCode" /></ion-item>
              </ion-list>
              <div class="button-stack">
                <ion-button expand="block" [disabled]="cloudBusy()" (click)="cloudSignIn(false)"><ion-icon slot="start" name="log-in-outline" />Sign in</ion-button>
                <ion-button expand="block" fill="outline" [disabled]="cloudBusy()" (click)="cloudSignIn(true)"><ion-icon slot="start" name="person-add-outline" />Create account</ion-button>
              </div>
            }
          </ion-card-content>
        </ion-card>

        <ion-card>
          <ion-card-header><ion-card-title>You and the form</ion-card-title></ion-card-header>
          <ion-card-content>
            <ion-list lines="full" class="form-list">
              <ion-item><ion-input label="Your name (Developed by, Prepared by)" labelPlacement="stacked" [ngModel]="s().developerName" (ngModelChange)="set({ developerName: $event })" /></ion-item>
              <ion-item><ion-input label="Company (top left of the form)" labelPlacement="stacked" [ngModel]="s().company" (ngModelChange)="set({ company: $event })" /></ion-item>
              <ion-item><ion-input label="Form number" labelPlacement="stacked" [ngModel]="s().formNo" (ngModelChange)="set({ formNo: $event })" /></ion-item>
              <ion-item><ion-input type="number" label="Hours in a full day" labelPlacement="stacked" [ngModel]="s().dailyTargetHours" (ngModelChange)="set({ dailyTargetHours: +$event || 8 })" /></ion-item>
              <ion-item><ion-toggle [ngModel]="s().highlightUpdates" (ngModelChange)="set({ highlightUpdates: $event })">Yellow highlight on filled cells in Excel</ion-toggle></ion-item>
            </ion-list>
          </ion-card-content>
        </ion-card>

        <ion-card>
          <ion-card-header>
            <ion-card-title>Sync from Claude Code</ion-card-title>
            <ion-card-subtitle>
              Sync reads your Claude Code sessions and git commits on the computer and fills Daily works: one work for
              each project folder you worked in each day, with the hours. You can still add and change works by hand;
              Sync keeps your changes.
            </ion-card-subtitle>
          </ion-card-header>
          <ion-card-content>
            <div class="sync-status" [class.ok]="status().ok" [class.bad]="status().ok === false">{{ status().text }}</div>
            <ion-list lines="full" class="form-list">
              <ion-item><ion-toggle [ngModel]="s().autoSync" (ngModelChange)="set({ autoSync: $event })">Sync by itself when the app opens (folders already linked to a project)</ion-toggle></ion-item>
              <ion-item><ion-input type="number" min="5" max="120" label="A pause up to this many minutes still counts as work" labelPlacement="stacked" [ngModel]="s().syncIdleMinutes" (ngModelChange)="set({ syncIdleMinutes: +$event || 30 })" /></ion-item>
              <ion-item><ion-input [label]="native ? 'Computer address' : 'Sync agent address (leave empty: this computer)'" labelPlacement="stacked" placeholder="e.g. 192.168.1.20:4321" [ngModel]="s().syncUrl" (ngModelChange)="set({ syncUrl: $event.trim() })" /></ion-item>
              <ion-item><ion-input label="Token (phone only: printed by npm run tracker:lan)" labelPlacement="stacked" [ngModel]="s().syncToken" (ngModelChange)="set({ syncToken: $event.trim() })" /></ion-item>
            </ion-list>
            <div class="button-stack">
              <ion-button expand="block" (click)="openSync()"><ion-icon slot="start" name="sync-outline" />Sync now</ion-button>
              <ion-button expand="block" fill="outline" (click)="check()"><ion-icon slot="start" name="pulse-outline" />Check connection</ion-button>
            </div>
            @if (folders().length) {
              <h3 class="sub-head">Folders and their projects</h3>
              <ion-list lines="full" class="form-list">
                @for (f of folders(); track f.folder) {
                  <ion-item>
                    <ion-select [label]="f.folder" labelPlacement="stacked" interface="popover" [ngModel]="f.projectId" (ngModelChange)="mapFolder(f.folder, $event)">
                      @for (p of store.projects(); track p.id) { <ion-select-option [value]="p.id">{{ p.name }}</ion-select-option> }
                      <ion-select-option value="-">Ignore this folder</ion-select-option>
                    </ion-select>
                    <ion-button slot="end" fill="clear" color="medium" (click)="forget(f.folder)" title="Forget: Sync asks again" aria-label="Forget this folder">
                      <ion-icon slot="icon-only" name="close-outline" />
                    </ion-button>
                  </ion-item>
                }
              </ion-list>
            }
          </ion-card-content>
        </ion-card>

        <ion-card>
          <ion-card-header>
            <ion-card-title>Backup</ion-card-title>
            <ion-card-subtitle>
              @if (cloud.signedIn()) {
                Your data is on this device and in the cloud ({{ counts() }}). Export a backup now and then.
              } @else {
                Your data is kept only on this device ({{ counts() }}). Export a backup often, and use it to move data
                between the phone and the web app, or use cloud sync.
              }
            </ion-card-subtitle>
          </ion-card-header>
          <ion-card-content><div class="button-stack">
            <ion-button expand="block" (click)="backup()"><ion-icon slot="start" name="cloud-download-outline" />Export backup file</ion-button>
            <ion-button expand="block" fill="outline" (click)="restore()"><ion-icon slot="start" name="cloud-upload-outline" />Import backup file</ion-button>
            <ion-button expand="block" fill="outline" (click)="csv()"><ion-icon slot="start" name="download-outline" />Export all daily works (CSV for Excel)</ion-button>
          </div></ion-card-content>
        </ion-card>

        <ion-card>
          <ion-card-header>
            <ion-card-title>Past ISO sheets</ion-card-title>
            <ion-card-subtitle>17 sheets from 2025–2026 (Projects/ISO folder) come with the app. Load them again if you deleted some.</ion-card-subtitle>
          </ion-card-header>
          <ion-card-content><div class="button-stack">
            <ion-button expand="block" fill="outline" (click)="history()"><ion-icon slot="start" name="folder-open-outline" />Load past ISO sheets</ion-button>
            <ion-button expand="block" fill="clear" color="danger" (click)="clear()"><ion-icon slot="start" name="trash-outline" />Delete all data on this device</ion-button>
          </div></ion-card-content>
        </ion-card>
      </div>
    </ion-content>
  `,
})
export class SettingsPage {
  readonly store = inject(StoreService);
  private readonly sync = inject(SyncService);
  private readonly modalCtrl = inject(ModalController);
  readonly native = Capacitor.isNativePlatform();
  readonly status = signal<{ ok?: boolean; text: string }>({ text: 'Checking the sync agent…' });
  readonly folders = computed(() =>
    Object.entries(this.s().folderMap)
      .map(([folder, projectId]) => ({ folder, projectId }))
      .sort((a, b) => a.folder.localeCompare(b.folder)),
  );
  private readonly files = inject(FilesService);
  private readonly exporter = inject(ExportService);
  private readonly alert = inject(AlertController);
  private readonly toast = inject(ToastController);
  readonly cloud = inject(CloudService);

  readonly s = this.store.settings;
  cloudUrl = this.store.cloud().url || DEFAULT_CLOUD_URL;
  cloudEmail = this.store.cloud().email;
  cloudPassword = '';
  cloudCode = '';
  readonly cloudBusy = signal(false);
  readonly cloudText = computed(() => {
    const c = this.store.cloud();
    const who = `Signed in as ${c.email} on ${c.url.replace(/^https?:\/\//, '')}.`;
    const waiting = this.cloud.pending() ? ` ${this.cloud.pending()} changes not sent yet.` : '';
    switch (this.cloud.state()) {
      case 'syncing': return `${who} Syncing…`;
      case 'error': return `${who} Not synced: ${this.cloud.error()}${waiting}`;
      default: return `${who} ${c.lastSyncAt ? `Last synced ${new Date(c.lastSyncAt).toLocaleString()}.` : 'Not synced yet.'}${waiting}`;
    }
  });
  readonly counts = computed(
    () => `${this.store.works().length} works, ${this.store.projects().length} projects, ${this.store.docs().length} ISO docs`,
  );

  constructor() {
    void this.check(true);
  }

  set(patch: Partial<Settings>): void {
    this.store.updateSettings(patch);
  }

  async check(quiet = false): Promise<void> {
    this.status.set({ text: 'Checking the sync agent…' });
    try {
      const h = await this.sync.health();
      const found = h.sources.filter((x) => x.found).length;
      const last = this.s().lastSyncTo ? ` Last sync covered up to ${this.s().lastSyncTo}.` : ' Not synced yet.';
      this.status.set({ ok: true, text: `Connected to ${this.sync.baseUrl()}: ${h.sessionFiles} Claude sessions in ${found} folder${found === 1 ? '' : 's'}.${last}` });
    } catch (e) {
      this.status.set({ ok: false, text: (e as Error).message });
      if (!quiet) await this.say((e as Error).message, 'warning');
    }
  }

  async openSync(): Promise<void> {
    const m = await this.modalCtrl.create({ component: SyncModal, cssClass: 'sync-modal' });
    await m.present();
  }

  mapFolder(folder: string, projectId: string): void {
    this.set({ folderMap: { ...this.s().folderMap, [folder]: projectId } });
  }

  forget(folder: string): void {
    const { [folder]: _, ...rest } = this.s().folderMap;
    this.set({ folderMap: rest });
  }

  async cloudSignIn(create: boolean): Promise<void> {
    const url = normalizeUrl(this.cloudUrl);
    const email = this.cloudEmail.trim();
    if (!url || !email || !this.cloudPassword) return this.say('Enter the server address, email and password.', 'warning');
    if (create && !this.cloudCode.trim()) return this.say('Enter the sign-up code to create the account.', 'warning');
    this.cloudBusy.set(true);
    try {
      const auth = create
        ? await this.cloud.signUp(url, email, this.cloudPassword, this.cloudCode.trim())
        : await this.cloud.signIn(url, email, this.cloudPassword);
      const { counts } = await this.cloud.me(url, auth.token);
      const remote = (counts.work ?? 0) + (counts.project ?? 0) + (counts.doc ?? 0);
      const local = this.store.works().length + this.store.projects().length + this.store.docs().length;
      let mode: 'merge' | 'replace' = 'merge';
      if (remote && local) {
        const a = await this.alert.create({
          header: 'Data here and in the cloud',
          message:
            `The cloud has ${counts.work ?? 0} works, ${counts.project ?? 0} projects, ${counts.doc ?? 0} ISO docs; ` +
            `this device has ${this.counts()}. Merge keeps both: where the same item was changed in both places, ` +
            `the later change wins. Use cloud data replaces the data on this device with the cloud's.`,
          buttons: [
            { text: 'Cancel', role: 'cancel' },
            { text: 'Use cloud data', role: 'replace' },
            { text: 'Merge', role: 'merge' },
          ],
        });
        await a.present();
        const role = (await a.onDidDismiss()).role;
        if (role !== 'merge' && role !== 'replace') return this.cloud.logout(url, auth.token);
        mode = role;
      }
      this.cloudPassword = '';
      this.cloudCode = '';
      const ok = await this.cloud.connect(url, auth, mode);
      await this.say(ok ? `Signed in as ${auth.email}. Synced.` : `Signed in, but the sync failed: ${this.cloud.error()}`, ok ? undefined : 'warning');
    } catch (e) {
      await this.say((e as Error).message, 'danger');
    } finally {
      this.cloudBusy.set(false);
    }
  }

  async cloudSync(): Promise<void> {
    if (!(await this.cloud.sync())) await this.say(this.cloud.error(), 'warning');
  }

  async cloudSignOut(): Promise<void> {
    const waiting = this.cloud.pending();
    const a = await this.alert.create({
      header: 'Sign out of cloud sync?',
      message:
        (waiting ? `${waiting} changes on this device are not in the cloud yet and won't be sent. ` : '') +
        'Your data stays on this device. To sync again, sign in again.',
      buttons: [{ text: 'Cancel', role: 'cancel' }, { text: 'Sign out', role: 'confirm' }],
    });
    await a.present();
    if ((await a.onDidDismiss()).role !== 'confirm') return;
    await this.cloud.signOut();
  }

  async backup(): Promise<void> {
    await this.store.flush();
    await this.files.save(`iso-tracker-backup-${today()}.json`, this.store.backupJson(), 'application/json');
  }

  async restore(): Promise<void> {
    const file = await this.files.pick('application/json,.json');
    if (!file) return;
    const text = await file.text();
    const a = await this.alert.create({
      header: 'Import backup',
      message:
        `${file.name}. Merge keeps your data and adds the file's (the file wins where both have the same item). Replace makes the file your only data.` +
        (this.cloud.signedIn() ? ' The changes go to the cloud and your other devices too.' : ''),
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Replace', role: 'replace' },
        { text: 'Merge', role: 'merge' },
      ],
    });
    await a.present();
    const role = (await a.onDidDismiss()).role;
    if (role !== 'merge' && role !== 'replace') return;
    try {
      const n = this.store.importBackup(text, role);
      await this.store.flush();
      await this.say(`Imported ${n.works} works, ${n.projects} projects, ${n.docs} ISO docs.`);
    } catch (e) {
      await this.say((e as Error).message, 'danger');
    }
  }

  async csv(): Promise<void> {
    if (!this.store.works().length) return this.say('No daily works yet.');
    await this.exporter.worksCsv(this.store.works(), `Daily works all ${today()}.csv`);
  }

  async history(): Promise<void> {
    try {
      const n = await this.store.loadHistory();
      await this.say(n.docs || n.projects ? `Added ${n.docs} ISO docs and ${n.projects} projects.` : 'All past ISO sheets are already here.');
    } catch (e) {
      await this.say((e as Error).message, 'danger');
    }
  }

  async clear(): Promise<void> {
    const synced = this.cloud.signedIn();
    const a = await this.alert.create({
      header: 'Delete all data?',
      message: synced
        ? `${this.counts()} will be deleted. You're signed in to cloud sync: Everywhere deletes them in the cloud and on ` +
          `your other devices too; This device only signs this device out first. Export a backup first if you may need them.`
        : `${this.counts()} on this device will be deleted. Export a backup first if you may need them.`,
      buttons: synced
        ? [{ text: 'Cancel', role: 'cancel' }, { text: 'This device only', role: 'device' }, { text: 'Everywhere', role: 'destructive' }]
        : [{ text: 'Cancel', role: 'cancel' }, { text: 'Delete all', role: 'destructive' }],
    });
    await a.present();
    const role = (await a.onDidDismiss()).role;
    if (role !== 'destructive' && role !== 'device') return;
    if (role === 'device') await this.cloud.signOut();
    this.store.clearAll();
    await this.store.flush();
    await this.say('All data deleted.');
  }

  private async say(message: string, color?: string): Promise<void> {
    await (await this.toast.create({ message, duration: 3000, color, position: 'top' })).present();
  }
}
