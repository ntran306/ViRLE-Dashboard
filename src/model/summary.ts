// The aggregate summary viewers see (DEV_TASKS D5): what "Publish summary for viewers" writes to
// dashboard/summary/latest (+ write-once history) as one JSON string. Pure: no React, no Firebase.
//
// Viewers have NO read on virle/ (database.rules.json), so this record is all they ever get. It holds only
// aggregates of the study sessions with no other filters (the Overview's default view):
//   - totals: sessions, participants, completed sessions, median session length, mean pre / post (paired visits);
//   - per module: started, completed, completion %, median active time, mean pre / post (+ 95 % CI), Δ, learning gain;
//   - the participant flow chart counts (V26), without the run IDs behind each box;
//   - % correct per graded question;
//   - the first and last day with a session (YYYY-MM-DD, nothing finer).
// No run ID, participant ID, email or time finer than a day is ever copied in (summary.test.ts checks every key and
// every string). The writer (src/data/summary.ts) adds by / atMs / dashboardVersion / rulesVersion around it.
//
// Small-n suppression: every cell carries the n it is computed from (the dashboard's existing small-n rule):
//
// | cell                                   | n                                   |
// |----------------------------------------|-------------------------------------|
// | a count (sessions, participants, box)  | the count itself                    |
// | module completed / completion %        | sessions that started the module    |
// | a mean, median or %                    | the values it is computed over      |
// | totals mean pre / post                 | paired visits, and hidden when fewer than smallN people |
// |                                        | have a paired visit (one person has up to 5)             |
// | flow box runs                          | the box's participants              |
//
// | n                 | cell                                                     |
// |-------------------|----------------------------------------------------------|
// | 0                 | { value: null (or 0 for a count), n: 0, suppressed: false } |
// | 1 … smallN − 1    | { value: null, n: null, suppressed: true }               |
// | ≥ smallN          | { value, n, suppressed: false }                          |
//
// Secondary suppression: when exactly one exclusion reason is suppressed, the next smallest non-zero one is too, so it
// can't be worked out from the excluded total. Other differences (e.g. Started − Included) are not protected beyond
// that; the counts are of people, never of who.
import { isPaired, localDay } from './aggregate.ts';
import { moduleLabel } from './config.ts';
import { flowCounts, participantKey, type ExclusionReason, type FlowBox, type FlowFlag, type FlowInput } from './flow.ts';
import { reasonLabel, type DevTrialReason } from './studyFilter.ts';
import { questionLabel } from './visuals.ts';
import { kpis, pairedModuleMeans } from './visuals.ts';
import { aggregateAll } from './aggregate.ts';
import type { ModuleId, ModulesConfig, Phase, Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export const SUMMARY_SCHEMA = 1;
/** Max characters of the JSON string (the rules allow ≤ 200,000). */
export const SUMMARY_JSON_MAX = 200_000;
const LABEL_MAX = 200;

export interface Cell { value: number | null; n: number | null; suppressed: boolean }
/** A mean with its 95 % CI (lo / hi only when n ≥ 10, as on the Overview). */
export interface MeanCell extends Cell { lo: number | null; hi: number | null }

export interface SummaryModule {
  module: Exclude<ModuleId, 'unlisted'>;
  name: string;
  started: Cell;
  completed: Cell;
  completionPct: Cell;
  medianActiveMin: Cell;
  /** Over the paired set (≥ 1 graded pre AND post answer), so pre and post share one n. */
  prePct: MeanCell;
  postPct: MeanCell;
  deltaPts: Cell;
  meanGain: Cell;
}

export interface SummaryFlowBox { key: string; label: string; participants: Cell; runs: Cell }
export interface SummaryExcludedBox extends SummaryFlowBox {
  reason: ExclusionReason;
  ruleReasons: { reason: DevTrialReason; label: string; runs: Cell }[];
}
export interface SummaryFlow {
  enrolled: SummaryFlowBox;
  notStarted: SummaryFlowBox;
  started: SummaryFlowBox;
  excluded: SummaryExcludedBox[];
  excludedTotal: { participants: Cell; runs: Cell };
  included: SummaryFlowBox;
  completed: SummaryFlowBox[];
  analyzed: SummaryFlowBox[];
}

export interface SummaryQuestion { questionId: string; module: Exclude<ModuleId, 'unlisted'>; phase: Phase; label: string; correctPct: Cell }

export interface SummaryBody {
  schema: typeof SUMMARY_SCHEMA;
  /** What the numbers cover. */
  population: string;
  smallN: number;
  /** Local days (YYYY-MM-DD) of the first and the last session started; null with no sessions. */
  firstDay: string | null;
  lastDay: string | null;
  totals: {
    sessions: Cell;
    participants: Cell;
    completedSessions: Cell;
    completedPct: Cell;
    medianSessionMin: Cell;
    meanPrePct: Cell;
    meanPostPct: Cell;
  };
  modules: SummaryModule[];
  flow: SummaryFlow;
  questions: SummaryQuestion[];
}

/** What buildSummary reads: an Analysis fits as it is (use the unfiltered study view, DEFAULT_VIEW). */
export interface SummaryInput extends FlowInput {
  /** The sessions the Overview shows: study only, filters applied. */
  sessions: readonly Session[];
}

// ---- Cells -------------------------------------------------------------------------------------------------------

const round = (v: number | null | undefined, digits: number): number | null => {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** `value` computed over `n` items, suppressed when 0 < n < smallN. */
export function cell(value: number | null | undefined, n: number, smallN: number, digits = 1): Cell {
  if (n > 0 && n < smallN) return { value: null, n: null, suppressed: true };
  return { value: round(value, digits), n, suppressed: false };
}

/** A count: its own n. */
const count = (c: number, smallN: number): Cell => cell(c, c, smallN, 0);

const SUPPRESSED: Cell = { value: null, n: null, suppressed: true };

// ---- Build -------------------------------------------------------------------------------------------------------

/**
 * The summary of `input` (pass the unfiltered study view: getAnalysis(dataset, DEFAULT_VIEW, …)). `flags` are the
 * dashboardFlags/ records, only for the exclusion reasons of the flow chart (as on the Overview).
 */
export function buildSummary(input: SummaryInput, config: ModulesConfig, flags?: ReadonlyMap<string, FlowFlag>): SummaryBody {
  const smallN = config.smallN;
  const sessions = input.sessions;
  const all = aggregateAll(sessions, config);
  const k = kpis(sessions);
  const paired = new Map(pairedModuleMeans(sessions).map((r) => [r.module, r]));
  const days = sessions.map((s) => localDay(s.startedMs)).sort();
  const participants = new Set(sessions.map(participantKey)).size;
  // Totals mean pre / post pool up to 5 paired visits per person, so the visit count alone can pass smallN with
  // only one or two people behind it: also require smallN people with a paired visit.
  const pairedPeople = new Set(sessions.filter((s) => Object.values(s.modules).some(isPaired)).map(participantKey)).size;
  const pairedTotal = (value: number | null): Cell =>
    pairedPeople > 0 && pairedPeople < smallN ? SUPPRESSED : cell(value, k.pairedN, smallN);

  const modules: SummaryModule[] = STUDY_MODULES.map((m) => {
    const ms = all.modules.find((x) => x.module === m);
    const p = paired.get(m);
    const started = ms?.started ?? 0;
    const pairedN = ms?.pairedN ?? 0;
    const meanCell = (mc: { mean: number; lo: number | null; hi: number | null } | undefined): MeanCell => {
      const c = cell(mc?.mean, pairedN, smallN);
      return { ...c, lo: c.suppressed ? null : round(mc?.lo, 1), hi: c.suppressed ? null : round(mc?.hi, 1) };
    };
    return {
      module: m,
      name: moduleLabel(config, m),
      started: count(started, smallN),
      completed: cell(ms?.completed ?? 0, started, smallN, 0),
      completionPct: cell(ms?.completionPct, started, smallN),
      medianActiveMin: cell(ms?.activeSec ? ms.activeSec.median / 60 : null, ms?.activeSec?.n ?? 0, smallN),
      prePct: meanCell(p?.pre),
      postPct: meanCell(p?.post),
      deltaPts: cell(p?.deltaPts, pairedN, smallN),
      meanGain: cell(ms?.meanGain, ms?.gainN ?? 0, smallN, 3),
    };
  });

  // Flow chart: never the surveys (their side box lists participant IDs) and never the runIds behind a box.
  const f = flowCounts({ allSessions: input.allSessions, filters: input.filters, study: input.study }, flags, null);
  const box = (b: FlowBox): SummaryFlowBox => {
    const people = count(b.participants, smallN);
    return { key: b.key, label: b.label, participants: people, runs: people.suppressed ? SUPPRESSED : cell(b.runs, b.participants, smallN, 0) };
  };
  const excluded: SummaryExcludedBox[] = f.excluded.map((b) => ({
    ...box(b),
    reason: b.reason,
    // The low-number rule's label names the threshold participant ("below User11"): use a generic one.
    ruleReasons: b.ruleReasons.map((r) => ({
      reason: r.reason, label: r.reason === 'low_participant_number' ? 'participant number below the study range' : reasonLabel(r.reason, config.studyFilter), runs: count(r.runs, smallN),
    })),
  }));
  // Secondary suppression within the exclusion reasons.
  const suppressed = excluded.filter((b) => b.participants.suppressed);
  if (suppressed.length === 1) {
    const next = excluded
      .filter((b) => !b.participants.suppressed && (b.participants.value ?? 0) > 0)
      .sort((a, b) => (a.participants.value ?? 0) - (b.participants.value ?? 0))[0];
    if (next) {
      next.participants = SUPPRESSED;
      next.runs = SUPPRESSED;
      next.ruleReasons = next.ruleReasons.map((r) => ({ ...r, runs: SUPPRESSED }));
    }
  }
  const totalPeople = count(f.excludedTotal.participants, smallN);

  const questions: SummaryQuestion[] = all.questions
    .filter((q): q is typeof q & { module: Exclude<ModuleId, 'unlisted'> } => q.graded && q.module !== 'unlisted')
    .map((q) => ({
      questionId: q.questionId, module: q.module, phase: q.phase,
      label: questionLabel(q, config).slice(0, LABEL_MAX),
      correctPct: cell(q.correctPct, q.n, smallN),
    }));

  return {
    schema: SUMMARY_SCHEMA,
    population: input.filters.dev ? 'study sessions and dev trials' : 'study sessions',
    smallN,
    firstDay: days[0] ?? null,
    lastDay: days[days.length - 1] ?? null,
    totals: {
      sessions: count(k.sessions, smallN),
      participants: count(participants, smallN),
      completedSessions: cell(k.completed, k.sessions, smallN, 0),
      completedPct: cell(k.completedPct, k.sessions, smallN),
      medianSessionMin: cell(k.medianMin, k.durationN, smallN),
      meanPrePct: pairedTotal(k.meanPrePct),
      meanPostPct: pairedTotal(k.meanPostPct),
    },
    modules,
    flow: {
      enrolled: box(f.enrolled),
      notStarted: box(f.notStarted),
      started: box(f.started),
      excluded,
      excludedTotal: { participants: totalPeople, runs: totalPeople.suppressed ? SUPPRESSED : cell(f.excludedTotal.runs, f.excludedTotal.participants, smallN, 0) },
      included: box(f.included),
      completed: f.completed.map(box),
      analyzed: f.analyzed.map(box),
    },
    questions,
  };
}

/** The JSON string stored in the record. Throws past SUMMARY_JSON_MAX characters (the rules would refuse it). */
export function summaryJson(body: SummaryBody): string {
  const json = JSON.stringify(body);
  if (json.length > SUMMARY_JSON_MAX) {
    throw new Error(`The summary has ${json.length.toLocaleString('en-US')} characters; the limit is ${SUMMARY_JSON_MAX.toLocaleString('en-US')}.`);
  }
  return json;
}

// ---- Read back ---------------------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Parses a stored summary JSON; null when it is not a schema-1 summary. */
export function parseSummaryJson(json: unknown): SummaryBody | null {
  if (typeof json !== 'string') return null;
  let v: unknown;
  try { v = JSON.parse(json); } catch { return null; }
  if (!isObj(v) || v.schema !== SUMMARY_SCHEMA || !isObj(v.totals) || !Array.isArray(v.modules) || !isObj(v.flow) || !Array.isArray(v.questions)) return null;
  return v as unknown as SummaryBody;
}
