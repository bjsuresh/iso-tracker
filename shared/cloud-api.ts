/**
 * The cloud sync API between the ISO Tracker app (src/) and its server (server/).
 * Types only: both sides import it with `import type`.
 *
 * Every project, work, ISO doc and the shared settings is one record. A device sends the records
 * it changed since its last sync and gets back the records other devices changed. Where two
 * devices changed the same record, the later change wins.
 */

/** settings has one record (id "main"). dismissed has one record per sync key, with data {}. */
export type RecordKind = 'project' | 'work' | 'doc' | 'settings' | 'dismissed';

export interface Change {
  kind: RecordKind;
  id: string;
  /** When the device made the change (ISO time). */
  changedAt: string;
  deleted: boolean;
  /** The whole record; left out when deleted. */
  data?: unknown;
}

/** A change as the server keeps it: seq orders all changes of one account. */
export interface ServerChange extends Change {
  seq: number;
}

/** POST /api/sync */
export interface SyncRequest {
  /** The last seq this device has; 0 the first time. */
  cursor: number;
  /** Changes made on this device since its last sync, at most MAX_PUSH. */
  changes: Change[];
}

export interface SyncResponse {
  /**
   * Changes after the cursor from other devices, and the server's record for each change it
   * refused because it holds a later one. The device's own accepted changes are left out.
   */
  changes: ServerChange[];
  cursor: number;
  /** More changes are waiting: call again with the new cursor. */
  more: boolean;
}

/** POST /api/auth/login and /api/auth/signup */
export interface AuthRequest {
  email: string;
  password: string;
  /** Sign-up only: the server's SIGNUP_CODE. */
  code?: string;
  /** Shown in logs, e.g. "web" or "android". */
  device?: string;
}

export interface AuthResponse {
  token: string;
  email: string;
}

/** GET /api/me: how many records the account holds, not counting deleted ones. */
export interface MeResponse {
  email: string;
  counts: Partial<Record<RecordKind, number>>;
}

/** Every error answer. */
export interface ErrorResponse {
  error: string;
}
