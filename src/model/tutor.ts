// How the AI tutor was used (PLAN §16.1), from the tutor_* events of schemaVersion 3 runs. Pure: no React, no Firebase.
// The headsets never upload question or answer text, so nothing here can hold any.
//
//   tutor_question  one per exchange, written at its end   {n, heldMs, voiceWaitMs, spokenMs, endedBy, mode, concept,
//                                                           trigger, status, citations, latencyMs?, requestId?,
//                                                           answerKind?, shown?}
//   tutor_rating    {n, item confidence, value 1-7}; older builds: {n, item helpful|clear, value yes|no}
//                   (kept as they are, never converted)      tutor_hint {taskId, concept, level 1-3}
//   tutor_link      {available}, on change only; with `intro` elia|card it is not a change of the connection but says, once
//                   per participant, that they were shown how to ask
import { localDay, quantile } from './aggregate.ts';
import type { EventRec } from './events.ts';
import type { Session } from './types.ts';
import { costSummary, parseUsage, questionCost, reasonOf, type CostSummary, type TutorUsage } from './tutorCost.ts';

const MODES = ['voice', 'typed', 'help'] as const;
const STATUSES = ['ok', 'insufficient_evidence', 'private_input', 'busy', 'error', 'timeout'] as const;
/** skipped = the learner had the answer and stopped the voice: answered, not abandoned. */
const ENDINGS = ['finished', 'skipped', 'scene_change', 'cancelled', 'timeout', 'error'] as const;
/** A value no build is known to send reads "other". */
export type TutorMode = (typeof MODES)[number] | 'other';
export type TutorStatus = (typeof STATUSES)[number] | 'other';
export type TutorEnding = (typeof ENDINGS)[number] | 'other';
/** What the learner got: an answer, the last answer in simpler words, or a marker over the real object (no AI used). */
const ANSWER_KINDS = ['answer', 'simpler', 'locate'] as const;
export type TutorAnswerKind = (typeof ANSWER_KINDS)[number] | 'other';
/** Shown how to ask: Elia said it, or only a card did. */
export type TutorIntro = 'elia' | 'card' | 'other';
export type YesNo = 'yes' | 'no';
export const CONFIDENCE_MAX = 7;
/** This confidence or less is a low rating. Tunable. */
export const CONFIDENCE_LOW = 3;

export interface TutorQuestion {
  runId: string; sceneRow?: string; module?: string; scene?: string;
  /** Counts per app run; undefined when the event has no usable number. */
  n?: number;
  /** Event seq: unique in the run, and the order things happened in. */
  seq: number;
  /** When the exchange ended, epoch ms. */
  tMs?: number;
  mode: TutorMode; concept: string; trigger: string; status: TutorStatus; endedBy: TutorEnding;
  citations: number;
  heldMs?: number; voiceWaitMs?: number; spokenMs?: number; latencyMs?: number;
  /** 32 lowercase hex: the link to the answer text on the lab laptop. Anything else is dropped. */
  requestId?: string;
  /** Absent on older builds (always an answer), and when no reply came back. */
  answerKind?: TutorAnswerKind;
  /** Id of the object that got the marker; absent when none appeared. */
  shown?: string;
  /** App build that asked. */
  build?: string;
  helpful?: YesNo; clear?: YesNo;
  /** "How confident are you that this answer is correct?", 1 (not at all) to 7 (completely). Absent = unrated, never 0. */
  confidence?: number;
  /** Tokens used, for the cost estimate; absent on older builds and when no reply came back. */
  usage?: TutorUsage;
}
/** "Show me where": a marker and a fixed sentence, so no AI, no sources and no rating. */
export const isLocate = (q: Pick<TutorQuestion, 'answerKind'>): boolean => q.answerKind === 'locate';
/** The headset asks for a confidence rating only after an answer the learner asked for. */
export const isRatable = (q: TutorQuestion): boolean => q.status === 'ok' && reasonOf(q) === 'asked' && !isLocate(q);

export interface TutorHint { runId: string; module?: string; scene?: string; level: 1 | 2 | 3 }

/** The tutor events of one run. */
export interface RunTutor {
  runId: string;
  questions: TutorQuestion[];
  hints: TutorHint[];
  /** Ratings with no question of that number, whose question was asked in another scene row, or a confidence outside 1–7. */
  unmatchedRatings: number;
  /** tutor_* events of any kind in the run. */
  eventCount: number;
  /** Absent = not recorded, which is not "not shown": an older build, another session of the person has it, or it was lost offline. */
  intro?: TutorIntro;
}

