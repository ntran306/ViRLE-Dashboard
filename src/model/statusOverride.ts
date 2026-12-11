// Status override (dashboardStatus/<runId>): a signed-in reader replaces the computed status of a session and, if
// they like, the state of each module it reached. Used where the headset data is right but the study protocol
// differs, e.g. M4 is cut short on purpose, so a participant who did everything asked shows "quit early".
// Pure: no React, no Firebase. Every count goes through applyStatusOverrides (state/analysis.ts), so the KPIs,
// filters, charts, tables and CSV all see the same effective values; the computed ones stay on `override`.
import type { ModuleState, ModuleVisit, RawStatus, Session, SessionStatus } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export type OverrideStatus = RawStatus;
export type OverrideModuleState = ModuleState;
export type OverrideModule = (typeof STUDY_MODULES)[number];

export const OVERRIDE_STATUSES: readonly OverrideStatus[] = ['completed', 'quit_early', 'in_progress'];
export const OVERRIDE_MODULE_STATES: readonly OverrideModuleState[] = ['completed', 'left', 'in_progress', 'not_started'];

/** dashboardStatus/<runId> and each dashboardStatusHistory/<runId>/<entryId> (the rules check every field). */
export interface StatusOverride {
  /** Overall session status. */
  status?: OverrideStatus;
  /** State per study module. */
  modules?: Partial<Record<OverrideModule, OverrideModuleState>>;
  /** Email of the signed-in reader who set it. */
  by: string;
  /** Server time, epoch ms. */
  atMs: number;
  /** ≤ 200 characters. */
  note?: string;
  /** An undo: no status, no modules; the computed values apply again. */
  cleared?: boolean;
}

const isStatus = (v: unknown): v is OverrideStatus => (OVERRIDE_STATUSES as readonly unknown[]).includes(v);
const isModuleState = (v: unknown): v is OverrideModuleState => (OVERRIDE_MODULE_STATES as readonly unknown[]).includes(v);
const isModule = (v: string): v is OverrideModule => (STUDY_MODULES as readonly string[]).includes(v);

/** A valid record, or null (missing fields, wrong types, unknown values, or neither a change nor a clear). */
export function parseStatusOverride(v: unknown): StatusOverride | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.by !== 'string' || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs)) return null;
  if (r.status !== undefined && !isStatus(r.status)) return null;
  let modules: StatusOverride['modules'];
  if (r.modules !== undefined) {
    if (!r.modules || typeof r.modules !== 'object') return null;
    for (const [m, st] of Object.entries(r.modules)) {
      if (!isModule(m) || !isModuleState(st)) return null;
      (modules ??= {})[m] = st;
    }
  }
  const cleared = r.cleared === true;
  if (cleared ? r.status !== undefined || modules : r.status === undefined && !modules) return null;
  return {
    ...(isStatus(r.status) ? { status: r.status } : {}),
    ...(modules ? { modules } : {}),
    by: r.by, atMs: r.atMs,
    ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}),
    ...(cleared ? { cleared: true } : {}),
  };
}

/** True when the record changes something (not a clear, and a status or at least one module). */
export function isActiveOverride(o: StatusOverride | null | undefined): o is StatusOverride {
  return Boolean(o && !o.cleared && (o.status !== undefined || Object.keys(o.modules ?? {}).length > 0));
}

/**
 * The session status to count:
 *
 * | override                         | result                    |
 * |----------------------------------|---------------------------|
 * | none, cleared, or no `status`    | the computed status       |
 * | `status: X`                      | X                         |
 */
export function effectiveStatus(session: Pick<Session, 'status'>, override?: StatusOverride | null): SessionStatus {
  return isActiveOverride(override) && override.status !== undefined ? override.status : session.status;
}

/**
 * The state of one module to count:
 *
 * | module reached? | override for it      | result                                   |
 * |-----------------|----------------------|------------------------------------------|
 * | no              | any                  | not_started (an override invents no visit) |
 * | yes             | none / cleared       | the computed state                       |
 * | yes             | `modules[M]: X`      | X                                        |
 */
export function effectiveModuleState(session: Pick<Session, 'modules'>, module: OverrideModule, override?: StatusOverride | null): ModuleState {
  const mv = session.modules[module];
  if (!mv) return 'not_started';
  const set = isActiveOverride(override) ? override.modules?.[module] : undefined;
  return set ?? mv.state;
}

/** A module the session counts as started: it has a visit and nobody set it to "not started" by hand. */
export const moduleReached = (mv: ModuleVisit | undefined): mv is ModuleVisit => Boolean(mv && mv.state !== 'not_started');

/** The session with the override applied; the same object when nothing changes (keeps per-session caches warm). */
export function applyOverride(s: Session, override: StatusOverride | null | undefined): Session {
  if (!isActiveOverride(override)) return s;
  const mark = { by: override.by, atMs: override.atMs, ...(override.note ? { note: override.note } : {}) };
  const modules: Session['modules'] = { ...s.modules };
  let moduleChanged = false;
  for (const m of STUDY_MODULES) {
    const mv = s.modules[m];
    const state = override.modules?.[m];
    if (!mv || state === undefined) continue;
    modules[m] = {
      ...mv, state, completed: state === 'completed',
      completedSource: state === 'completed' ? 'override' : null,
      override: { ...mark, stateOriginal: mv.state, completedSourceOriginal: mv.completedSource },
    };
    moduleChanged = true;
  }
  const status = effectiveStatus(s, override);
  if (!moduleChanged && override.status === undefined) return s;   // only unreached modules: nothing to show
  return {
    ...s, status, modules,
    override: { ...mark, ...(override.status !== undefined ? { statusOriginal: s.status } : {}) },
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

/** Sessions whose status or a module state was set by hand. */
export const overriddenSessions = (sessions: readonly Session[]): Session[] => sessions.filter((s) => s.override);

const STATUS_WORDS: Record<SessionStatus, string> = {
  completed: 'completed', quit_early: 'quit early', in_progress: 'in progress', stale: 'stale', unknown: 'unknown',
};
const STATE_WORDS: Record<ModuleState, string> = { completed: 'completed', left: 'quit early', in_progress: 'in progress', not_started: 'not started' };
export const statusWord = (s: SessionStatus): string => STATUS_WORDS[s];
export const stateWord = (s: ModuleState): string => STATE_WORDS[s];

/** Tooltip of an overridden value: "Set by X on <date>; recorded as Y" (+ the note). */
export function overrideTip(mark: { by: string; atMs: number; note?: string }, recorded: string, fmt: (ms: number) => string): string {
  return `Set by ${mark.by} on ${fmt(mark.atMs)}; recorded as ${recorded}${mark.note ? `\n“${mark.note}”` : ''}`;
}

/** One history line: "Set completed (M4 completed) by X on <date>" / "Cleared the override by X on <date>". */
export function overrideHistoryText(o: StatusOverride, fmt: (ms: number) => string): string {
  if (o.cleared) return `Cleared the status override by ${o.by} on ${fmt(o.atMs)}`;
  const parts: string[] = [];
  if (o.status) parts.push(`status ${statusWord(o.status)}`);
  for (const m of STUDY_MODULES) {
    const st = o.modules?.[m];
    if (st) parts.push(`${m} ${stateWord(st)}`);
  }
  return `Set ${parts.join(', ')} by ${o.by} on ${fmt(o.atMs)}`;
}
