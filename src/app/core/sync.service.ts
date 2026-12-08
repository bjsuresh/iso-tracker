import { inject, Injectable, signal } from '@angular/core';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { addDays, addMonths, round2, thisMonth, today } from './dates';
import { Project, syncWorkId, Work, WorkKind } from './models';
import { StoreService } from './store.service';

/** Work the agent found for one project folder on one day. */
export interface AgentItem {
  key: string;
  date: string;
  /** Folder name the agent gives, e.g. "D:/Projects/samaweb"; "~" when the work was in no project folder. */
  folder: string;
  label: string;
  isGit: boolean;
  minutes: number;
  hours: number;
  hoursFrom: 'claude' | 'commits';
  start: string | null;
  end: string | null;
  sessions: number;
  prompts: number;
  titles: string[];
  commits: { hash: string; subject: string }[];
  activity: string;
}

export interface AgentReply {
  from: string;
  to: string;
  generatedAt: string;
  idleMinutes: number;
  items: AgentItem[];
}

export interface AgentHealth {
  ok: boolean;
  agent: string;
  today: string;
  sessionFiles: number;
  sources: { dir: string; found: boolean }[];
}

/**
 * new: not in Daily works yet. update: Sync made it before and found more since.
 * same: already in Daily works as found. edited: you changed it, so Sync leaves it.
 * dismissed: you deleted it. ignored: its folder is set to be ignored.
 */
export type SyncState = 'new' | 'update' | 'same' | 'edited' | 'dismissed' | 'ignored';

/** One line of the Sync review: an agent item and the work it becomes. */
export interface SyncRow {
  item: AgentItem;
  state: SyncState;
  existing?: Work;
  pick: boolean;
  projectId: string;
  activity: string;
  task: string;
  hours: number;
  /** The project was suggested from the folder name, not chosen by you before. */
  guessed: boolean;
}

export type SyncRange = 'since' | 'month' | 'last';