export interface TutorSummary {
  /** Module, or module/scene. */
  key: string; module?: string; scene?: string;
  questions: number;
  /** status ok. */
  answered: number;
  /** insufficient_evidence | private_input: the tutor declined on purpose. Not a failure. */
  refused: number;
  /** busy | error | timeout, among the exchanges in `failureDenominator`. */
  failed: number;
  /** Status ok, but the learner stopped the voice before its end. Part of `answered`. */
  skipped: number;
  /** Ended by finished | skipped | timeout | error, i.e. not abandoned. */
  failureDenominator: number;
  /** failed / failureDenominator, 0–1; undefined when nothing ran to its end. */
  failureRate?: number;
  /** Ended by cancelled | scene_change, any status: the learner moved on. Not a failure. */
  abandoned: number;
  /** Status or ending this dashboard doesn't know. */
  unknown: number;
  /** Over latencyMs > 0 only. */
  latencyAvgMs?: number; latencyMedianMs?: number; latencyP90Ms?: number;
  /** Answered with at least one source / answered, 0–100. "Show me where" has no sources by design: left out. */
  citedPct?: number;
  helpfulYes: number; helpfulNo: number; helpfulUnrated: number;
  clearYes: number; clearNo: number; clearUnrated: number;
  /** yes / (yes + no), 0–100; undefined when nobody rated. */
  helpfulPct?: number; clearPct?: number;
  /** How many questions got each confidence, 1 to 7. */
  confidenceCounts: number[];
  confidenceRated: number;
  /** Answers the learner asked for, without a confidence rating. Hints the tutor gave by itself are never rated. */
  confidenceUnrated: number;
  /** Median of the ratings; undefined when nobody rated. */
  confidenceMedian?: number;
  hintsByLevel: [number, number, number];
  /** Σ heldMs + voiceWaitMs + spokenMs. */
  tutorTimeMs: number;
  cost: CostSummary;
}

const oneOf = <T extends string>(known: readonly T[], v: unknown): T | 'other' => (known as readonly unknown[]).includes(v) ? (v as T) : 'other';
/** Closed vocabularies of at most 64 characters: longer text is cut, so no sentence can slip through. */
const word = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 64) : '');
const ms = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined);
/** Drops undefined values, so rows compare and serialize cleanly. */
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const isTutorEvent = (e: Pick<EventRec, 'event'>): boolean => e.event.startsWith('tutor_');

/** One run's tutor events → its questions (in order, ratings joined on) and hints. Other events are ignored. */
export function parseTutor(runId: string, events: readonly EventRec[]): RunTutor {
  const mine = events.filter(isTutorEvent);
  const questions: TutorQuestion[] = [];
  const byN = new Map<number, TutorQuestion>();
  const hints: TutorHint[] = [];
  let intro: TutorIntro | undefined;
  for (const e of mine) {
    const d = e.data;
    if (e.event === 'tutor_question') {
      const q = compact<TutorQuestion>({
        runId, sceneRow: e.sceneRow, module: e.module, scene: e.scene, n: int(d.n), seq: e.seq, tMs: e.headsetMs ?? e.serverMs,
        mode: oneOf(MODES, d.mode), concept: word(d.concept), trigger: word(d.trigger), status: oneOf(STATUSES, d.status), endedBy: oneOf(ENDINGS, d.endedBy),
        citations: int(d.citations) ?? 0, heldMs: ms(d.heldMs), voiceWaitMs: ms(d.voiceWaitMs), spokenMs: ms(d.spokenMs), latencyMs: ms(d.latencyMs),
        requestId: typeof d.requestId === 'string' && /^[0-9a-f]{32}$/.test(d.requestId) ? d.requestId : undefined,
        answerKind: typeof d.answerKind === 'string' ? oneOf(ANSWER_KINDS, d.answerKind) : undefined,
        shown: typeof d.shown === 'string' && /^[a-z0-9_]{1,40}$/.test(d.shown) ? d.shown : undefined,
        build: e.build,
        usage: parseUsage(d),
      });
      questions.push(q);
      if (q.n !== undefined && !byN.has(q.n)) byN.set(q.n, q);
    } else if (e.event === 'tutor_hint' && (d.level === 1 || d.level === 2 || d.level === 3)) {
      hints.push(compact<TutorHint>({ runId, module: e.module, scene: e.scene, level: d.level }));
    } else if (e.event === 'tutor_link' && typeof d.intro === 'string') {
      intro ??= oneOf(['elia', 'card'] as const, d.intro);
    }
  }
  let unmatchedRatings = 0;
  for (const e of mine) {
    if (e.event !== 'tutor_rating') continue;
    const { n, item, value } = e.data;
    const q = typeof n === 'number' ? byN.get(n) : undefined;
    if (!q || q.sceneRow !== e.sceneRow) { unmatchedRatings++; continue; }
    // The first rating of an item stands.
    if (item === 'confidence') {
      if (isConfidence(value)) q.confidence ??= value; else unmatchedRatings++;
    }
    if ((item === 'helpful' || item === 'clear') && (value === 'yes' || value === 'no')) q[item] ??= value;
  }
  return { runId, questions, hints, unmatchedRatings, eventCount: mine.length, ...(intro ? { intro } : {}) };
}

