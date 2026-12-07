import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertController, IonButton, IonButtons, IonCheckbox, IonContent, IonFooter, IonHeader, IonIcon, IonInput, IonLabel,
  IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonSpinner, IonTitle, IonToolbar, ModalController,
  ToastController,
} from '@ionic/angular';
import { dayLabel, round2 } from '../core/dates';
import { ACTIVITIES, PROJECT_COLORS } from '../core/models';
import { StoreService } from '../core/store.service';
import { AgentReply, SyncRange, SyncRow, SyncService } from '../core/sync.service';

interface DayRows { date: string; label: string; rows: SyncRow[]; picked: number; }

const STATE_TEXT: Record<SyncRow['state'], string> = {
  new: 'New',
  update: 'More work found',
  same: 'Already added',
  edited: 'You edited it',
  dismissed: 'You deleted it',
  ignored: 'Folder ignored',
};

/** Review what Sync found in Claude Code sessions and git commits, then add it to Daily works. */
@Component({
  selector: 'app-sync-modal',
  imports: [
    FormsModule, DecimalPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonFooter,
    IonSegment, IonSegmentButton, IonLabel, IonCheckbox, IonSelect, IonSelectOption, IonInput, IonSpinner,
  ],
  template: `
    <ion-header>
      <ion-toolbar color="primary">
        <ion-buttons slot="start"><ion-button (click)="close()">Close</ion-button></ion-buttons>
        <ion-title>Sync from Claude Code</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="load()" [disabled]="loading()" title="Look again" aria-label="Look again"><ion-icon slot="icon-only" name="refresh-outline" /></ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [ngModel]="range()" (ngModelChange)="setRange($event)">
          <ion-segment-button value="since"><ion-label>Since last sync</ion-label></ion-segment-button>
          <ion-segment-button value="month"><ion-label>This month</ion-label></ion-segment-button>
          <ion-segment-button value="last"><ion-label>Last month</ion-label></ion-segment-button>
        </ion-segment>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page narrow">
        @if (loading()) {
          <div class="empty"><ion-spinner name="crescent" /><p>Reading your Claude Code sessions and git commits…</p></div>
        } @else if (error()) {
          <div class="notice warn"><b>{{ error() }}</b></div>
          <div class="notice">
            <b>On this computer:</b> open a terminal in the <code>iso-tracker</code> folder and run <code>npm run tracker</code>.
            It starts the sync agent and opens the app at <code>http://localhost:4321</code>.<br />
            <b>On the phone:</b> run <code>npm run tracker:lan</code> on the computer, then put the address and token it
            prints in Settings → Sync from Claude Code.
          </div>
        } @else if (reply()) {
          <p class="summary-line">
            <strong>{{ totalFound() | number: '1.0-2' }} h</strong> of work found, {{ fromTo() }}.
            Tick what to add. The project you choose for a folder is remembered, so the next sync adds that folder's work by itself.
          </p>
          @if (hiddenCount()) {
            <ion-button fill="clear" size="small" (click)="showAll.set(!showAll())">
              {{ showAll() ? 'Hide' : 'Show' }} {{ hiddenCount() }} already in Daily works
            </ion-button>
          }
          @for (g of days(); track g.date) {
            <div class="sync-day"><span>{{ g.label }}</span><span>{{ g.picked | number: '1.0-2' }} h to add</span></div>
            @for (r of g.rows; track r.item.key) {
              <div class="sync-row" [class.off]="!r.pick">
                <ion-checkbox [checked]="r.pick" [disabled]="!canPick(r)" (ionChange)="patch(r, { pick: $event.detail.checked })" aria-label="Add this work" />
                <div class="sync-main">
                  <div class="sync-top">
                    <strong class="sync-folder" [title]="r.item.folder">{{ r.item.label }}</strong>
                    <span class="sync-state" [class]="'sync-state st-' + r.state">{{ stateText(r) }}</span>
                    @if (r.guessed && r.state === 'new') { <span class="sync-state st-guess">Project suggested</span> }
                    <span class="sync-hours">
                      <ion-input type="number" inputmode="decimal" min="0.25" max="24" step="0.25" aria-label="Hours"
                                 [ngModel]="r.hours" (ngModelChange)="patch(r, { hours: +$event })" /> h
                    </span>
                  </div>
                  <div class="sync-fields">
                    <ion-select label="Project" labelPlacement="stacked" interface="popover" placeholder="Choose a project"
                                [value]="r.projectId" (ionChange)="setProject(r, $event)">
                      @for (p of projects(); track p.id) { <ion-select-option [value]="p.id">{{ p.name }}</ion-select-option> }
                      <ion-select-option value="+">+ New project…</ion-select-option>
                      @if (r.item.folder !== '~') { <ion-select-option value="-">Ignore this folder</ion-select-option> }
                    </ion-select>
                    <ion-select label="ISO activity" labelPlacement="stacked" interface="popover"
                                [ngModel]="r.activity" (ngModelChange)="patch(r, { activity: $event })">
                      @for (a of activities; track a) { <ion-select-option [value]="a">{{ a }}</ion-select-option> }
                    </ion-select>
                  </div>
                  <ion-input class="sync-task" label="Work done" labelPlacement="stacked" [ngModel]="r.task" (ngModelChange)="patch(r, { task: $event })" />
                  <p class="sync-meta">{{ meta(r) }}</p>
                </div>
              </div>
            }
          } @empty {
            <div class="empty">
              <ion-icon name="checkmark-circle" />
              <p>Nothing new in Claude Code sessions or git commits for {{ fromTo() }}.</p>
            </div>
          }
        }
      </div>
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        <div class="sync-foot">
          <ion-button fill="clear" size="small" (click)="pickAll(true)" [disabled]="!rows().length">All</ion-button>
          <ion-button fill="clear" size="small" (click)="pickAll(false)" [disabled]="!rows().length">None</ion-button>
          <ion-button class="sync-save" (click)="save()" [disabled]="!picked().n">
            <ion-icon slot="start" name="sync-outline" />
            {{ picked().n ? 'Add ' + picked().n + (picked().n === 1 ? ' work' : ' works') + ' · ' + (picked().h | number: '1.0-2') + ' h' : 'Nothing ticked' }}
          </ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
})
export class SyncModal implements OnInit {
  private readonly sync = inject(SyncService);
  private readonly store = inject(StoreService);
  private readonly modalCtrl = inject(ModalController);
  private readonly toast = inject(ToastController);
  private readonly alert = inject(AlertController);

  readonly activities = ACTIVITIES;
  readonly range = signal<SyncRange>(this.store.settings().lastSyncTo ? 'since' : 'month');
  readonly loading = signal(false);
  readonly error = signal('');
  readonly reply = signal<AgentReply | null>(null);
  readonly rows = signal<SyncRow[]>([]);
  readonly showAll = signal(false);

  readonly projects = computed(() => this.store.projects().filter((p) => p.active));
  readonly hiddenCount = computed(() => this.rows().filter((r) => r.state === 'same').length);
  readonly totalFound = computed(() => round2(this.rows().reduce((s, r) => s + r.item.hours, 0)));
  readonly picked = computed(() => {
    const p = this.rows().filter((r) => r.pick);
    return { n: p.length, h: round2(p.reduce((s, r) => s + (Number(r.hours) || 0), 0)) };
  });
  readonly days = computed<DayRows[]>(() => {
    const m = new Map<string, SyncRow[]>();
    this.rows()
      .filter((r) => this.showAll() || r.state !== 'same')
      .forEach((r) => m.set(r.item.date, [...(m.get(r.item.date) ?? []), r]));
    return [...m.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, rows]) => ({
        date,
        label: dayLabel(date),
        rows,
        picked: round2(rows.filter((r) => r.pick).reduce((s, r) => s + (Number(r.hours) || 0), 0)),
      }));
  });

  ngOnInit(): void {
    void this.load();
  }

  fromTo(): string {
    const r = this.reply();
    return r ? (r.from === r.to ? dayLabel(r.from) : `${dayLabel(r.from)} – ${dayLabel(r.to)}`) : '';
  }

  setRange(r: SyncRange): void {
    this.range.set(r);
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const { from, to } = this.sync.rangeOf(this.range());
      const reply = await this.sync.fetch(from, to);
      this.reply.set(reply);
      this.rows.set(this.sync.plan(reply));
    } catch (e) {
      this.reply.set(null);
      this.rows.set([]);
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  stateText(r: SyncRow): string {
    return r.state === 'update' && r.existing ? `More work found (was ${r.existing.hours} h)` : STATE_TEXT[r.state];
  }

  canPick(r: SyncRow): boolean {
    return !!r.projectId && r.projectId !== '-' && r.state !== 'same';
  }

  meta(r: SyncRow): string {
    const i = r.item;
    const time = (iso: string | null) => (iso ? new Date(iso).toTimeString().slice(0, 5) : '');
    const bits = [
      i.sessions ? `${i.sessions} Claude session${i.sessions === 1 ? '' : 's'}, ${i.prompts} prompt${i.prompts === 1 ? '' : 's'}` : '',
      i.start ? `${time(i.start)}–${time(i.end)}` : '',
      i.commits.length ? `${i.commits.length} commit${i.commits.length === 1 ? '' : 's'}${i.titles.length ? ': ' + i.commits.slice(0, 2).map((c) => c.subject).join('; ') : ''}` : '',
      i.hoursFrom === 'commits' ? 'hours estimated from commits' : '',
      i.folder !== '~' ? i.folder : 'not in a project folder',
    ];
    return bits.filter(Boolean).join(' · ');
  }

  patch(r: SyncRow, change: Partial<SyncRow>): void {
    this.rows.update((list) => list.map((x) => (x === r ? { ...x, ...change } : x)));
  }

  async setProject(r: SyncRow, ev: CustomEvent<{ value: string }>): Promise<void> {
    let value = ev.detail.value;
    if (value === r.projectId) return;
    if (value === '+') {
      const id = await this.newProject(r);
      if (!id) {
        (ev.target as HTMLIonSelectElement).value = r.projectId; // cancelled: show the old choice again
        return;
      }
      value = id;
    }
    // A folder's choice goes to all its days (not to works you already changed).
    const same = (x: SyncRow) =>
      x.item.key === r.item.key || (r.item.folder !== '~' && x.item.folder === r.item.folder && !x.existing);
    this.rows.update((list) =>
      list.map((x) => {
        if (!same(x)) return x;
        if (value === '-') return { ...x, projectId: '-', pick: false, state: x.existing ? x.state : 'ignored', guessed: false };
        const state = x.state === 'ignored' ? 'new' : x.state;
        return { ...x, projectId: value, state, guessed: false, pick: state === 'new' || state === 'update' || x.pick };
      }),
    );
  }

  private async newProject(r: SyncRow): Promise<string> {
    const suggested =
      r.item.folder === '~'
        ? ''
        : r.item.label.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    const a = await this.alert.create({
      header: 'New project',
      message: r.item.folder !== '~' ? `For folder ${r.item.folder}` : undefined,
      inputs: [{ name: 'name', value: suggested, placeholder: 'Project name' }],
      buttons: [{ text: 'Cancel', role: 'cancel' }, { text: 'Add', role: 'ok' }],
    });
    await a.present();
    const res = await a.onDidDismiss<{ values: { name: string } }>();
    const name = res.data?.values?.name?.trim();
    if (res.role !== 'ok' || !name) return '';
    const p = this.store.saveProject({
      id: '',
      name,
      version: '',
      enquiryNo: '',
      developedBy: this.store.settings().developerName,
      color: PROJECT_COLORS[this.store.projects().length % PROJECT_COLORS.length],
      active: true,
      monthlyTargetHours: 0,
      notes: r.item.folder !== '~' ? `Folder: ${r.item.folder}` : '',
    });
    return p.id;
  }

  pickAll(on: boolean): void {
    this.rows.update((list) =>
      list.map((x) => ({ ...x, pick: on ? this.canPick(x) && x.state !== 'edited' : false })),
    );
  }

  async save(): Promise<void> {
    const reply = this.reply();
    if (!reply) return;
    const n = this.sync.apply(this.rows(), reply.to);
    this.sync.pending.set(0);
    const parts = [n.added ? `${n.added} added` : '', n.updated ? `${n.updated} updated` : ''].filter(Boolean);
    await (await this.toast.create({ message: `Daily works: ${parts.join(', ')} · ${n.hours} h`, duration: 2500, position: 'top', color: 'success' })).present();
    await this.modalCtrl.dismiss(n, 'saved');
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
