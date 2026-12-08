import { computed, Injectable, signal } from '@angular/core';
import type { Change, RecordKind, ServerChange } from '../../../shared/cloud-api';
import { kvGet, kvSet } from './kv';
import { AppState, DEFAULT_SETTINGS, emptyState, IsoDoc, Project, Settings, uid, Work } from './models';

const KEY = 'state';
const CLOUD_KEY = 'cloud';
/** The time given to records with no time of their own, so any dated change wins over them. */
const EPOCH = new Date(0).toISOString();

/** Settings that cloud sync keeps the same on all devices. The rest (sync agent address, token, auto sync) stay per device. */
const SHARED_SETTINGS = [
  'developerName', 'company', 'formNo', 'dailyTargetHours', 'highlightUpdates', 'syncIdleMinutes', 'folderMap', 'lastSyncTo',
] as const satisfies readonly (keyof Settings)[];

/** This device's cloud sync account and what it still has to send. Kept apart from the data, and never in backups. */
export interface CloudMeta {
  url: string;
  email: string;
  /** Empty when signed out. */
  token: string;
  /** The last server seq this device has. */
  cursor: number;
  /** Records changed here and not yet on the server: "kind:id" -> when. */
  dirty: Record<string, string>;
  lastSyncAt: string;
}

export function emptyCloud(): CloudMeta {
  return { url: '', email: '', token: '', cursor: 0, dirty: {}, lastSyncAt: '' };
}

const keyOf = (kind: RecordKind, id: string) => `${kind}:${id}`;

/** A time as UTC ISO, the form the server keeps and compares; EPOCH when it is not a time. Times without a zone are local. */
function isoTime(when: string | undefined): string {
  const t = when ? Date.parse(when) : NaN;
  return Number.isNaN(t) ? EPOCH : new Date(t).toISOString();
}

function sharedSettings(s: Settings): Partial<Settings> {
  return Object.fromEntries(SHARED_SETTINGS.map((k) => [k, s[k]]));
}

/** A project that was being worked on when the app was made, with no ISO sheet yet. */
const EXTRA_PROJECTS: Project[] = [
  {
    id: 'p-supra-web-reporter',
    name: 'Supra Web Reporter',
    version: '',
    enquiryNo: '',
    developedBy: 'J.Suresh',
    color: '#16a34a',
    active: true,
    monthlyTargetHours: 0,
    notes: 'SAMA C1 dashboard time bar (Superset).',
  },
];

interface History {
  kind: 'iso-tracker-history';
  projects: Project[];
  docs: IsoDoc[];
}

/** All app data, kept on this device in IndexedDB. */
@Injectable({ providedIn: 'root' })
export class StoreService {
  private readonly state = signal<AppState>(emptyState());
  readonly ready = signal(false);
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  readonly settings = computed(() => this.state().settings);
  readonly projects = computed(() => [...this.state().projects].sort((a, b) => a.name.localeCompare(b.name)));
  readonly activeProjects = computed(() => this.projects().filter((p) => p.active));
  readonly works = computed(() => this.state().works);
  readonly docs = computed(() =>
    [...this.state().docs].sort(
      (a, b) => b.periodTo.localeCompare(a.periodTo) || a.projectName.localeCompare(b.projectName),
    ),
  );
  readonly projectMap = computed(() => new Map(this.state().projects.map((p) => [p.id, p])));
  readonly syncDismissed = computed(() => new Set(this.state().syncDismissed ?? []));

  readonly cloud = signal<CloudMeta>(emptyCloud());
  private readonly localChangeListeners = new Set<() => void>();