const isConfidence = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= CONFIDENCE_MAX;
const isFailure = (s: TutorStatus): boolean => s === 'busy' || s === 'error' || s === 'timeout';
export const isAbandoned = (q: Pick<TutorQuestion, 'endedBy'>): boolean => q.endedBy === 'cancelled' || q.endedBy === 'scene_change';
/** An abandoned exchange has no status when it ended before any reply, so "other" is expected there. */
const isUnknown = (q: TutorQuestion): boolean => q.endedBy === 'other' || (q.status === 'other' && !isAbandoned(q));
export const tutorTimeMs = (q: TutorQuestion): number => (q.heldMs ?? 0) + (q.voiceWaitMs ?? 0) + (q.spokenMs ?? 0);
export const isLowRated = (q: TutorQuestion): boolean => q.helpful === 'no' || q.clear === 'no' || (q.confidence !== undefined && q.confidence <= CONFIDENCE_LOW);

/** Which rating questions these questions were asked: the pages show only those, and confidence when nobody rated yet. */
export function ratingKinds(questions: readonly Pick<TutorQuestion, 'helpful' | 'clear' | 'confidence'>[]): { confidence: boolean; yesNo: boolean } {
  const yesNo = questions.some((q) => q.helpful !== undefined || q.clear !== undefined);
  return { confidence: !yesNo || questions.some((q) => q.confidence !== undefined), yesNo };
}

const pct = (part: number, whole: number): number | undefined => (whole ? (100 * part) / whole : undefined);

export function summarizeTutor(where: Pick<TutorSummary, 'key' | 'module' | 'scene'>, questions: readonly TutorQuestion[], hints: readonly TutorHint[]): TutorSummary {
  const count = (f: (q: TutorQuestion) => boolean): number => questions.reduce((n, q) => n + (f(q) ? 1 : 0), 0);
  const ended = questions.filter((q) => q.endedBy === 'finished' || q.endedBy === 'skipped' || q.endedBy === 'timeout' || q.endedBy === 'error');
  const failed = ended.filter((q) => isFailure(q.status)).length;
  const answered = count((q) => q.status === 'ok');
  const latency = questions.flatMap((q) => (q.latencyMs ? [q.latencyMs] : []));
  const [helpfulYes, helpfulNo] = [count((q) => q.helpful === 'yes'), count((q) => q.helpful === 'no')];
  const [clearYes, clearNo] = [count((q) => q.clear === 'yes'), count((q) => q.clear === 'no')];
  const confidence = questions.flatMap((q) => (q.confidence === undefined ? [] : [q.confidence]));
  const level = (l: number): number => hints.filter((h) => h.level === l).length;
  return compact<TutorSummary>({
    ...where,
    questions: questions.length, answered,
    refused: count((q) => q.status === 'insufficient_evidence' || q.status === 'private_input'),
    failed, failureDenominator: ended.length, failureRate: ended.length ? failed / ended.length : undefined,
    skipped: count((q) => q.status === 'ok' && q.endedBy === 'skipped'),
    abandoned: count(isAbandoned), unknown: count(isUnknown),
    latencyAvgMs: latency.length ? latency.reduce((s, x) => s + x, 0) / latency.length : undefined,
    latencyMedianMs: quantile(latency, 0.5), latencyP90Ms: quantile(latency, 0.9),
    citedPct: pct(count((q) => q.status === 'ok' && !isLocate(q) && q.citations > 0), count((q) => q.status === 'ok' && !isLocate(q))),
    helpfulYes, helpfulNo, helpfulUnrated: count((q) => !isLocate(q) && q.helpful === undefined), helpfulPct: pct(helpfulYes, helpfulYes + helpfulNo),
    clearYes, clearNo, clearUnrated: count((q) => !isLocate(q) && q.clear === undefined), clearPct: pct(clearYes, clearYes + clearNo),
    confidenceCounts: Array.from({ length: CONFIDENCE_MAX }, (_, i) => confidence.filter((c) => c === i + 1).length),
    confidenceRated: confidence.length, confidenceUnrated: count((q) => isRatable(q) && q.confidence === undefined), confidenceMedian: quantile(confidence, 0.5),
    hintsByLevel: [level(1), level(2), level(3)],
    tutorTimeMs: questions.reduce((s, q) => s + tutorTimeMs(q), 0),
    cost: costSummary(questions),
  });
}

