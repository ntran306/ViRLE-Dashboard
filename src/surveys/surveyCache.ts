// Browser copy of the survey data (D4) in IndexedDB, for a fast first paint and for uploads kept in this browser only
// while the database rules aren't published. RTDB stays the source of truth: the server copy is replaced by every
// snapshot, and dropped when a read is refused. Scores only (the stored datasets carry no personal data).
//
// One database `virle-dashboard`, one object store `surveys`, keys:
//   server:<uid>   { datasets, pointers, savedAtMs }  the last snapshot this account read
//   local:<uid>    { datasets, pointers, savedAtMs }  uploads and choices kept in this browser only ("not saved")
// Every call fails soft: without IndexedDB (private mode, tests) it reads nothing and writes nothing.
import type { SurveyDataset } from '../model/survey.ts';

export interface CachedPointer { datasetId: string; by: string; atMs: number; note?: string }
export interface SurveyCacheEntry {
  datasets: [string, SurveyDataset][];
  pointers: [string, CachedPointer][];
  savedAtMs: number;
}

const DB_NAME = 'virle-dashboard';
const STORE = 'surveys';
let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, body: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((resolve) => {
    if (!db) return resolve(undefined);
    try {
      const req = body(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  }));
}

function valid(v: unknown): v is SurveyCacheEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Partial<SurveyCacheEntry>;
  return Array.isArray(e.datasets) && Array.isArray(e.pointers) && typeof e.savedAtMs === 'number';
}

export async function readSurveyCache(key: string): Promise<SurveyCacheEntry | null> {
  const v = await run('readonly', (s) => s.get(key) as IDBRequest<unknown>);
  return valid(v) ? v : null;
}

export function writeSurveyCache(key: string, datasets: ReadonlyMap<string, SurveyDataset>, pointers: ReadonlyMap<string, CachedPointer>): Promise<void> {
  const entry: SurveyCacheEntry = { datasets: [...datasets], pointers: [...pointers], savedAtMs: Date.now() };
  return run('readwrite', (s) => s.put(entry, key)).then(() => undefined);
}

export function clearSurveyCache(key: string): Promise<void> {
  return run('readwrite', (s) => s.delete(key)).then(() => undefined);
}
