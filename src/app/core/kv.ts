/** A one-key IndexedDB store, with localStorage as fallback when IndexedDB is missing. */

const DB = 'iso-tracker';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const db = () => (dbPromise ??= open());
const hasIdb = () => typeof indexedDB !== 'undefined';

export async function kvGet<T>(key: string): Promise<T | undefined> {
  if (!hasIdb()) {
    const raw = localStorage.getItem(`${DB}:${key}`);
    return raw ? (JSON.parse(raw) as T) : undefined;
  }
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  if (!hasIdb()) {
    localStorage.setItem(`${DB}:${key}`, JSON.stringify(value));
    return;
  }
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
