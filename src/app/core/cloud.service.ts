import { computed, inject, Injectable, signal } from '@angular/core';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { AuthRequest, AuthResponse, MeResponse, SyncRequest, SyncResponse } from '../../../shared/cloud-api';
import { StoreService } from './store.service';

/** Most changes sent in one request (the server takes up to 500). */
const BATCH = 300;
/** A free server that was asleep can take most of a minute to answer the first request. */
const TIMEOUT_MS = 75_000;

export type CloudState = 'off' | 'syncing' | 'ok' | 'error';

class CloudError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export function normalizeUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  if (!u) return '';
  return /^https?:\/\//.test(u) ? u : `https://${u}`;
}

/** Cloud sync: keeps this device's works, projects, ISO docs and settings the same as on the server. */
@Injectable({ providedIn: 'root' })
export class CloudService {
  private readonly store = inject(StoreService);

  readonly signedIn = computed(() => !!this.store.cloud().token);
  /** Changes made here that are not on the server yet. */
  readonly pending = computed(() => Object.keys(this.store.cloud().dirty).length);
  readonly state = signal<CloudState>('off');
  readonly error = signal('');

  private running = false;
  private again = false;
  private soonTimer: ReturnType<typeof setTimeout> | undefined;
  private started = false;

  /** Syncs now, a moment after each change, when the app comes back to the screen, and every few minutes. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.store.onLocalChange(() => {
      clearTimeout(this.soonTimer);
      this.soonTimer = setTimeout(() => void this.sync(), 2000);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.sync();
    });
    window.addEventListener('online', () => void this.sync());
    setInterval(() => {
      if (document.visibilityState === 'visible') void this.sync();
    }, 3 * 60_000);
    void this.sync();
  }

  signIn(url: string, email: string, password: string): Promise<AuthResponse> {
    return this.auth(url, 'login', { email, password, device: this.device() });
  }

  signUp(url: string, email: string, password: string, code: string): Promise<AuthResponse> {
    return this.auth(url, 'signup', { email, password, code, device: this.device() });
  }

  /** What the account holds, to decide how to start syncing on this device. */
  me(url: string, token: string): Promise<MeResponse> {
    return this.request<MeResponse>(url, 'GET', '/api/me', token);
  }

  /** Starts syncing on this device with a signed-in account; see StoreService.cloudConnect. */
  async connect(url: string, auth: AuthResponse, mode: 'merge' | 'replace'): Promise<boolean> {
    await this.store.cloudConnect({ url: normalizeUrl(url), email: auth.email, token: auth.token }, mode);
    this.start();
    return this.sync();
  }

  /** Ends the session on the server too. Changes not sent yet stay only on this device. */
  async signOut(): Promise<void> {
    const { url, token } = this.store.cloud();
    await this.store.cloudDisconnect();
    this.state.set('off');
    this.error.set('');
    await this.logout(url, token);
  }

  /** Ends a session on the server; for a sign-in that was not used after all. */
  async logout(url: string, token: string): Promise<void> {
    if (token) await this.request(url, 'POST', '/api/auth/logout', token).catch(() => undefined);
  }

  /** Sends this device's changes and takes the other devices'. Returns false when it failed. */
  async sync(): Promise<boolean> {
    if (!this.signedIn()) {
      this.state.set('off');
      return false;
    }
    if (this.running) {
      this.again = true;
      return true;
    }
    this.running = true;
    this.state.set('syncing');
    try {
      do {
        this.again = false;
        for (let round = 0; round < 1000; round++) {
          const { url, token, cursor } = this.store.cloud();
          const changes = this.store.cloudOutbox(BATCH);
          const waiting = this.pending();
          const body: SyncRequest = { cursor, changes };
          const res = await this.request<SyncResponse>(url, 'POST', '/api/sync', token, body);
          if (this.store.cloud().token !== token) return false; // signed out meanwhile
          this.store.cloudReceive(changes, res.changes, res.cursor);
          if (!res.more && !this.pending()) break;
          // Nothing sent was taken off the list (e.g. changed again meanwhile): stop here; the next
          // sync sends the rest, rather than asking the server again and again.
          if (!res.more && this.pending() >= waiting) break;
        }
      } while (this.again);
      await this.store.flush();
      this.error.set('');
      this.state.set('ok');
      return true;
    } catch (e) {
      const err = e as CloudError;
      if (err.status === 401) {
        await this.store.cloudDisconnect();
        this.error.set('Signed out: your sign-in ended. Sign in again to keep syncing.');
      } else {
        this.error.set(err.message);
      }
      this.state.set('error');
      return false;
    } finally {
      this.running = false;
    }
  }

  private auth(url: string, path: 'login' | 'signup', body: AuthRequest): Promise<AuthResponse> {
    return this.request<AuthResponse>(url, 'POST', `/api/auth/${path}`, '', body);
  }

  private device(): string {
    return Capacitor.isNativePlatform() ? Capacitor.getPlatform() : `web ${location.host}`;
  }

  private async request<T>(url: string, method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<T> {
    const base = normalizeUrl(url);
    if (!base) throw new CloudError('Enter the cloud server address.');
    // A JSON content type without a body is refused, so it is sent only with one (not for logout).
    const headers: Record<string, string> = body === undefined ? {} : { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const unreachable = `Can't reach the cloud server at ${base}. Check the address and the internet connection.`;

    if (Capacitor.isNativePlatform()) {
      let r;
      try {
        r = await CapacitorHttp.request({
          url: base + path, method, headers, data: body, connectTimeout: 15_000, readTimeout: TIMEOUT_MS,
        });
      } catch {
        throw new CloudError(unreachable);
      }
      const data = typeof r.data === 'string' ? safeJson(r.data) : r.data;
      if (r.status < 200 || r.status >= 300) throw new CloudError(data?.error ?? `The server answered HTTP ${r.status}.`, r.status);
      return data as T;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(base + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal, cache: 'no-store',
      });
      if (res.status === 204) return undefined as T;
      const data = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : null;
      if (!res.ok) throw new CloudError(data?.error ?? `The server answered HTTP ${res.status}.`, res.status);
      if (!data) throw new CloudError(`${base} is not an ISO Tracker cloud server.`);
      return data as T;
    } catch (e) {
      if (e instanceof CloudError) throw e;
      if ((e as Error).name === 'AbortError') throw new CloudError('The cloud server took too long to answer. Try again.');
      throw new CloudError(unreachable);
    } finally {
      clearTimeout(timer);
    }
  }
}

function safeJson(text: string): { error?: string } | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