/** Hours found in Claude Code sessions and git commits, by the sync agent on the computer. */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly store = inject(StoreService);

  readonly busy = signal(false);
  /** Items the last sync found that still need you to choose (no project yet, or new folders). */
  readonly pending = signal(0);
  private lastAuto = 0;

  /** Agent address: the setting, or the computer that serves this page. */
  baseUrl(): string {
    const set = this.store.settings().syncUrl.trim().replace(/\/+$/, '');
    if (set) return /^https?:\/\//.test(set) ? set : `http://${set}`;
    return Capacitor.isNativePlatform() ? '' : location.origin;
  }

  private async get<T>(path: string, timeoutMs = 90000): Promise<T> {
    const base = this.baseUrl();
    if (!base) throw new Error('Set the computer address for Sync in Settings.');
    const url = base + path;
    const token = this.store.settings().syncToken.trim();
    const headers: Record<string, string> = token ? { 'X-Sync-Token': token } : {};
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.get({ url, headers, connectTimeout: 6000, readTimeout: timeoutMs });
      const data = typeof r.data === 'string' ? safeJson(r.data) : r.data;
      if (r.status !== 200) throw new Error(data?.error ?? `The sync agent answered HTTP ${r.status}.`);
      return data as T;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal, cache: 'no-store' });
      const type = res.headers.get('content-type') ?? '';
      if (!type.includes('json')) {
        throw new Error(`No sync agent at ${base}. Start it on the computer: npm run tracker`);
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `The sync agent answered HTTP ${res.status}.`);
      return data as T;
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new Error('The sync agent took too long to answer.');
      if (e instanceof TypeError) throw new Error(`Can't reach the sync agent at ${base}. Start it on the computer: npm run tracker`);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  health(): Promise<AgentHealth> {
    return this.get<AgentHealth>('/api/health', 8000);
  }

  rangeOf(range: SyncRange): { from: string; to: string } {
    const t = today();
    if (range === 'month') return { from: `${thisMonth()}-01`, to: t };
    if (range === 'last') return { from: `${addMonths(thisMonth(), -1)}-01`, to: addDays(`${thisMonth()}-01`, -1) };
    // Since the last sync: the last synced day again (it may have grown), at most 62 days back.
    const last = this.store.settings().lastSyncTo;
    const floor = addDays(t, -62);
    const from = last ? (last < floor ? floor : last) : `${thisMonth()}-01`;
    return { from: from > t ? t : from, to: t };
  }

  async fetch(from: string, to: string): Promise<AgentReply> {
    const idle = this.store.settings().syncIdleMinutes || 30;
    return this.get<AgentReply>(`/api/activity?from=${from}&to=${to}&idle=${idle}`);
  }

  /** What each found item would become, next to what is in Daily works already. */
  plan(reply: AgentReply): SyncRow[] {
    const works = this.store.works();
    const byKey = new Map(works.filter((w) => w.syncKey).map((w) => [w.syncKey!, w]));
    const dismissed = this.store.syncDismissed();
    const map = this.store.settings().folderMap;
    const projects = this.store.projects();
    return reply.items.map((item) => {
      const existing = byKey.get(item.key);
      const mapped = item.folder !== '~' ? map[item.folder] : undefined;
      const mappedOk = mapped && mapped !== '-' && this.store.project(mapped) ? mapped : '';
      const guess = mappedOk || existing || mapped === '-' ? '' : guessProject(item, projects, this.store.docs());
      const projectId = existing?.projectId ?? (mapped === '-' ? '-' : mappedOk || guess);
      const row: SyncRow = {
        item,
        state: 'new',
        existing,
        pick: false,
        projectId,
        activity: existing?.activity ?? item.activity,
        task: taskText(item),
        hours: item.hours,
        guessed: !existing && !mappedOk && !!guess,
      };
      if (existing) {
        if (existing.updatedAt !== existing.syncedAt) row.state = 'edited';
        else if (existing.hours === row.hours && existing.task === row.task) row.state = 'same';
        else row.state = 'update';
      } else if (mapped === '-') row.state = 'ignored';
      else if (dismissed.has(item.key)) row.state = 'dismissed';
      row.pick = (row.state === 'new' || row.state === 'update') && !!row.projectId;
      return row;
    });
  }

  /** Writes the picked rows to Daily works and remembers the folders' projects. */
  apply(rows: SyncRow[], to?: string): { added: number; updated: number; hours: number } {
    const s = this.store.settings();
    const out: Work[] = [];
    let added = 0;
    let updated = 0;
    let hours = 0;
    const folderMap = { ...s.folderMap };
    for (const r of rows) {
      if (r.item.folder !== '~' && r.projectId === '-') folderMap[r.item.folder] = '-';
      if (!r.pick || !r.projectId || r.projectId === '-') continue;
      if (r.item.folder !== '~') folderMap[r.item.folder] = r.projectId;
      const kind: WorkKind = r.activity === 'Design validation including testing' ? 'testing' : 'development';
      const base = r.existing ?? {
        id: syncWorkId(r.item.key),
        date: r.item.date,
        status: 'InProgress' as const,
        responsibility: s.developerName,
        createdAt: '',
        updatedAt: '',
        syncKey: r.item.key,
      };
      out.push({
        ...base,
        projectId: r.projectId,
        activity: r.activity,
        task: r.task.trim() || taskText(r.item),
        hours: round2(Math.min(24, Math.max(0.25, Number(r.hours) || r.item.hours))),
        kind,
        comment: commentText(r.item),
      } as Work);
      if (r.existing) updated++;
      else added++;
      hours += Number(r.hours) || 0;
    }
    if (out.length) this.store.saveSyncedWorks(out);
    const lastSyncTo = to && to > s.lastSyncTo ? to : s.lastSyncTo;
    this.store.updateSettings({ folderMap, lastSyncTo });
    return { added, updated, hours: round2(hours) };
  }

  /**
   * Sync without asking, for folders already linked to a project. Runs when the app opens and when
   * it comes back to the screen (at most every 10 minutes). Returns null when it did not run.
   */
  async auto(force = false): Promise<{ added: number; updated: number; review: number } | null> {
    const s = this.store.settings();
    if (!s.autoSync || this.busy()) return null;
    if (!force && Date.now() - this.lastAuto < 10 * 60 * 1000) return null;
    if (Capacitor.isNativePlatform() && !s.syncUrl.trim()) return null;
    this.lastAuto = Date.now();
    this.busy.set(true);
    try {
      const { from, to } = this.rangeOf('since');
      const reply = await this.fetch(from, to);
      const rows = this.plan(reply);
      const map = this.store.settings().folderMap;
      const auto = rows.filter((r) => r.pick && r.item.folder !== '~' && map[r.item.folder] === r.projectId);
      const review = rows.filter((r) => !auto.includes(r) && r.state === 'new' && r.item.hours >= 0.25).length;
      // The last synced day moves on only when nothing is left to review.
      const n = this.apply(auto, review ? undefined : reply.to);
      this.pending.set(review);
      return { added: n.added, updated: n.updated, review };
    } catch {
      return null; // agent not running: no message, the Sync button tells why
    } finally {
      this.busy.set(false);
    }
  }
}

