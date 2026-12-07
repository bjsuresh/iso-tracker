import { computed, Injectable, signal } from '@angular/core';
import { kvGet, kvSet } from './kv';
import { AppState, DEFAULT_SETTINGS, emptyState, IsoDoc, Project, Settings, uid, Work } from './models';

const KEY = 'state';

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

  async init(): Promise<void> {
    try {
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
    this.state.update(fn);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 300);
  }

  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    await kvSet(KEY, this.state());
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
