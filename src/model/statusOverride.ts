// Status override (dashboardStatus/<runId>): a signed-in reader replaces the overall status of a session. Used
// where the headset data is right but the study protocol differs, e.g. a participant who did everything asked
// shows "quit early". Only the overall session status: module data (states, completion, scenes) always stays
// exactly as recorded, and the rules deny any `modules` key.
// Pure: no React, no Firebase. Every count goes through applyStatusOverrides (state/analysis.ts), so the KPIs,
// filters, charts, tables and CSV all see the same effective status; the computed one stays on `override`.
import type { ModuleState, RawStatus, Session, SessionStatus } from './types.ts';

export type OverrideStatus = RawStatus;

export const OVERRIDE_STATUSES: readonly OverrideStatus[] = ['completed', 'quit_early', 'in_progress'];

/** dashboardStatus/<runId> and each dashboardStatusHistory/<runId>/<entryId> (the rules check every field). */
export interface StatusOverride {
  /** Overall session status; required unless `cleared`. */
  status?: OverrideStatus;
  /** Email of the signed-in reader who set it. */
  by: string;
  /** Server time, epoch ms. */
  atMs: number;
  /** ≤ 200 characters. */
  note?: string;
  /** An undo: no status; the computed status applies again. */
  cleared?: boolean;
}

const isStatus = (v: unknown): v is OverrideStatus => (OVERRIDE_STATUSES as readonly unknown[]).includes(v);

/**
 * A valid record, or null: missing fields, wrong types, an unknown status, neither a status nor a clear, or any
 * `modules` key (module overrides are not allowed, so such a record is ignored whole).
 */
export function parseStatusOverride(v: unknown): StatusOverride | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.by !== 'string' || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs)) return null;
  if ('modules' in r) return null;
  if (r.status !== undefined && !isStatus(r.status)) return null;
  const cleared = r.cleared === true;
  if (cleared ? r.status !== undefined : r.status === undefined) return null;
  return {
    ...(isStatus(r.status) ? { status: r.status } : {}),
    by: r.by, atMs: r.atMs,
    ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}),
    ...(cleared ? { cleared: true } : {}),
  };
}

/** True when the record sets a status (not a clear). */
export function isActiveOverride(o: StatusOverride | null | undefined): o is StatusOverride & { status: OverrideStatus } {
  return Boolean(o && !o.cleared && o.status !== undefined);
}

/**
 * The session status to count. The override wins over whatever computed `session.status`:
 *
 * | override                 | result                    |
 * |--------------------------|---------------------------|
 * | none or cleared          | the computed status       |
 * | `status: X`              | X                         |
 */
export function effectiveStatus(session: Pick<Session, 'status'>, override?: StatusOverride | null): SessionStatus {
  return isActiveOverride(override) ? override.status : session.status;
}

/** The session with the override applied; the same object when nothing changes (keeps per-session caches warm). */
export function applyOverride(s: Session, override: StatusOverride | null | undefined): Session {
  if (!isActiveOverride(override)) return s;
  return {
    ...s,
    status: effectiveStatus(s, override),
    override: { by: override.by, atMs: override.atMs, ...(override.note ? { note: override.note } : {}), statusOriginal: s.status },
  };
}

/** applyOverride for every session (`overrides` keyed by runId). The same array when no override applies. */
export function applyStatusOverrides(sessions: Session[], overrides: ReadonlyMap<string, StatusOverride> | undefined): Session[] {
  if (!overrides?.size) return sessions;
  let changed = false;
  const out = sessions.map((s) => {
    const e = applyOverride(s, overrides.get(s.runId));
    if (e !== s) changed = true;
    return e;
  });
  return changed ? out : sessions;
}

/** Sessions whose status was set by hand. */
export const overriddenSessions = (sessions: readonly Session[]): Session[] => sessions.filter((s) => s.override);

const STATUS_WORDS: Record<SessionStatus, string> = {
  completed: 'completed', quit_early: 'quit early', in_progress: 'in progress', stale: 'stale', unknown: 'unknown',
};
const STATE_WORDS: Record<ModuleState, string> = {
  completed: 'completed', left: 'quit here', moved_on: 'moved on', in_progress: 'in progress', not_started: 'not started',
};
export const statusWord = (s: SessionStatus): string => STATUS_WORDS[s];
/** Module state in words, as in every legend (`left` reads "quit here"). */
export const stateWord = (s: ModuleState): string => STATE_WORDS[s];

/** Tooltip of an overridden value: "Set by X on <date>; recorded as Y" (+ the note). */
export function overrideTip(mark: { by: string; atMs: number; note?: string }, recorded: string, fmt: (ms: number) => string): string {
  return `Set by ${mark.by} on ${fmt(mark.atMs)}; recorded as ${recorded}${mark.note ? `\n“${mark.note}”` : ''}`;
}

/** One history line: "Set status completed by X on <date>" / "Cleared the status override by X on <date>". */
export function overrideHistoryText(o: StatusOverride, fmt: (ms: number) => string): string {
  if (o.cleared || !o.status) return `Cleared the status override by ${o.by} on ${fmt(o.atMs)}`;
  return `Set status ${statusWord(o.status)} by ${o.by} on ${fmt(o.atMs)}`;
}
