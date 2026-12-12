// Pure helpers behind the flag UI: which flags to show while a write is pending, whether editing is possible,
// and the text of errors and history lines. No React, no Firebase.
import { FLAG_REASONS, type FlagReason, type FlagRecord } from '../data/flagRecord.ts';

/**
 * Flags to show: the server's, except runs with a write in flight keep their value from before the write. The SDK
 * applies a write locally at once and rolls it back if the server refuses, so without this a denied write would
 * flash the new label; with it, the label changes only once the server confirmed (PLAN.md §12: "don't change the
 * label" on errors). `pending` maps runId → flag before the write (null = there was none). Status overrides
 * (src/status/) use it the same way.
 */
export function visibleFlags<T = FlagRecord>(server: ReadonlyMap<string, T>, pending: ReadonlyMap<string, T | null>): ReadonlyMap<string, T> {
  if (!pending.size) return server;
  const out = new Map(server);
  for (const [runId, before] of pending) {
    if (before) out.set(runId, before);
    else out.delete(runId);
  }
  return out;
}

export type FlagsMode = 'firebase' | 'fixture';
export type FlagsStatus = 'off' | 'loading' | 'ready' | 'error';

export interface EditContext {
  mode: FlagsMode;
  status: FlagsStatus;
  /** Signed-in email (firebase mode). */
  email: string | null;
  /** Firebase connection; fixture mode is always 'static'. */
  connection: 'static' | 'connecting' | 'online' | 'offline' | undefined;
}

/**
 * Why the label can't be changed right now, or null when it can.
 *
 * | condition                               | reason                               |
 * |-----------------------------------------|--------------------------------------|
 * | firebase mode, no signed-in email       | sign in                              |
 * | flags failed to load                    | flags unavailable (see the error)    |
 * | flags still loading                     | loading                              |
 * | firebase mode, connection not 'online'  | offline                              |
 */
export function editBlocker(c: EditContext, words: BlockerWords = FLAG_WORDS): string | null {
  if (c.mode === 'firebase' && !c.email) return words.signIn;
  if (c.status === 'error') return words.failed;
  if (c.status !== 'ready') return words.loading;
  if (c.mode === 'firebase' && c.connection !== 'online') return words.offline;
  return null;
}

/** The text of each editBlocker reason, so the status control can reuse the same conditions. */
export interface BlockerWords { signIn: string; failed: string; loading: string; offline: string }
export const FLAG_WORDS: BlockerWords = {
  signIn: 'Sign in to change labels.',
  failed: 'Flags could not be loaded, so labels can’t be changed.',
  loading: 'Loading flags…',
  offline: 'Offline: labels can be changed once the connection is back.',
};

/** True when the database refused the read or write (RTDB errors carry code PERMISSION_DENIED). */
export function isPermissionDenied(err: unknown): boolean {
  const code = err !== null && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code.toLowerCase() : '';
  const message = err instanceof Error ? err.message : String(err);
  return code.includes('permission_denied') || /permission[_ ]denied/i.test(message);
}

/** A readable message for a failed flag read or write (RTDB errors carry code PERMISSION_DENIED etc.). */
export function flagErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (isPermissionDenied(err)) {
    return 'The database refused this (permission denied). Your email must be on the reader list, and the flag rules must be published.';
  }
  return message || 'Unknown error.';
}

/** Exclusion reasons (C3) as the Change label dialog and the history show them, in FLAG_REASONS order. */
export const FLAG_REASON_LABELS: Record<FlagReason, string> = {
  dev_trial: 'Dev trial', pilot: 'Pilot', withdrew: 'Withdrew consent', duplicate: 'Duplicate run',
};
export const FLAG_REASON_OPTIONS: readonly { value: FlagReason; label: string }[] = FLAG_REASONS.map((value) => ({ value, label: FLAG_REASON_LABELS[value] }));

/** "Flagged as dev trial (pilot) by X on <date>" / "Confirmed as study by X on <date>". */
export function historyText(e: FlagRecord, fmt: (ms: number) => string): string {
  const reason = e.devTrial && e.reason && e.reason !== 'dev_trial' ? ` (${FLAG_REASON_LABELS[e.reason].toLowerCase()})` : '';
  return `${e.devTrial ? 'Flagged as dev trial' : 'Confirmed as study'}${reason} by ${e.by} on ${fmt(e.atMs)}`;
}
