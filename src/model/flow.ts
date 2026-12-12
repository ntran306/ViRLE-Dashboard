// Participant flow chart V26 (DEV_TASKS C3, §5.3): computed live from the sessions getAnalysis already built, with
// nothing stored and nothing typed by hand. Pure: no React, no Firebase.
//
// | Box                    | Participants (de-duplicated by participant ID)            | Runs                                |
// |------------------------|-----------------------------------------------------------|-------------------------------------|
// | Enrolled               | distinct IDs of the runs passing the filters ∪ surveys-only IDs (when surveys are loaded) | runs passing the filters |
// | No scene visit         | enrolled run IDs with no run that has a scene visit       | runs with 0 scene visits            |
// | Started                | IDs with ≥ 1 run that has a scene visit                   | runs with ≥ 1 scene visit           |
// | Excluded: <reason>     | started IDs whose EVERY started run is a dev trial, under the highest-priority reason of those runs | started dev-trial runs with that reason |
// | Included               | Started − Excluded (IDs with ≥ 1 started study run)       | started study runs                  |
// | Completed M0…M4        | included IDs with an included run whose module state is `completed` | those runs                |
// | Analyzed M0…M4         | included IDs with an included run in the module's paired set P (B6) | those runs                |
// | Surveys only           | survey IDs with no run in the whole dataset (side note)   | 0                                   |
//
// Reason of a dev-trial run: a manual flag's `reason` (C3) > `dev_trial` for a flag without one or for the automatic
// rule (whose rule reasons, editor / before the start / …, are kept as a breakdown). Priority when one participant
// has several excluded runs with different reasons: withdrew > duplicate > pilot > dev_trial.
//
// Show dev trials (`dev`): the excluded boxes are still counted, but marked `kept` and not subtracted, so Included =
// Started, the population every other chart then uses. Either way Included (runs) = the Overview's session count
// minus the runs with no scene visit.
import { isPaired } from './aggregate.ts';
import { applyFilters, type Filters } from './filters.ts';
import type { DevTrialReason, StudyDecision } from './studyFilter.ts';
import { REASON_ORDER } from './studyFilter.ts';
import type { Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export type StudyModuleId = (typeof STUDY_MODULES)[number];

/** Why a run is excluded (same enum as dashboardFlags/<runId>/reason). Display order. */
export const EXCLUSION_REASONS = ['dev_trial', 'pilot', 'withdrew', 'duplicate'] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];
/** Higher wins when one participant's excluded runs have different reasons. */
const PRIORITY: Record<ExclusionReason, number> = { withdrew: 4, duplicate: 3, pilot: 2, dev_trial: 1 };

export const EXCLUSION_LABELS: Record<ExclusionReason, string> = {
  dev_trial: 'Dev trial', pilot: 'Pilot', withdrew: 'Withdrew consent', duplicate: 'Duplicate run',
};

export const isExclusionReason = (v: unknown): v is ExclusionReason => (EXCLUSION_REASONS as readonly unknown[]).includes(v);

/** What flowCounts reads from getAnalysis (an `Analysis` fits as it is). */
export interface FlowInput {
  /** Every session, status overrides applied, before the study rule and the filters. */
  allSessions: readonly Session[];
  /** The global filters; `dev` = Show dev trials. */
  filters: Filters & { dev: boolean };
  /** The study / dev-trial decision of a run (flag > automatic rule). */
  study(runId: string): StudyDecision;
}
/** A dashboardFlags/ record, as far as the flow chart needs it. */
export interface FlowFlag { devTrial: boolean; reason?: string }
/** Participant IDs of the loaded survey rows (any form: they are normalized like run participant IDs). */
export interface FlowSurveys { ids: readonly string[] }

export type FlowBoxKey =
  | 'enrolled' | 'not_started' | 'started' | 'included' | 'surveys_only'
  | `excluded_${ExclusionReason}` | `completed_${StudyModuleId}` | `analyzed_${StudyModuleId}`;

export interface FlowBox {
  key: FlowBoxKey;
  label: string;
  /** Distinct participants. */
  participants: number;
  /** Runs (sessions). */
  runs: number;
  /** The runs behind the box, for the click-through to Sessions. */
  runIds: string[];
}
export interface ExcludedBox extends FlowBox {
  reason: ExclusionReason;
  /** Automatic-rule reasons of the runs in the box (dev_trial only), runs per reason. */
  ruleReasons: { reason: DevTrialReason; runs: number }[];
}

