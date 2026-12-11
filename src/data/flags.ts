// Study / dev-trial flags (PLAN.md §12). One of the writing files listed in src/data/readOnly.test.ts; it writes ONLY labels:
//   dashboardFlags/<runId>                 the current label (+ optional exclusion reason), overwritten on change,
//                                          never deleted
//   dashboardFlagHistory/<runId>/<entryId> a write-once audit entry with the same fields
// both in one atomic multi-path update(). push() is called without a value, only to generate the entry id.
// No set / remove / transactions / onDisconnect. src/data/readOnly.test.ts enforces all of this, and the database
// rules (database.rules.json) refuse anything else from the dashboard.
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import { isFlagReason, parseFlagRecord, type FlagReason, type FlagRecord } from './flagRecord.ts';

export const FLAGS_PATH = 'dashboardFlags';
export const FLAG_HISTORY_PATH = 'dashboardFlagHistory';

/** RTDB keys can't contain . # $ [ ] or /; run ids never do, but a bad id must never become a different path. */
const SAFE_KEY = /^[A-Za-z0-9_-]{1,128}$/;

/** `reason` (C3) only with `devTrial: true`. */
export interface FlagInput { devTrial: boolean; note?: string; reason?: FlagReason }

/**
 * The record written for `input` by `email`; atMs is the server's clock (the rules require `atMs == now`). Throws on
 * anything the rules would refuse (note over 200, a reason that is not in the enum or is set on a Study label).
 */
export function flagValue(input: FlagInput, email: string): Record<string, unknown> {
  const note = input.note?.trim();
  if (note && note.length > 200) throw new Error('The note is longer than 200 characters.');
  const { reason } = input;
  if (reason !== undefined) {
    if (!isFlagReason(reason)) throw new Error(`Not an exclusion reason: ${String(reason)}`);
    if (!input.devTrial) throw new Error('A reason can only be given for a dev trial.');
  }
  return { devTrial: input.devTrial, by: email, atMs: serverTimestamp(), ...(note ? { note } : {}), ...(reason ? { reason } : {}) };
}

/** The two paths of one flag write, flag first. Throws on an unsafe key. */
export function flagPaths(runId: string, entryId: string): [string, string] {
  if (!SAFE_KEY.test(runId)) throw new Error(`Not a valid run id: ${runId}`);
  if (!SAFE_KEY.test(entryId)) throw new Error(`Not a valid history id: ${entryId}`);
  return [`${FLAGS_PATH}/${runId}`, `${FLAG_HISTORY_PATH}/${runId}/${entryId}`];
}

/**
 * Sets the label of `runId` (Study = devTrial false, Dev trial = true) as the signed-in `email`. Resolves once the
 * server accepted it; rejects with the server's error (e.g. PERMISSION_DENIED) otherwise, and then nothing changed.
 */
export async function writeFlag(db: Database, runId: string, input: FlagInput, email: string): Promise<void> {
  if (!email) throw new Error('Sign in to change labels.');
  flagPaths(runId, 'check');
  const entryId = push(ref(db, `${FLAG_HISTORY_PATH}/${runId}`)).key;
  if (!entryId) throw new Error('Could not create a history id.');
  const [flagPath, historyPath] = flagPaths(runId, entryId);
  const value = flagValue(input, email);
  await update(ref(db), { [flagPath]: value, [historyPath]: value });
}

/** Live map of every flag, keyed by runId. Malformed records are skipped. */
export function subscribeFlags(db: Database, onFlags: (flags: Map<string, FlagRecord>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, FLAGS_PATH), (snap) => onFlags(parseFlags(snap.val())), onError);
}

/** Live history of one run, oldest first. */
export function subscribeFlagHistory(db: Database, runId: string, onHistory: (entries: FlagRecord[]) => void, onError: (err: Error) => void): () => void {
  if (!SAFE_KEY.test(runId)) {
    onHistory([]);
    return () => {};
  }
  return onValue(ref(db, `${FLAG_HISTORY_PATH}/${runId}`), (snap) => onHistory(parseHistory(snap.val())), onError);
}

export function parseFlags(raw: unknown): Map<string, FlagRecord> {
  const out = new Map<string, FlagRecord>();
  if (raw && typeof raw === 'object') {
    for (const [runId, v] of Object.entries(raw)) {
      const f = parseFlagRecord(v);
      if (f) out.set(runId, f);
    }
  }
  return out;
}

export function parseHistory(raw: unknown): FlagRecord[] {
  if (!raw || typeof raw !== 'object') return [];
  // Push ids sort by creation time; atMs breaks nothing if two share a millisecond.
  return Object.keys(raw).sort().flatMap((k) => {
    const f = parseFlagRecord((raw as Record<string, unknown>)[k]);
    return f ? [f] : [];
  });
}