function safeJson(s: string): { error?: string } | null {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** Work text for the Daily works list: session titles, else commit subjects. */
export function taskText(i: AgentItem): string {
  const parts = i.titles.length ? i.titles.slice(0, 3) : i.commits.slice(0, 3).map((c) => c.subject);
  return parts.join('; ') || `Work in ${i.label}`;
}

export function commentText(i: AgentItem): string {
  const bits = [
    i.sessions ? `${i.sessions} Claude session${i.sessions === 1 ? '' : 's'}` : '',
    i.commits.length ? `${i.commits.length} commit${i.commits.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  const commits = i.titles.length && i.commits.length ? `: ${i.commits.slice(0, 3).map((c) => c.subject).join('; ')}` : '';
  return `Synced · ${bits.join(', ')}${commits}`.slice(0, 240);
}

const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const STOP = new Set(['new', 'the', 'and', 'for', 'app', 'apps', 'web', 'code', 'project', 'latest', 'version']);
const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));

/**
 * A project for a folder nobody linked yet: the folder name inside a project's name or a name it
 * had on an ISO sheet ("samaweb" -> "SAMA Website"), else the project sharing the most words.
 * Ties give no guess.
 */
export function guessProject(item: AgentItem, projects: Project[], docs: { projectId: string; projectLabel: string }[]): string {
  const active = projects.filter((p) => p.active);
  const names = new Map(active.map((p) => [p.id, [p.name, ...docs.filter((d) => d.projectId === p.id).map((d) => d.projectLabel.split(',')[0])]]));
  if (item.folder !== '~') {
    const label = compact(item.label);
    const hit = active.filter((p) =>
      names.get(p.id)!.some((n) => {
        const c = compact(n);
        return c.length >= 4 && label.length >= 4 && (label.includes(c) || c.includes(label));
      }),
    );
    if (hit.length === 1) return hit[0].id;
  }
  const text = words(`${item.folder === '~' ? '' : item.label} ${item.titles.join(' ')}`);
  if (!text.length) return '';
  const scores = active.map((p) => {
    const own = new Set(words(names.get(p.id)!.join(' ')));
    let n = 0;
    own.forEach((w) => {
      if (text.some((t) => t.includes(w))) n++;
    });
    return { id: p.id, n };
  });
  scores.sort((a, b) => b.n - a.n);
  if (!scores.length || scores[0].n < 2 || scores[0].n === scores[1]?.n) return '';
  return scores[0].id;
}