export interface FlowCounts {
  /** Show dev trials is on: excluded runs are kept in Included (boxes still counted, not subtracted). */
  kept: boolean;
  surveysLoaded: boolean;
  enrolled: FlowBox;
  notStarted: FlowBox;
  started: FlowBox;
  /** One per reason, in EXCLUSION_REASONS order (empty ones included). */
  excluded: ExcludedBox[];
  /** Sum of the excluded boxes (0 participants / runs subtracted when `kept`). */
  excludedTotal: { participants: number; runs: number };
  included: FlowBox;
  completed: FlowBox[];   // M0…M4
  analyzed: FlowBox[];    // M0…M4
  /** Survey IDs with no run (null when no survey data is loaded). */
  surveysOnly: (FlowBox & { ids: string[] }) | null;
}

/**
 * Trimmed, NFKC, case-folded, leading zeros kept: the same as survey.ts `normalizeParticipantId` (a test checks it),
 * copied so the Overview doesn't load the CSV parser that survey.ts imports.
 */
export const normalizeParticipantId = (raw: string): string => raw.normalize('NFKC').trim().toLowerCase();

/** IDs that stand for "not typed yet" are not merged across runs. */
const PLACEHOLDER = new Set(['', 'pending', 'unknown']);

/** The participant a run belongs to: its normalized participant ID, or the run itself for a placeholder ID. */
export function participantKey(s: Pick<Session, 'participantId' | 'runId'>): string {
  const id = normalizeParticipantId(s.participantId);
  return PLACEHOLDER.has(id) ? `run:${s.runId}` : id;
}

/** The exclusion reason of a dev-trial run: flag reason > `dev_trial`. */
export function exclusionReason(d: StudyDecision, flag?: FlowFlag): ExclusionReason {
  if (d.source !== 'flag') return 'dev_trial';
  const r = flag?.reason ?? (d.flag as FlowFlag | undefined)?.reason;
  return isExclusionReason(r) ? r : 'dev_trial';
}

class Tally {
  readonly ids = new Set<string>();
  readonly runIds: string[] = [];
  add(s: Session): void { this.ids.add(participantKey(s)); this.runIds.push(s.runId); }
  box(key: FlowBoxKey, label: string): FlowBox { return { key, label, participants: this.ids.size, runs: this.runIds.length, runIds: this.runIds }; }
}

const memo = new WeakMap<FlowInput, { flags: unknown; surveys: unknown; out: FlowCounts }>();

/**
 * The flow chart counts. One pass over the sessions passing the global filters (study and dev trials alike).
 * Memoized on (input, flags, surveys) identity: getAnalysis returns the same Analysis for the same dataset + filters.
 */
export function flowCounts(input: FlowInput, flags?: ReadonlyMap<string, FlowFlag>, surveys?: FlowSurveys | null): FlowCounts {
  const hit = memo.get(input);
  if (hit && hit.flags === flags && hit.surveys === surveys) return hit.out;
  const out = compute(input, flags, surveys ?? null);
  memo.set(input, { flags, surveys, out });
  return out;
}

