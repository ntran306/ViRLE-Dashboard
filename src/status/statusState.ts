// Pure helpers behind the status-override UI: whether editing is possible, error text, and the dialog's choices
// turned into what is written. No React, no Firebase.
import type { StatusInput } from '../data/statusOverrides.ts';
import { editBlocker, isPermissionDenied, type BlockerWords, type EditContext } from '../flags/flagState.ts';
import type { Session, SessionStatus } from '../model/index.ts';
import type { OverrideStatus } from '../model/statusOverride.ts';

const STATUS_WORDS: BlockerWords = {
  signIn: 'Sign in to set a status.',
  failed: 'Status overrides could not be loaded, so they can’t be set.',
  loading: 'Loading status overrides…',
  offline: 'Offline: the status can be set once the connection is back.',
};

/** Why the status can't be set right now, or null when it can (same conditions as the flag control). */
export function statusEditBlocker(c: EditContext): string | null {
  return editBlocker(c, STATUS_WORDS);
}

/** A readable message for a failed override read or write. */
export function statusErrorMessage(err: unknown): string {
  if (isPermissionDenied(err)) {
    return 'The database refused this (permission denied). Your email must be on the reader list, and the status rules must be published.';
  }
  const message = err instanceof Error ? err.message : String(err);
  return message || 'Unknown error.';
}

/** The dialog's status choice: 'recorded' = no override (the headset data decides). */
export type Choice<T> = T | 'recorded';

/** The dialog's fields. Overall session status only: module states are never overridden. */
export interface StatusDraft {
  status: Choice<OverrideStatus>;
  note: string;
}

/** The status the headset data gives (before any override). */
export const recordedStatus = (s: Pick<Session, 'status' | 'override'>): SessionStatus => s.override?.statusOriginal ?? s.status;

/** The dialog's starting point: the override in effect, else "as recorded". */
export function draftFor(s: Session): StatusDraft {
  const status = s.override && s.status !== 'stale' && s.status !== 'unknown' ? s.status : 'recorded';
  return { status, note: '' };
}

/**
 * "Mark completed": status completed. When the headset already recorded the session as completed it stays "as
 * recorded", so only a real change is set by hand (and marked).
 */
export function markCompleted(s: Session, note: string): StatusDraft {
  return { status: recordedStatus(s) === 'completed' ? 'recorded' : 'completed', note };
}

/** What to write for a draft, or null when it sets nothing ("as recorded": use Clear instead). */
export function draftInput(d: StatusDraft): StatusInput | null {
  if (d.status === 'recorded') return null;
  const note = d.note.trim();
  return { status: d.status, ...(note ? { note } : {}) };
}
