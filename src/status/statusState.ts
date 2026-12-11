// Pure helpers behind the status-override UI: whether editing is possible, error text, and the dialog's choices
// turned into what is written. No React, no Firebase.
import type { StatusInput } from '../data/statusOverrides.ts';
import { editBlocker, isPermissionDenied, type BlockerWords, type EditContext } from '../flags/flagState.ts';
import type { ModuleState, Session } from '../model/index.ts';
import { STUDY_MODULES } from '../model/index.ts';
import type { OverrideModule, OverrideModuleState, OverrideStatus } from '../model/statusOverride.ts';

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

/** The dialog's choice for one field: 'recorded' = no override (the headset data decides). */
export type Choice<T> = T | 'recorded';

export interface StatusDraft {
  status: Choice<OverrideStatus>;
  modules: Partial<Record<OverrideModule, Choice<OverrideModuleState>>>;
  note: string;
}

/** Study modules the session reached (has a visit to), in order: the only ones the dialog offers. */
export function reachedModules(s: Pick<Session, 'modules'>): OverrideModule[] {
  return STUDY_MODULES.filter((m) => s.modules[m]);
}

/** The dialog's starting point: the override in effect, else everything "as recorded". */
export function draftFor(s: Session): StatusDraft {
  const modules: StatusDraft['modules'] = {};
  for (const m of reachedModules(s)) modules[m] = s.modules[m]?.override ? s.modules[m].state : 'recorded';
  const status = s.override?.statusOriginal !== undefined && s.status !== 'stale' && s.status !== 'unknown' ? s.status : 'recorded';
  return { status, modules, note: '' };
}

/**
 * "Mark completed (all modules reached)": status completed and every reached module completed. Values the headset
 * already recorded as completed stay "as recorded", so only what really changes is set by hand (and marked).
 */
export function allCompleted(s: Session, note: string): StatusDraft {
  const recordedStatus = s.override?.statusOriginal ?? s.status;
  return {
    status: recordedStatus === 'completed' ? 'recorded' : 'completed',
    modules: Object.fromEntries(reachedModules(s).map((m) => [m, recordedState(s, m) === 'completed' ? 'recorded' : 'completed'])),
    note,
  };
}

/** What to write for a draft, or null when it sets nothing (all "as recorded": use Clear instead). */
export function draftInput(d: StatusDraft): StatusInput | null {
  const modules: Partial<Record<OverrideModule, OverrideModuleState>> = {};
  for (const m of STUDY_MODULES) {
    const c = d.modules[m];
    if (c && c !== 'recorded') modules[m] = c;
  }
  const hasModules = Object.keys(modules).length > 0;
  if (d.status === 'recorded' && !hasModules) return null;
  const note = d.note.trim();
  return { ...(d.status !== 'recorded' ? { status: d.status } : {}), ...(hasModules ? { modules } : {}), ...(note ? { note } : {}) };
}

/** The value of a module as the headset data gives it (before any override). */
export const recordedState = (s: Session, m: OverrideModule): ModuleState => s.modules[m]?.override?.stateOriginal ?? s.modules[m]?.state ?? 'not_started';
