// Status overrides (dashboardStatus/). With src/data/flags.ts one of the only two files that write to the database,
// and it writes ONLY overrides:
//   dashboardStatus/<runId>                  the current override, overwritten on change, never deleted
//   dashboardStatusHistory/<runId>/<entryId> a write-once audit entry with the same fields
// both in one atomic multi-path update(). push() is called without a value, only to generate the entry id.
// "Clear" writes { cleared: true, by, atMs } (never a delete). No set / remove / transactions / onDisconnect.
// src/data/readOnly.test.ts enforces all of this, and the database rules (database.rules.json) refuse anything else.
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import {
  OVERRIDE_MODULE_STATES, OVERRIDE_STATUSES, parseStatusOverride, type OverrideModule, type OverrideModuleState,
  type OverrideStatus, type StatusOverride,
} from '../model/statusOverride.ts';
import { STUDY_MODULES } from '../model/types.ts';

export const STATUS_PATH = 'dashboardStatus';
export const STATUS_HISTORY_PATH = 'dashboardStatusHistory';

/** RTDB keys can't contain . # $ [ ] or /; run ids never do, but a bad id must never become a different path. */
const SAFE_KEY = /^[A-Za-z0-9_-]{1,128}$/;

/** What the dialog asks for: a status and / or module states, or a clear. */
export type StatusInput =
  | { status?: OverrideStatus; modules?: Partial<Record<OverrideModule, OverrideModuleState>>; note?: string; cleared?: false }
  | { cleared: true; note?: string };

/**
 * The record written for `input` by `email`; atMs is the server's clock (the rules require `atMs == now`). Throws on
 * anything the rules would refuse, so a bad input never reaches the server.
 */
export function statusValue(input: StatusInput, email: string): Record<string, unknown> {
  const note = input.note?.trim();
  if (note && note.length > 200) throw new Error('The note is longer than 200 characters.');
  const tail = { by: email, atMs: serverTimestamp(), ...(note ? { note } : {}) };
  if (input.cleared) return { cleared: true, ...tail };
  const status = input.status;
  if (status !== undefined && !OVERRIDE_STATUSES.includes(status)) throw new Error(`Not a session status: ${String(status)}`);
  const modules: Record<string, OverrideModuleState> = {};
  for (const [m, st] of Object.entries(input.modules ?? {})) {
    if (st === undefined) continue;
    if (!(STUDY_MODULES as readonly string[]).includes(m)) throw new Error(`Not a study module: ${m}`);
    if (!OVERRIDE_MODULE_STATES.includes(st)) throw new Error(`Not a module state: ${String(st)}`);
    modules[m] = st;
  }
  const hasModules = Object.keys(modules).length > 0;
  if (status === undefined && !hasModules) throw new Error('Pick a status or at least one module state.');
  return { ...(status !== undefined ? { status } : {}), ...(hasModules ? { modules } : {}), ...tail };
}

/** The two paths of one override write, override first. Throws on an unsafe key. */
export function statusPaths(runId: string, entryId: string): [string, string] {
  if (!SAFE_KEY.test(runId)) throw new Error(`Not a valid run id: ${runId}`);
  if (!SAFE_KEY.test(entryId)) throw new Error(`Not a valid history id: ${entryId}`);
  return [`${STATUS_PATH}/${runId}`, `${STATUS_HISTORY_PATH}/${runId}/${entryId}`];
}

/**
 * Sets (or clears) the status override of `runId` as the signed-in `email`. Resolves once the server accepted it;
 * rejects with the server's error (e.g. PERMISSION_DENIED) otherwise, and then nothing changed.
 */
export async function writeStatus(db: Database, runId: string, input: StatusInput, email: string): Promise<void> {
  if (!email) throw new Error('Sign in to set a status.');
  statusPaths(runId, 'check');
  const value = statusValue(input, email);
  const entryId = push(ref(db, `${STATUS_HISTORY_PATH}/${runId}`)).key;
  if (!entryId) throw new Error('Could not create a history id.');
  const [statusPath, historyPath] = statusPaths(runId, entryId);
  await update(ref(db), { [statusPath]: value, [historyPath]: value });
}

/** Live map of every override (cleared ones included), keyed by runId. Malformed records are skipped. */
export function subscribeStatuses(db: Database, onStatuses: (o: Map<string, StatusOverride>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, STATUS_PATH), (snap) => onStatuses(parseStatuses(snap.val())), onError);
}

/** Live history of one run, oldest first. */
export function subscribeStatusHistory(db: Database, runId: string, onHistory: (entries: StatusOverride[]) => void, onError: (err: Error) => void): () => void {
  if (!SAFE_KEY.test(runId)) {
    onHistory([]);
    return () => {};
  }
  return onValue(ref(db, `${STATUS_HISTORY_PATH}/${runId}`), (snap) => onHistory(parseStatusHistory(snap.val())), onError);
}

export function parseStatuses(raw: unknown): Map<string, StatusOverride> {
  const out = new Map<string, StatusOverride>();
  if (raw && typeof raw === 'object') {
    for (const [runId, v] of Object.entries(raw)) {
      const o = parseStatusOverride(v);
      if (o) out.set(runId, o);
    }
  }
  return out;
}

export function parseStatusHistory(raw: unknown): StatusOverride[] {
  if (!raw || typeof raw !== 'object') return [];
  // Push ids sort by creation time.
  return Object.keys(raw).sort().flatMap((k) => {
    const o = parseStatusOverride((raw as Record<string, unknown>)[k]);
    return o ? [o] : [];
  });
}