/** One summary per module, or per scene, that has a question or a hint; in key order. */
export function summarizeTutorBy(by: 'module' | 'scene', questions: readonly TutorQuestion[], hints: readonly TutorHint[]): TutorSummary[] {
  const groups = new Map<string, { module?: string; scene?: string; questions: TutorQuestion[]; hints: TutorHint[] }>();
  const groupOf = (x: { module?: string; scene?: string }) => {
    const key = by === 'module' ? x.module ?? 'unknown' : `${x.module ?? 'unknown'}/${x.scene ?? 'unknown'}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { module: x.module, ...(by === 'scene' ? { scene: x.scene } : {}), questions: [], hints: [] }));
    return g;
  };
  for (const q of questions) groupOf(q).questions.push(q);
  for (const h of hints) groupOf(h).hints.push(h);
  return [...groups].map(([key, g]) => summarizeTutor({ key, module: g.module, scene: g.scene }, g.questions, g.hints))
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}

export interface AskedFor {
  /** answer, simpler, locate, then "other" if a build sends something new. */
  rows: { kind: TutorAnswerKind; n: number; /** Of these, how many got a marker. */ shown: number }[];
  total: number;
  /** Part of the "answer" row: the build didn't say what kind it was. */
  noKind: number;
  /** Not in the rows: nothing came back, so nobody knows what kind it would have been. */
  noReply: number;
}
const hasReply = (q: TutorQuestion): boolean => q.status === 'ok' || q.status === 'insufficient_evidence' || q.status === 'private_input';
/** A reply without a kind is an answer: older builds knew nothing else. Undefined without a reply. */
export const answerKindOf = (q: TutorQuestion): TutorAnswerKind | undefined => q.answerKind ?? (hasReply(q) ? 'answer' : undefined);

/** What learners asked for. Hints the tutor gave by itself are not asked for: left out. */
export function askedFor(questions: readonly TutorQuestion[]): AskedFor {
  const out: AskedFor = { rows: [...ANSWER_KINDS].map((kind) => ({ kind, n: 0, shown: 0 })), total: 0, noKind: 0, noReply: 0 };
  for (const q of questions) {
    if (reasonOf(q) !== 'asked') continue;
    const kind = answerKindOf(q);
    if (!kind) { out.noReply++; continue; }
    let row = out.rows.find((r) => r.kind === kind);
    if (!row) out.rows.push((row = { kind, n: 0, shown: 0 }));
    row.n++; out.total++;
    if (q.shown) row.shown++;
    if (!q.answerKind) out.noKind++;
  }
  return out;
}

/** Participants shown how to ask, and those of them who then never asked anything (a cancelled try counts as asking). */
export interface IntroSummary { people: number; byElia: number; neverAsked: number }
export function introSummary(runs: readonly { participantId: string; run: RunTutor }[]): IntroSummary {
  const people = new Map<string, { intro?: TutorIntro; asked: boolean }>();
  for (const { participantId, run } of runs) {
    const p = people.get(participantId) ?? { asked: false };
    people.set(participantId, { intro: p.intro ?? run.intro, asked: p.asked || run.questions.some((q) => reasonOf(q) === 'asked') });
  }
  const shown = [...people.values()].filter((p) => p.intro);
  return { people: shown.length, byElia: shown.filter((p) => p.intro === 'elia').length, neverAsked: shown.filter((p) => !p.asked).length };
}

/** One app build: when the tutor speaks up by itself changes between builds, so their hints and costs are not alike. */
export interface TutorBuild { build: string; firstMs: number; sessions: number; asked: number; automatic: number; hints: number; cost: CostSummary }
/** One row per build, the oldest first session on top. */
export function tutorByBuild(runs: readonly { build: string; startedMs: number; questions: readonly TutorQuestion[]; hints: readonly TutorHint[] }[]): TutorBuild[] {
  const groups = new Map<string, (typeof runs)[number][]>();
  for (const r of runs) groups.set(r.build, [...(groups.get(r.build) ?? []), r]);
  return [...groups].map(([build, rs]): TutorBuild => {
    const questions = rs.flatMap((r) => r.questions);
    const count = (reason: string) => questions.filter((q) => reasonOf(q) === reason).length;
    return { build, firstMs: Math.min(...rs.map((r) => r.startedMs)), sessions: rs.length, asked: count('asked'), automatic: count('automatic'), hints: rs.reduce((n, r) => n + r.hints.length, 0), cost: costSummary(questions) };
  }).sort((a, b) => a.firstMs - b.firstMs);
}

/** The tutor's part of one scene visit (session page), beside the visit's own length. */
export interface VisitTutor { seq: number | null; scene: string; module: string; durationSec?: number; summary: TutorSummary }

/** One row per scene visit with tutor questions; `seq` null = questions whose scene row isn't in the data. */
export function tutorByVisit(session: Pick<Session, 'sceneVisits'>, run: RunTutor): VisitTutor[] {
  const rows = session.sceneVisits.flatMap((v): VisitTutor[] => {
    const questions = run.questions.filter((q) => q.sceneRow === `${v.groupKey}/${v.sceneVisitId}`);
    return questions.length
      ? [{ seq: v.seq, scene: v.scene, module: v.module, durationSec: v.durationSec, summary: summarizeTutor({ key: v.sceneVisitId }, questions, []) }] : [];
  });
  const known = new Set(session.sceneVisits.map((v) => `${v.groupKey}/${v.sceneVisitId}`));
  const rest = run.questions.filter((q) => q.sceneRow === undefined || !known.has(q.sceneRow));
  for (const s of summarizeTutorBy('scene', rest, [])) rows.push({ seq: null, scene: s.scene ?? 'unknown', module: s.module ?? 'unknown', summary: s });
  return rows;
}

export interface TutorChecks {
  /** Runs with tutor events although the run row doesn't say the assistant was on. */
  unflaggedRuns: string[];
  unknownValues: number;
  unmatchedRatings: number;
  /** Token counts that can't be right, and models without a price: no cost for those questions. */
  badCounts: number;
  unpriced: string[];
}

/** Data checks over every run whose events this tab has loaded. */
export function tutorChecks(runs: Iterable<RunTutor>, assistantOn: (runId: string) => boolean): TutorChecks {
  const out: TutorChecks = { unflaggedRuns: [], unknownValues: 0, unmatchedRatings: 0, badCounts: 0, unpriced: [] };
  const unpriced = new Set<string>();
  for (const r of runs) {
    if (r.eventCount && !assistantOn(r.runId)) out.unflaggedRuns.push(r.runId);
    out.unknownValues += r.questions.filter(isUnknown).length;
    out.unmatchedRatings += r.unmatchedRatings;
    for (const q of r.questions) {
      const { state } = questionCost(q);
      if (state === 'bad_counts') out.badCounts++;
      if (state === 'no_price') unpriced.add(q.usage?.model || 'no model name');
    }
  }
  out.unpriced = [...unpriced].sort();
  return out;
}

/** Only these runs can hold tutor events. A missing `llmAssistant` (older builds) means no tutor. */
export const hasTutor = (s: Pick<Session, 'schemaVersion' | 'llmAssistant'>): boolean => (s.schemaVersion ?? 0) >= 3 && s.llmAssistant === true;

/** For the wording of an empty Insights page only: is there any tutor session at all, and how many are dev trials? */
export function tutorPresence(every: readonly Pick<Session, 'runId' | 'schemaVersion' | 'llmAssistant'>[], isStudy: (runId: string) => boolean): { exists: boolean; devTrials: number } {
  const tutor = every.filter(hasTutor);
  return { exists: tutor.length > 0, devTrials: tutor.filter((s) => !isStudy(s.runId)).length };
}

/** Without a date filter the Insights page covers this many days (each run is a separate read of about 75 kB). */
export const TUTOR_DAYS = 30;
/** The runs the Insights page reads: tutor runs among `sessions` (already filtered), the last TUTOR_DAYS days unless a date is set. */
export function tutorScope<T extends Pick<Session, 'schemaVersion' | 'llmAssistant' | 'startedMs'>>(sessions: readonly T[], dated: boolean, nowMs: number): T[] {
  const from = localDay(nowMs - (TUTOR_DAYS - 1) * 86_400_000);
  return sessions.filter((s) => hasTutor(s) && (dated || localDay(s.startedMs) >= from));
}

/** Still writing events: no end yet and a heartbeat in the last 5 minutes. */
export const TUTOR_LIVE_MS = 5 * 60_000;
export const isTutorLive = (s: Pick<Session, 'endedMs' | 'lastHeartbeatMs'>, nowMs: number): boolean =>
  s.endedMs === undefined && s.lastHeartbeatMs !== undefined && nowMs - s.lastHeartbeatMs < TUTOR_LIVE_MS;
