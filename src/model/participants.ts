// B8 participant view (PLAN §15 #6, §15.3 #3): every session of one person, from the participant index
// (virleParticipants/<id>, loaded on demand) and from `participantId` across the runs already loaded (old User<N>
// runs have no index entry). Module completion is the union over the person's runs. Pure: no React, no Firebase.
import type { IndexEntry } from './events.ts';
import type { ModuleId, Session, SessionStatus } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export interface ParticipantRun {
  runId: string;
  startedMs?: number;
  /** The session, when its run is in the loaded data (absent: index entry only, e.g. not synced yet or filtered out). */
  session?: Session;
  status: SessionStatus | 'not_loaded';
  resumeOf?: string;
  /** The headset's dev-trial mark (index entry or run row). */
  devTrial: boolean;
  /** Where the run was found. */
  source: 'index+data' | 'index' | 'data';
  build?: string; headsetId?: string; site?: string;
}

export interface ParticipantView {
  participantId: string;
  runs: ParticipantRun[];
  /** Per study module: the runs (oldest first) in which it is complete. */
  completedIn: Partial<Record<Exclude<ModuleId, 'unlisted'>, string[]>>;
  /** Every study module complete in at least one run. */
  allComplete: boolean;
  /** Runs hidden because they are dev trials (when `showDevTrials` is false). */
  hiddenDevTrials: number;
}

/**
 * Lists a person's runs, oldest first: every index entry, plus every loaded session with that participantId. The union
 * of completed modules covers the runs listed (dev trials only when shown).
 */
export function participantView(
  participantId: string, sessions: readonly Session[], index: readonly IndexEntry[], showDevTrials = false,
): ParticipantView {
  const byRun = new Map(sessions.filter((s) => s.participantId === participantId).map((s) => [s.runId, s]));
  for (const e of index) {
    const s = sessions.find((x) => x.runId === e.runId);
    if (s) byRun.set(e.runId, s);
  }
  const entries = new Map(index.map((e) => [e.runId, e]));
  const all: ParticipantRun[] = [...new Set([...entries.keys(), ...byRun.keys()])].map((runId): ParticipantRun => {
    const e = entries.get(runId), s = byRun.get(runId);
    const resumeOf = s?.resumeOf ?? e?.resumeOf;
    const build = s?.build ?? e?.build, headsetId = s?.headsetId ?? e?.headsetId, site = s?.site ?? e?.site;
    const startedMs = s?.startedMs ?? e?.startedMs;
    return {
      runId,
      ...(startedMs !== undefined ? { startedMs } : {}),
      ...(s ? { session: s } : {}),
      status: s?.status ?? 'not_loaded',
      ...(resumeOf ? { resumeOf } : {}),
      devTrial: s?.headsetDevTrial ?? e?.devTrial ?? false,
      source: e && s ? 'index+data' : e ? 'index' : 'data',
      ...(build ? { build } : {}), ...(headsetId ? { headsetId } : {}), ...(site ? { site } : {}),
    };
  }).sort((a, b) => (a.startedMs ?? 0) - (b.startedMs ?? 0) || (a.runId < b.runId ? -1 : 1));
  const runs = showDevTrials ? all : all.filter((r) => !r.devTrial);
  const completedIn: ParticipantView['completedIn'] = {};
  for (const m of STUDY_MODULES) {
    const ids = runs.filter((r) => r.session?.modules[m]?.completed).map((r) => r.runId);
    if (ids.length) completedIn[m] = ids;
  }
  return {
    participantId, runs, completedIn,
    allComplete: STUDY_MODULES.every((m) => completedIn[m]?.length),
    hiddenDevTrials: all.length - runs.length,
  };
}
