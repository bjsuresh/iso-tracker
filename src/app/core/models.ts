/** Activities of the D&D/D/01 Design & Development Timing Plan, in form order. */
export const ACTIVITIES = [
  'Strawman paper (Design input review)',
  'Flow chart preparation',
  'Program development',
  'Design changes',
  'Design validation including testing',
] as const;

export const WORK_STATUSES = ['InProgress', 'Completed'] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];
export type WorkKind = 'development' | 'testing';
export const DOC_STATUSES = ['Draft', 'Submitted', 'Approved'] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

export const PROJECT_COLORS = [
  '#2563eb', '#7c3aed', '#0891b2', '#ea580c', '#16a34a', '#db2777', '#ca8a04', '#64748b',
];

export interface Project {
  id: string;
  name: string;
  version: string;
  enquiryNo: string;
  developedBy: string;
  color: string;
  active: boolean;
  /** Default target hours for one month, used when a new ISO doc is made. */
  monthlyTargetHours: number;
  notes: string;
}

/** One piece of work on one day. */
export interface Work {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  projectId: string;
  activity: string;
  task: string;
  hours: number;
  kind: WorkKind;
  status: WorkStatus;
  responsibility: string;
  comment: string;
  createdAt: string;
  updatedAt: string;
  /** Set when Sync filled this work from Claude Code sessions and git commits. */
  source?: 'sync';
  /** "YYYY-MM-DD|folder": the day and project folder Sync made this work from. */
  syncKey?: string;
  /** updatedAt as Sync last wrote it; a different updatedAt means you edited the work. */
  syncedAt?: string;
}

/** One activity row of the timing plan. */
export interface DocRow {
  activity: string;
  detail: string;
  responsibility: string;
  start: string | null;
  end: string | null;
  /** Key "YYYY-MM#w" (w = 0..3 for 1-7, 8-14, 15-21, 22-end) -> "InProgress", "Completed" or text. */
  weeks: Record<string, string>;
  comment: string;
}

/** An ISO audit document: one D&D/D/01 timing plan for one project and period. */
export interface IsoDoc {
  id: string;
  projectId: string;
  projectName: string;
  /** Text of the "Project No, Name & Version" cell. */
  projectLabel: string;
  version: string;
  enquiryNo: string;
  receiptDate: string;
  developedBy: string;
  /** YYYY-MM */
  periodFrom: string;
  periodTo: string;
  /** First of the three month columns on the sheet, YYYY-MM. */
  sheetStart: string;
  targetDevHours: number;
  actualDevHours: number;
  targetTestHours: number;
  actualTestHours: number;
  rows: DocRow[];
  preparedBy: string;
  approvedBy: string;
  status: DocStatus;
  source: 'generated' | 'imported';
  fileName?: string;
  notes: string;
  updatedAt: string;
}

export interface Settings {
  developerName: string;
  company: string;
  formNo: string;
  dailyTargetHours: number;
  /** Yellow fill on the cells filled for the month, as on the paper forms. */
  highlightUpdates: boolean;
  /** Sync agent address. Empty: the computer that serves this page (web app). */
  syncUrl: string;
  /** Token the agent prints when started with --lan (phone app). */
  syncToken: string;
  /** Sync when the app opens, for folders already linked to a project. */
  autoSync: boolean;
  /** A pause up to this long between Claude messages still counts as work. */
  syncIdleMinutes: number;
  /** Project folder (as the agent names it) -> project id, or "-" to ignore the folder. */
  folderMap: Record<string, string>;
  /** Last day a sync covered, YYYY-MM-DD. */
  lastSyncTo: string;
}

export interface AppState {
  kind: 'iso-tracker';
  version: 1;
  settings: Settings;
  projects: Project[];
  works: Work[];
  docs: IsoDoc[];
  historyLoaded: boolean;
  /** Sync keys of synced works you deleted: Sync does not add them again. */
  syncDismissed: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  developerName: 'J.Suresh',
  company: 'SUPRA CONTROLS',
  formNo: 'D&D/D/01',
  dailyTargetHours: 8,
  highlightUpdates: true,
  syncUrl: '',
  syncToken: '',
  autoSync: true,
  syncIdleMinutes: 30,
  folderMap: {},
  lastSyncTo: '',
};

export function emptyState(): AppState {
  return {
    kind: 'iso-tracker',
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    projects: [],
    works: [],
    docs: [],
    historyLoaded: false,
    syncDismissed: [],
  };
}

export function uid(prefix = ''): string {
  const c = globalThis.crypto;
  const id = c?.randomUUID ? c.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
  return prefix + id;
}

/**
 * The id of the work Sync makes from one day and project folder ("YYYY-MM-DD|folder"). The same on
 * every device, so two devices that sync the same day make one work, not two, once cloud sync merges them.
 */
export function syncWorkId(key: string): string {
  return `w-s-${hash53(key, 1)}${hash53(key, 2)}`;
}

/** cyrb53: a fast 53-bit string hash (not for secrets). */
function hash53(s: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