  async init(): Promise<void> {
    try {
      const cloud = await kvGet<CloudMeta>(CLOUD_KEY);
      if (cloud) this.cloud.set({ ...emptyCloud(), ...cloud });
      const saved = await kvGet<AppState>(KEY);
      if (saved?.kind === 'iso-tracker') {
        this.state.set({ ...emptyState(), ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } });
      } else {
        await this.loadHistory();
        this.state.update((s) => ({
          ...s,
          projects: [...s.projects, ...EXTRA_PROJECTS.filter((p) => !s.projects.some((q) => q.id === p.id))],
        }));
        await this.flush();
      }
      // Ask the browser not to clear this site's data when space runs low.
      await navigator.storage?.persist?.().catch(() => false);
    } finally {
      this.ready.set(true);
    }
  }

  project(id: string): Project | undefined {
    return this.projectMap().get(id);
  }

  // ---- changes -------------------------------------------------------------

  private change(fn: (s: AppState) => AppState): void {
    const prev = this.state();
    const next = fn(prev);
    this.state.set(next);
    if (this.cloud().token) this.markChanged(prev, next);
    this.saveSoon();
  }

  private saveSoon(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 300);
  }

  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    await kvSet(KEY, this.state());
    await kvSet(CLOUD_KEY, this.cloud());
  }

  // ---- cloud sync ----------------------------------------------------------
  // Every change goes through change(), which compares the state before and after: records
  // are replaced, never changed in place, so a record that is not the same object changed.

  /** Calls fn after each change made on this device while signed in to cloud sync. */
  onLocalChange(fn: () => void): () => void {
    this.localChangeListeners.add(fn);
    return () => this.localChangeListeners.delete(fn);
  }

  private markChanged(prev: AppState, next: AppState): void {
    const keys: string[] = [];
    const diff = <T extends { id: string }>(kind: RecordKind, before: T[], after: T[]) => {
      const old = new Map(before.map((x) => [x.id, x]));
      const now = new Set<string>();
      for (const x of after) {
        now.add(x.id);
        if (old.get(x.id) !== x) keys.push(keyOf(kind, x.id));
      }
      for (const id of old.keys()) if (!now.has(id)) keys.push(keyOf(kind, id));
    };
    diff('project', prev.projects, next.projects);
    diff('work', prev.works, next.works);
    diff('doc', prev.docs, next.docs);
    if (JSON.stringify(sharedSettings(prev.settings)) !== JSON.stringify(sharedSettings(next.settings))) {
      keys.push(keyOf('settings', 'main'));
    }
    const was = new Set(prev.syncDismissed ?? []);
    const is = new Set(next.syncDismissed ?? []);
    for (const k of is) if (!was.has(k)) keys.push(keyOf('dismissed', k));
    for (const k of was) if (!is.has(k)) keys.push(keyOf('dismissed', k));
    if (!keys.length) return;

    const at = new Date().toISOString();
    this.cloud.update((c) => ({ ...c, dirty: { ...c.dirty, ...Object.fromEntries(keys.map((k) => [k, at])) } }));
    this.localChangeListeners.forEach((fn) => fn());
  }

  /** The record as it is on this device now, or undefined when it is not here (deleted). */
  private record(kind: RecordKind, id: string): unknown {
    const s = this.state();
    switch (kind) {
      case 'project': return s.projects.find((x) => x.id === id);
      case 'work': return s.works.find((x) => x.id === id);
      case 'doc': return s.docs.find((x) => x.id === id);
      case 'settings': return sharedSettings(s.settings);
      case 'dismissed': return (s.syncDismissed ?? []).includes(id) ? {} : undefined;
    }
  }

  /** Changes waiting to be sent, at most limit of them. */
  cloudOutbox(limit: number): Change[] {
    return Object.entries(this.cloud().dirty)
      .slice(0, limit)
      .map(([key, when]) => {
        const changedAt = isoTime(when);
        const at = key.indexOf(':');
        const kind = key.slice(0, at) as RecordKind;
        const id = key.slice(at + 1);
        const data = this.record(kind, id);
        return data === undefined ? { kind, id, changedAt, deleted: true } : { kind, id, changedAt, deleted: false, data };
      });
  }

  /**
   * After a sync answer: forgets the sent changes (unless changed again meanwhile), then takes the
   * server's changes, except where this device has a later change still to send.
   */
  cloudReceive(sent: Change[], changes: ServerChange[], cursor: number): void {
    const dirty = { ...this.cloud().dirty };
    for (const c of sent) if (isoTime(dirty[keyOf(c.kind, c.id)]) === c.changedAt) delete dirty[keyOf(c.kind, c.id)];

    const s = this.state();
    const projects = new Map(s.projects.map((x) => [x.id, x]));
    const works = new Map(s.works.map((x) => [x.id, x]));
    const docs = new Map(s.docs.map((x) => [x.id, x]));
    const dismissed = new Set(s.syncDismissed ?? []);
    let settings = s.settings;
    let touched = false;

    for (const c of changes) {
      const key = keyOf(c.kind, c.id);
      if (dirty[key] && isoTime(dirty[key]) > c.changedAt) continue;
      delete dirty[key];
      const data = c.data as { id?: unknown } | undefined;
      if (!c.deleted && (typeof data !== 'object' || data === null)) continue;
      touched = true;
      const put = <T>(map: Map<string, T>) => (c.deleted ? map.delete(c.id) : map.set(c.id, { ...data, id: c.id } as T));
      switch (c.kind) {
        case 'project': put(projects); break;
        case 'work': put(works); break;
        case 'doc': put(docs); break;
        case 'dismissed': c.deleted ? dismissed.delete(c.id) : dismissed.add(c.id); break;
        case 'settings': {
          if (c.deleted) break;
          const remote = data as Partial<Settings>;
          const pick = SHARED_SETTINGS.filter((k) => remote[k] !== undefined).map((k) => [k, remote[k]]);
          settings = { ...settings, ...Object.fromEntries(pick) };
          break;
        }
      }
    }

    if (touched) {
      this.state.set({
        ...s,
        settings,
        projects: [...projects.values()],
        works: [...works.values()],
        docs: [...docs.values()],
        syncDismissed: [...dismissed],
      });
    }
    this.cloud.update((c) => ({ ...c, dirty, cursor, lastSyncAt: new Date().toISOString() }));
    this.saveSoon();
  }

  /**
   * Starts cloud sync on this device after signing in. merge: every record here is sent; where
   * the server has the same record the later change wins (records with no time of their own lose).
   * replace: this device's data is dropped and the server's taken instead.
   */
  async cloudConnect(account: { url: string; email: string; token: string }, mode: 'merge' | 'replace'): Promise<void> {
    const dirty: Record<string, string> = {};
    if (mode === 'replace') {
      const keep = this.state().settings;
      this.state.set({
        ...emptyState(),
        settings: { ...DEFAULT_SETTINGS, syncUrl: keep.syncUrl, syncToken: keep.syncToken, autoSync: keep.autoSync },
        historyLoaded: true,
      });
    } else {
      const s = this.state();
      // Times in the data may lack a time zone (imported sheets): keep them as UTC, like every change.
      const when = (x: { updatedAt?: string }) => isoTime(x.updatedAt);
      s.projects.forEach((x) => (dirty[keyOf('project', x.id)] = EPOCH));
      s.works.forEach((x) => (dirty[keyOf('work', x.id)] = when(x)));
      s.docs.forEach((x) => (dirty[keyOf('doc', x.id)] = when(x)));
      (s.syncDismissed ?? []).forEach((k) => (dirty[keyOf('dismissed', k)] = EPOCH));
      dirty[keyOf('settings', 'main')] = EPOCH;
    }
    this.cloud.set({ ...emptyCloud(), ...account, dirty });
    await this.flush();
  }

  /** Stops cloud sync on this device. The data stays here; the address and email are kept to sign in again. */
  async cloudDisconnect(): Promise<void> {
    this.cloud.update((c) => ({ ...emptyCloud(), url: c.url, email: c.email }));
    await this.flush();
  }

  updateSettings(patch: Partial<Settings>): void {
    this.change((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  }

  saveWork(work: Work): void {
    const now = new Date().toISOString();
    const w = { ...work, id: work.id || uid('w-'), createdAt: work.createdAt || now, updatedAt: now };
    this.putWorks([w]);
  }

  /** Puts works back exactly as given (undo of a delete). */
  restoreWork(work: Work): void {
    this.putWorks([work]);
  }

  /** Works filled by Sync: stamped so a later edit by you can be told apart. */
  saveSyncedWorks(works: Work[]): void {
    const now = new Date().toISOString();
    this.putWorks(
      works.map((w) => ({ ...w, id: w.id || uid('w-'), createdAt: w.createdAt || now, updatedAt: now, syncedAt: now, source: 'sync' })),
    );
  }

  private putWorks(list: Work[]): void {
    const ids = new Set(list.map((w) => w.id));
    const keys = new Set(list.map((w) => w.syncKey).filter(Boolean));
    this.change((s) => ({
      ...s,
      works: [...s.works.filter((x) => !ids.has(x.id)), ...list],
      syncDismissed: (s.syncDismissed ?? []).filter((k) => !keys.has(k)),
    }));
  }

  deleteWork(id: string): void {
    this.change((s) => {
      const key = s.works.find((w) => w.id === id)?.syncKey;
      return {
        ...s,
        works: s.works.filter((w) => w.id !== id),
        syncDismissed: key ? [...new Set([...(s.syncDismissed ?? []), key])] : (s.syncDismissed ?? []),
      };
    });
  }

  /** Lets Sync offer a work you deleted again. */
  undismiss(key: string): void {
    this.change((s) => ({ ...s, syncDismissed: (s.syncDismissed ?? []).filter((k) => k !== key) }));
  }

  saveProject(p: Project): Project {
    const project = { ...p, id: p.id || uid('p-') };
    this.change((s) => ({ ...s, projects: [...s.projects.filter((x) => x.id !== project.id), project] }));
    return project;
  }

  /** Only a project with no works and no docs can be deleted; others are archived instead. */
  canDeleteProject(id: string): boolean {
    const s = this.state();
    return !s.works.some((w) => w.projectId === id) && !s.docs.some((d) => d.projectId === id);
  }

  deleteProject(id: string): void {
    if (!this.canDeleteProject(id)) return;
    this.change((s) => ({ ...s, projects: s.projects.filter((p) => p.id !== id) }));
  }

  saveDoc(doc: IsoDoc): void {
    const d = { ...doc, updatedAt: new Date().toISOString() };
    this.change((s) => ({ ...s, docs: [...s.docs.filter((x) => x.id !== d.id), d] }));
  }

  deleteDoc(id: string): void {
    this.change((s) => ({ ...s, docs: s.docs.filter((d) => d.id !== id) }));
  }

  doc(id: string): IsoDoc | undefined {
    return this.state().docs.find((d) => d.id === id);
  }

  // ---- history, backup -----------------------------------------------------

  /** Adds the past ISO sheets (public/seed/history.json). Items already here are kept. */
  async loadHistory(): Promise<{ projects: number; docs: number }> {
    const res = await fetch('seed/history.json');
    if (!res.ok) throw new Error(`history file: HTTP ${res.status}`);
    const h = (await res.json()) as History;
    let added = { projects: 0, docs: 0 };
    this.change((s) => {
      const projects = h.projects.filter((p) => !s.projects.some((q) => q.id === p.id));
      const docs = h.docs.filter((d) => !s.docs.some((q) => q.id === d.id));
      added = { projects: projects.length, docs: docs.length };
      return { ...s, projects: [...s.projects, ...projects], docs: [...s.docs, ...docs], historyLoaded: true };
    });
    return added;
  }

  backupJson(): string {
    return JSON.stringify({ ...this.state(), exportedAt: new Date().toISOString() }, null, 1);
  }

  /** replace: the file becomes all data. merge: items from the file win where ids match. */
  importBackup(json: string, mode: 'replace' | 'merge'): { works: number; projects: number; docs: number } {
    const data = JSON.parse(json) as Partial<AppState>;
    if (data.kind !== 'iso-tracker' || !Array.isArray(data.works)) {
      throw new Error('This file is not an ISO Tracker backup.');
    }
    const byId = <T extends { id: string }>(mine: T[], theirs: T[] = []) => {
      const m = new Map(mine.map((x) => [x.id, x]));
      theirs.forEach((x) => m.set(x.id, x));
      return [...m.values()];
    };
    this.change((s) =>
      mode === 'replace'
        ? ({ ...emptyState(), ...data, settings: { ...DEFAULT_SETTINGS, ...data.settings } } as AppState)
        : {
            ...s,
            projects: byId(s.projects, data.projects),
            works: byId(s.works, data.works),
            docs: byId(s.docs, data.docs),
            settings: {
              ...s.settings,
              folderMap: { ...(data.settings?.folderMap ?? {}), ...s.settings.folderMap },
            },
            syncDismissed: [...new Set([...(s.syncDismissed ?? []), ...(data.syncDismissed ?? [])])],
          },
    );
    return { works: data.works.length, projects: data.projects?.length ?? 0, docs: data.docs?.length ?? 0 };
  }

  clearAll(): void {
    this.change(() => ({ ...emptyState(), historyLoaded: true }));
  }
}
