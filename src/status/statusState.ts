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
  /** The reason (B1): required, ≥ REASON_MIN characters once trimmed, ≤ 200 (the rules' note limit). */
  note: string;
}

/** Shortest reason accepted for setting or clearing an override (B1). Tunable. */
export const REASON_MIN = 5;

/** Why `note` can't be the reason of an override, or null when it can. */
export function reasonProblem(note: string): string | null {
  const n = note.trim().length;
  if (n === 0) return 'Give a reason: why does the status differ from the automatic one?';
  if (n < REASON_MIN) return `The reason needs at least ${REASON_MIN} characters.`;
  return null;
}

/** The status the headset data gives (before any override). */
export const recordedStatus = (s: Pick<Session, 'status' | 'override'>): SessionStatus => s.override?.statusOriginal ?? s.status;

export interface StatusFacts {
  /** The status the dashboard's counting rules give. */
  automatic: SessionStatus;
  /** The status in effect: the one set by hand, else the automatic one. */
  final: SessionStatus;
  byHand: boolean;
  /** What the headset itself wrote; undefined on a session without a run row. */
  headset?: SessionStatus;
  /** True when these are not all the same: the session page then says so without its Details being opened. */
  differ: boolean;
}

/** The three statuses of a session, compared. A status the headset never wrote is not a difference. */
export function statusFacts(s: Pick<Session, 'status' | 'override' | 'recordedStatus'>): StatusFacts {
  const automatic = recordedStatus(s);
  const headset = s.recordedStatus;
  return {
    automatic, final: s.status, byHand: s.override !== undefined, ...(headset ? { headset } : {}),
    differ: automatic !== s.status || (headset !== undefined && headset !== automatic),
  };
}

/** The dialog's starting point: the override in effect, else "as recorded". */
export function draftFor(s: Session): StatusDraft {
  const status = s.override && s.status !== 'stale' && s.status !== 'unknown' ? s.status : 'recorded';
  return { status, note: '' };
}

/**
 * "Mark complete": status completed. When the counting rules already give completed it stays "as recorded", so only
 * a real change is set by hand (and marked).
 */
export function markCompleted(s: Session, note: string): StatusDraft {
  return { status: recordedStatus(s) === 'completed' ? 'recorded' : 'completed', note };
}

/**
 * What to write for a draft, or null when it can't be saved: "as recorded" sets nothing (use Clear instead), and an
 * override without a reason (reasonProblem) is never written.
 */
export function draftInput(d: StatusDraft): StatusInput | null {
  if (d.status === 'recorded' || reasonProblem(d.note)) return null;
  return { status: d.status, note: d.note.trim() };
}

/** The clear written by "Clear override", or null without a reason. */
export function clearInput(note: string): StatusInput | null {
  return reasonProblem(note) ? null : { cleared: true, note: note.trim() };
}

/** Throws unless `input` carries a reason (the provider's last check before any write, fixture mode included). */
export function assertReason(input: StatusInput): void {
  const why = reasonProblem(input.note ?? '');
  if (why) throw new Error(why);
}