function compute(input: FlowInput, flags: ReadonlyMap<string, FlowFlag> | undefined, surveys: FlowSurveys | null): FlowCounts {
  const kept = input.filters.dev;
  const sessions = applyFilters(input.allSessions, input.filters);

  const enrolled = new Tally(), notStarted = new Tally(), started = new Tally();
  /** Per participant: has a started study run; the highest-priority reason of its started dev-trial runs. */
  const people = new Map<string, { study: boolean; reason: ExclusionReason | null }>();
  const excludedRuns = new Map<ExclusionReason, { runIds: string[]; rule: Map<DevTrialReason, number> }>(
    EXCLUSION_REASONS.map((r) => [r, { runIds: [], rule: new Map() }]),
  );
  const startedRuns: { s: Session; study: boolean }[] = [];

  for (const s of sessions) {
    enrolled.add(s);
    if (!s.sceneVisits.length) { notStarted.add(s); continue; }
    started.add(s);
    const d = input.study(s.runId);
    const key = participantKey(s);
    const p = people.get(key) ?? { study: false, reason: null };
    people.set(key, p);
    startedRuns.push({ s, study: d.included });
    if (d.included) { p.study = true; continue; }
    const reason = exclusionReason(d, flags?.get(s.runId));
    const ex = excludedRuns.get(reason) as { runIds: string[]; rule: Map<DevTrialReason, number> };
    ex.runIds.push(s.runId);
    if (reason === 'dev_trial') for (const r of d.reasons) if (r !== 'flagged') ex.rule.set(r, (ex.rule.get(r) ?? 0) + 1);
    if (!p.reason || PRIORITY[reason] > PRIORITY[p.reason]) p.reason = reason;
  }

  // A participant counts as not started only when none of their runs started.
  for (const id of started.ids) notStarted.ids.delete(id);

  const excludedIds = new Map<ExclusionReason, number>(EXCLUSION_REASONS.map((r) => [r, 0]));
  for (const p of people.values()) if (!p.study && p.reason) excludedIds.set(p.reason, (excludedIds.get(p.reason) ?? 0) + 1);
  const excluded: ExcludedBox[] = EXCLUSION_REASONS.map((reason) => {
    const ex = excludedRuns.get(reason) as { runIds: string[]; rule: Map<DevTrialReason, number> };
    return {
      key: `excluded_${reason}`, label: `Excluded: ${EXCLUSION_LABELS[reason]}`, reason,
      participants: excludedIds.get(reason) ?? 0, runs: ex.runIds.length, runIds: ex.runIds,
      ruleReasons: REASON_ORDER.flatMap((r) => (ex.rule.get(r) ? [{ reason: r, runs: ex.rule.get(r) as number }] : [])),
    };
  });
  const excludedTotal = kept
    ? { participants: 0, runs: 0 }
    : { participants: excluded.reduce((n, b) => n + b.participants, 0), runs: excluded.reduce((n, b) => n + b.runs, 0) };

  const included = new Tally();
  const completed = STUDY_MODULES.map(() => new Tally());
  const analyzed = STUDY_MODULES.map(() => new Tally());
  for (const { s, study } of startedRuns) {
    if (!study && !kept) continue;
    included.add(s);
    STUDY_MODULES.forEach((m, i) => {
      const mv = s.modules[m];
      if (mv?.state === 'completed') completed[i].add(s);
      if (isPaired(mv)) analyzed[i].add(s);
    });
  }
  // With dev trials not kept, a participant with both study and dev-trial runs is included (only via the study runs).

  let surveysOnly: FlowCounts['surveysOnly'] = null;
  if (surveys) {
    const known = new Set(input.allSessions.map(participantKey));
    const ids = [...new Set(surveys.ids.map(normalizeParticipantId))].filter((id) => !PLACEHOLDER.has(id) && !known.has(id)).sort();
    surveysOnly = { key: 'surveys_only', label: 'Surveys only (no run)', participants: ids.length, runs: 0, runIds: [], ids };
    for (const id of ids) enrolled.ids.add(id);
  }

  return {
    kept, surveysLoaded: surveys !== null,
    enrolled: enrolled.box('enrolled', 'Enrolled'),
    notStarted: notStarted.box('not_started', 'No scene visit'),
    started: started.box('started', 'Started'),
    excluded, excludedTotal,
    included: included.box('included', kept ? 'Included (with dev trials)' : 'Included'),
    completed: STUDY_MODULES.map((m, i) => completed[i].box(`completed_${m}`, `Completed ${m}`)),
    analyzed: STUDY_MODULES.map((m, i) => analyzed[i].box(`analyzed_${m}`, `Analyzed ${m}`)),
    surveysOnly,
  };
}

/** Every box by key (for the Sessions click-through). */
export function flowBox(f: FlowCounts, key: string): FlowBox | undefined {
  const all: FlowBox[] = [f.enrolled, f.notStarted, f.started, ...f.excluded, f.included, ...f.completed, ...f.analyzed];
  if (f.surveysOnly) all.push(f.surveysOnly);
  return all.find((b) => b.key === key);
}

/** Flat rows for the table view and the CSV: one per box. */
export interface FlowRow { box: string; stage: string; participants: number; runs: number; note: string }
export function flowRows(f: FlowCounts, ruleLabel: (r: DevTrialReason) => string = (r) => r): FlowRow[] {
  const keptNote = f.kept ? 'kept (Show dev trials is on)' : '';
  return [
    { box: f.enrolled.label, stage: 'enrolment', participants: f.enrolled.participants, runs: f.enrolled.runs, note: f.surveysLoaded ? 'runs ∪ survey IDs' : 'run IDs' },
    { box: f.notStarted.label, stage: 'enrolment', participants: f.notStarted.participants, runs: f.notStarted.runs, note: 'no scene row' },
    { box: f.started.label, stage: 'enrolment', participants: f.started.participants, runs: f.started.runs, note: '≥ 1 scene visit' },
    ...f.excluded.map((b) => ({
      box: b.label, stage: 'exclusion', participants: b.participants, runs: b.runs,
      note: [keptNote, b.ruleReasons.map((r) => `${ruleLabel(r.reason)} ${r.runs}`).join(', ')].filter(Boolean).join('; '),
    })),
    { box: f.included.label, stage: 'allocation', participants: f.included.participants, runs: f.included.runs, note: f.kept ? 'Started (dev trials kept)' : 'Started − Excluded' },
    ...f.completed.map((b) => ({ box: b.label, stage: 'follow-up', participants: b.participants, runs: b.runs, note: 'module state completed' })),
    ...f.analyzed.map((b) => ({ box: b.label, stage: 'analysis', participants: b.participants, runs: b.runs, note: 'paired pre + post' })),
    ...(f.surveysOnly ? [{ box: f.surveysOnly.label, stage: 'side note', participants: f.surveysOnly.participants, runs: 0, note: 'survey ID with no run' }] : []),
  ];
}
