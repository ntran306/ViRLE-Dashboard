// Aggregates over an already-filtered Session[] (PLAN.md §4.1, §5a.8). Pure: no React, no Firebase.
import { moduleDef, trackedScenes } from './config.ts';
import { ANSWER_PICK, pickAnswers, type AnswerPick } from './normalize.ts';
import { pairQuestions, type QuestionMeta } from './pairs.ts';
import type { AnswerRec, M4Branch, ModuleId, ModulesConfig, ModuleVisit, Phase, Session } from './types.ts';
import { MODULE_IDS, STUDY_MODULES } from './types.ts';

// ---- Output shapes ---------------------------------------------------------------------------------------------

export interface Dist { n: number; min: number; p25: number; median: number; p75: number; max: number; mean: number }
export interface OverviewStats {
  sessions: number; completed: number; quitEarly: number; inProgress: number; stale: number;
  durationSec: Dist | null; sessionsPerDay: { day: string; n: number }[];   // day = local YYYY-MM-DD
  funnel: { module: ModuleId; started: number; completed: number }[];      // M0..M4
}
export interface ModuleSummary {
  module: ModuleId; started: number; completed: number; completionPct: number | null;
  activeSec: Dist | null;                                   // completed module visits
  /** DEV_TASKS B6: mean pre, mean post, Δ and gain use only the paired set P (≥ 1 graded pre AND ≥ 1 graded post). */
  prePct: Dist | null; postPct: Dist | null;                // over P, so both have n = pairedN
  pairedN: number; meanDeltaPct: number | null;             // |P|; mean post − pre over P
  meanGain: number | null;                                  // mean normalized gain over P, without pre = 100 %
  gainN: number;                                            // sessions in that mean: pairedN − gainLeftOut
  gainLeftOut: number;                                      // sessions in P with pre = 100 % (no gain possible)
  replaySessionsPct: number | null;
  dropOff: { lastScene: string; n: number }[];             // state 'left' only (not moved_on), grouped by lastScene
  movedOn: number;                                          // module visits in state 'moved_on' (B5)
  branches: { branch: M4Branch; n: number }[];              // M4 only (B3): sessions per branch picked; else []
  scenes: SceneSummary[]; questions: QuestionSummary[]; tasks: TaskSummary[]; metrics: MetricSummary[];
}
export interface SceneSummary {
  scene: string; required: boolean; optional: boolean;
  /** A recordOnly scene (schemaVersion 3): has rows, never counts for completion. */
  recordOnly: boolean;
  visits: number; sessions: number;
  completedVisits: number;
  completedSessions: number;                                // sessions with ≥ 1 completed visit
  completionPct: number | null;                             // completedSessions / sessions
  durationSec: Dist | null;                                 // completed visits
  replaySessionsPct: number | null; entryCounts: Record<string, number>;
}
/** One option people picked. `key` (answerKey) identifies it: two placements that share a code are two options. */
export interface ChoiceCount {
  key: string; choice: string; choiceText?: string; n: number;
  /** true / false when every graded answer agrees; null when ungraded, or `mixed`. */
  correct: boolean | null;
  /** The same answer was marked right in some runs and wrong in others (the answer key changed between builds). */
  mixed?: true;
}
export interface QuestionSummary {
  questionId: string; module: ModuleId; phase: Phase; questionText?: string; n: number; graded: boolean;
  correctPct: number | null; meanAttempts: number;
  choices: ChoiceCount[];
  topWrongChoice?: { key: string; choice: string; choiceText?: string; n: number };
  pctMultiAttempt: number;
}
export interface TaskSummary { taskId: string; n: number; successPct: number | null; durationSec: Dist | null }
export interface MetricSummary {
  key: string; n: number;
  numeric?: Dist; categorical?: { value: string; n: number }[];   // categorical when any value is non-numeric
}
export interface QuestionPairSummary {
  module: ModuleId; pairKey: string; preId: string; postId: string;
  prePct: number | null; postPct: number | null; deltaPts: number | null;   // postPct − prePct
  nPre: number; nPost: number;
}
export interface ItemStats {
  questionId: string; module: ModuleId; phase: Phase; n: number;
  difficultyPct: number;            // % correct
  discrimination: number | null;    // point-biserial vs rest-score (same module+phase, item excluded)
}
export interface WeeklyAccuracy { questionId: string; week: string; n: number; correctPct: number | null }  // week "2026-W49"
export interface Percentile { value: number; p25: number; median: number; p75: number; percentile: number } // 0–100

// ---- Small statistics --------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function quantileSorted(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Linear-interpolated quantile (q 0–1), as in dist(); undefined for no values. */
export function quantile(values: readonly number[], q: number): number | undefined {
  return values.length ? quantileSorted([...values].sort((a, b) => a - b), q) : undefined;
}

/** Five-number summary + mean (linear-interpolated quantiles); null for no values. Non-finite values are ignored. */
export function dist(values: readonly number[]): Dist | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  return {
    n: v.length, min: v[0], p25: quantileSorted(v, 0.25), median: quantileSorted(v, 0.5),
    p75: quantileSorted(v, 0.75), max: v[v.length - 1], mean: v.reduce((s, x) => s + x, 0) / v.length,
  };
}

const mean = (v: readonly number[]): number | null => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);
const pct = (part: number, whole: number): number | null => (whole > 0 ? (100 * part) / whole : null);

/** Pearson correlation; null when either side has zero variance or n < 2. */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length;
  if (n < 2 || y.length !== n) return null;
  const mx = x.reduce((s, a) => s + a, 0) / n;
  const my = y.reduce((s, a) => s + a, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy);
}

/** Local calendar day "YYYY-MM-DD". */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** ISO-8601 week of the local calendar day, "2026-W49". */
export function isoWeek(ms: number): string {
  const d = new Date(ms);
  const day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (new Date(day).getUTCDay() + 6) % 7;            // Mon = 0
  const thursday = day + (3 - dow) * DAY_MS;
  const year = new Date(thursday).getUTCFullYear();
  const week = 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / DAY_MS / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** isoWeek memoized per 15-minute bucket (every UTC offset is a multiple of 15 min, so local midnight is a bucket edge). */
function weekMemo(): (ms: number) => string {
  const cache = new Map<number, string>();
  return (ms) => {
    const k = Math.floor(ms / 900_000);
    let w = cache.get(k);
    if (w === undefined) cache.set(k, (w = isoWeek(ms)));
    return w;
  };
}

/** Returns a ranker over `values`: percentile = mid-rank, 100·(#below + ½·#equal)/n. null when no values. */
export function makePercentile(values: readonly number[]): (value: number) => Percentile | null {
  const sorted = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const lowerBound = (x: number, strict: boolean): number => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? sorted[mid] < x : sorted[mid] <= x) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  if (sorted.length === 0) return () => null;
  const p25 = quantileSorted(sorted, 0.25), median = quantileSorted(sorted, 0.5), p75 = quantileSorted(sorted, 0.75);
  return (value) => {
    const below = lowerBound(value, true);
    const equal = lowerBound(value, false) - below;
    return { value, p25, median, p75, percentile: (100 * (below + equal / 2)) / sorted.length };
  };
}

export function percentileOf(value: number, values: readonly number[]): Percentile | null {
  return makePercentile(values)(value);
}

const moduleRank = (m: ModuleId): number => MODULE_IDS.indexOf(m);
const phaseRank = (p: Phase): number => (p === 'pre' ? 0 : p === 'in_module' ? 1 : 2);
const natural = new Intl.Collator('en', { numeric: true }).compare;   // one collator: localeCompare(…, opts) builds one per call

function countBy<T>(items: readonly T[], key: (t: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) { const k = key(it); m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}

// ---- Overview ----------------------------------------------------------------------------------------------------

export function overviewStats(sessions: readonly Session[]): OverviewStats {
  const by = countBy(sessions, (s) => s.status);
  const perDay = countBy(sessions, (s) => localDay(s.startedMs));
  return {
    sessions: sessions.length,
    completed: by.get('completed') ?? 0,
    quitEarly: by.get('quit_early') ?? 0,
    inProgress: by.get('in_progress') ?? 0,
    stale: by.get('stale') ?? 0,
    durationSec: dist(sessions.flatMap((s) => (s.durationSec !== undefined ? [s.durationSec] : []))),
    sessionsPerDay: [...perDay].map(([day, n]) => ({ day, n })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
    funnel: STUDY_MODULES.map((m) => ({
      module: m,
      started: sessions.filter((s) => s.modules[m]).length,
      completed: sessions.filter((s) => s.modules[m]?.completed).length,
    })),
  };
}

/** The paired set P of a module visit (B6): ≥ 1 graded pre answer AND ≥ 1 graded post answer (first attempts). */
export const isPaired = (mv: ModuleVisit | undefined): mv is ModuleVisit & { pre: { pct: number }; post: { pct: number } } =>
  mv?.pre?.pct != null && mv.post?.pct != null;

/** Mean normalized gain g over module visits that have one (all modules, or one); pre = 100 % has none. */
export function meanGain(sessions: readonly Session[], module?: ModuleId): number | null {
  const g: number[] = [];
  for (const s of sessions) for (const mv of Object.values(s.modules)) {
    if (mv && (!module || mv.module === module) && mv.gain !== null) g.push(mv.gain);
  }
  return mean(g);
}

// ---- Questions ---------------------------------------------------------------------------------------------------

// Sessions are immutable once normalized, so the per-session answer pick is cached by object identity.
const answerCache = new WeakMap<Session, Map<string, AnswerRec[]>>();

/** Per session, one answer per question (§4.2 step 7), optionally only one module's. */
export function sessionAnswers(s: Session, module?: ModuleId, pick: AnswerPick = ANSWER_PICK): AnswerRec[] {
  const key = `${module ?? '*'}|${pick}`;
  let bySession = answerCache.get(s);
  if (!bySession) answerCache.set(s, (bySession = new Map()));
  let out = bySession.get(key);
  if (!out) {
    const all = s.sceneVisits.flatMap((v) => (module && v.module !== module ? [] : v.answers));
    bySession.set(key, (out = [...pickAnswers(all, pick).values()]));
  }
  return out;
}

const PLACEMENT = /^\S+ on \S+$/;

/**
 * What was answered. Sensor questions reuse one code for different placements ("emg+imu" is both the right and the
 * swapped one), so an answer whose text is all "X on Y" parts is identified by those parts, whatever their order.
 * Every other answer is identified by its code, so rewording an option doesn't split it.
 */
export function answerKey(a: { choice: string; choiceText?: string }): string {
  const parts = a.choiceText?.split(', ') ?? [];
  return parts.length > 0 && parts.every((p) => PLACEMENT.test(p)) ? parts.sort().join(', ') : a.choice;
}

export function questionSummaries(sessions: readonly Session[], module?: ModuleId, pick: AnswerPick = ANSWER_PICK): QuestionSummary[] {
  const byQ = new Map<string, AnswerRec[]>();
  for (const s of sessions) for (const a of sessionAnswers(s, module, pick)) {
    const list = byQ.get(a.questionId);
    if (list) list.push(a); else byQ.set(a.questionId, [a]);
  }
  const out: QuestionSummary[] = [];
  for (const [questionId, list] of byQ) {
    const graded = list.filter((a) => a.graded);
    const choiceMap = new Map<string, { choice: string; choiceText?: string; n: number; sawTrue: boolean; sawFalse: boolean }>();
    for (const a of list) {
      const key = answerKey(a);
      let c = choiceMap.get(key);
      if (!c) choiceMap.set(key, (c = { choice: a.choice, n: 0, sawTrue: false, sawFalse: false }));
      c.n++;
      if (!c.choiceText && a.choiceText) c.choiceText = key === a.choice ? a.choiceText : key;
      if (a.graded && a.correct === true) c.sawTrue = true;
      if (a.graded && a.correct === false) c.sawFalse = true;
    }
    const choices = [...choiceMap]
      .map(([key, c]): ChoiceCount => ({
        key, choice: c.choice, ...(c.choiceText ? { choiceText: c.choiceText } : {}), n: c.n,
        correct: c.sawTrue === c.sawFalse ? null : c.sawTrue,
        ...(c.sawTrue && c.sawFalse ? { mixed: true } : {}),
      }))
      .sort((a, b) => b.n - a.n || natural(a.key, b.key));
    const topWrong = choices.find((c) => c.correct === false);
    const text = list.find((a) => a.questionText)?.questionText;
    out.push({
      questionId, module: list[0].module, phase: list[0].phase,
      ...(text ? { questionText: text } : {}),
      n: list.length,
      graded: graded.length > 0,
      correctPct: pct(graded.filter((a) => a.correct === true).length, graded.length),
      meanAttempts: mean(list.map((a) => a.attempts)) ?? 0,
      choices,
      ...(topWrong ? { topWrongChoice: { key: topWrong.key, choice: topWrong.choice, ...(topWrong.choiceText ? { choiceText: topWrong.choiceText } : {}), n: topWrong.n } } : {}),
      pctMultiAttempt: pct(list.filter((a) => a.attempts > 1).length, list.length) ?? 0,
    });
  }
  return out.sort((a, b) => moduleRank(a.module) - moduleRank(b.module) || phaseRank(a.phase) - phaseRank(b.phase) || natural(a.questionId, b.questionId));
}

/** V10 pre/post item pairs. Pass `questions` when already computed to save a pass. */
export function questionPairSummaries(sessions: readonly Session[], config: ModulesConfig, questions?: QuestionSummary[]): QuestionPairSummary[] {
  const qs = questions ?? questionSummaries(sessions);
  const byId = new Map(qs.map((q) => [q.questionId, q]));
  const metas: QuestionMeta[] = qs.map((q) => ({ questionId: q.questionId, module: q.module, phase: q.phase }));
  return pairQuestions(metas, config).pairs.map((p) => {
    const pre = byId.get(p.preId), post = byId.get(p.postId);
    const prePct = pre?.correctPct ?? null, postPct = post?.correctPct ?? null;
    return {
      ...p, prePct, postPct,
      deltaPts: prePct !== null && postPct !== null ? postPct - prePct : null,
      nPre: pre?.n ?? 0, nPost: post?.n ?? 0,
    };
  });
}

/** Item analysis (V13): difficulty and point-biserial discrimination per graded question. */
export function itemStats(sessions: readonly Session[], config: ModulesConfig, pick: AnswerPick = ANSWER_PICK): ItemStats[] {
  // group (module|phase) → session → questionId → 0/1
  const groups = new Map<string, { module: ModuleId; phase: Phase; rows: Map<string, number>[] }>();
  for (const s of sessions) {
    const local = new Map<string, Map<string, number>>();
    for (const a of sessionAnswers(s, undefined, pick)) {
      if (!a.graded) continue;
      const gk = `${a.module}|${a.phase}`;
      if (!groups.has(gk)) groups.set(gk, { module: a.module, phase: a.phase, rows: [] });
      let row = local.get(gk);
      if (!row) local.set(gk, (row = new Map()));
      row.set(a.questionId, a.correct === true ? 1 : 0);
    }
    for (const [gk, row] of local) groups.get(gk)?.rows.push(row);
  }
  const out: ItemStats[] = [];
  for (const g of groups.values()) {
    const items = new Set<string>();
    for (const r of g.rows) for (const q of r.keys()) items.add(q);
    for (const q of items) {
      const x: number[] = [], rest: number[] = [];
      for (const r of g.rows) {
        const xi = r.get(q);
        if (xi === undefined) continue;
        let sum = 0;
        for (const [k, val] of r) if (k !== q) sum += val;
        x.push(xi); rest.push(sum);
      }
      out.push({
        questionId: q, module: g.module, phase: g.phase, n: x.length,
        difficultyPct: (100 * x.reduce((s, v) => s + v, 0)) / x.length,
        discrimination: x.length < config.itemAnalysisMinN ? null : pearson(x, rest),
      });
    }
  }
  return out.sort((a, b) => moduleRank(a.module) - moduleRank(b.module) || phaseRank(a.phase) - phaseRank(b.phase) || natural(a.questionId, b.questionId));
}

/** % correct per question per ISO week of the answer time (local). Ungraded questions get correctPct null. */
export function weeklyAccuracy(sessions: readonly Session[], pick: AnswerPick = ANSWER_PICK): WeeklyAccuracy[] {
  const cells = new Map<string, { questionId: string; week: string; n: number; graded: number; correct: number }>();
  const weekOf = weekMemo();
  for (const s of sessions) for (const a of sessionAnswers(s, undefined, pick)) {
    const week = weekOf(a.utcMs);
    const k = `${a.questionId}\u0000${week}`;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = { questionId: a.questionId, week, n: 0, graded: 0, correct: 0 }));
    c.n++;
    if (a.graded) { c.graded++; if (a.correct === true) c.correct++; }
  }
  return [...cells.values()]
    .map((c) => ({ questionId: c.questionId, week: c.week, n: c.n, correctPct: pct(c.correct, c.graded) }))
    .sort((a, b) => natural(a.questionId, b.questionId) || (a.week < b.week ? -1 : a.week > b.week ? 1 : 0));
}

// ---- Module summary ----------------------------------------------------------------------------------------------

export function moduleSummary(sessions: readonly Session[], module: ModuleId, config: ModulesConfig, pick: AnswerPick = ANSWER_PICK): ModuleSummary {
  const mvs: ModuleVisit[] = sessions.flatMap((s) => { const mv = s.modules[module]; return mv ? [mv] : []; });
  const completed = mvs.filter((m) => m.completed);
  const paired = mvs.filter(isPaired);
  const gains = paired.flatMap((m) => (m.gain !== null ? [m.gain] : []));
  const visits = mvs.flatMap((m) => m.scenes);

  // Scenes: tracked config scenes in config order, then scenes not in the config (by name).
  const def = moduleDef(config, module);
  const known = def ? trackedScenes(def) : [];
  const extra = [...new Set(visits.map((v) => v.scene))].filter((s) => !known.includes(s)).sort(natural);
  const scenes: SceneSummary[] = [...known, ...extra].map((scene) => {
    const vs = visits.filter((v) => v.scene === scene);
    const runs = new Set(vs.map((v) => v.runId));
    const completedVs = vs.filter((v) => v.status === 'completed');
    const completedRuns = new Set(completedVs.map((v) => v.runId)).size;
    const replayRuns = new Set(vs.filter((v) => v.sceneAttempt > 1).map((v) => v.runId)).size;
    const optional = def?.optional.includes(scene) ?? false;
    return {
      scene, required: def ? known.includes(scene) && !optional && !def.recordOnly.includes(scene) : false, optional,
      recordOnly: def?.recordOnly.includes(scene) ?? false,
      visits: vs.length, sessions: runs.size,
      completedVisits: completedVs.length, completedSessions: completedRuns,
      completionPct: pct(completedRuns, runs.size),
      durationSec: dist(completedVs.flatMap((v) => (v.durationSec !== undefined ? [v.durationSec] : []))),
      replaySessionsPct: pct(replayRuns, runs.size),
      entryCounts: Object.fromEntries(countBy(vs, (v) => v.entry)),
    };
  });

  const tasksById = new Map<string, { n: number; succ: number; known: number; dur: number[] }>();
  for (const t of visits.flatMap((v) => v.tasks)) {
    let e = tasksById.get(t.taskId);
    if (!e) tasksById.set(t.taskId, (e = { n: 0, succ: 0, known: 0, dur: [] }));
    e.n++;
    if (t.success !== null) { e.known++; if (t.success) e.succ++; }
    e.dur.push(t.durationSec);
  }
  const tasks: TaskSummary[] = [...tasksById]
    .map(([taskId, e]) => ({ taskId, n: e.n, successPct: pct(e.succ, e.known), durationSec: dist(e.dur) }))
    .sort((a, b) => natural(a.taskId, b.taskId));

  const metricsByKey = new Map<string, unknown[]>();
  for (const m of visits.flatMap((v) => v.metrics)) {
    const list = metricsByKey.get(m.key);
    if (list) list.push(m.value); else metricsByKey.set(m.key, [m.value]);
  }
  const metrics: MetricSummary[] = [...metricsByKey]
    .map(([key, values]): MetricSummary => {
      const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (nums.length === values.length) {
        const d = dist(nums);
        return d ? { key, n: values.length, numeric: d } : { key, n: values.length };
      }
      const counts = countBy(values, (v) => (typeof v === 'string' ? v : JSON.stringify(v) ?? 'undefined'));
      return { key, n: values.length, categorical: [...counts].map(([value, n]) => ({ value, n })).sort((a, b) => b.n - a.n || natural(a.value, b.value)) };
    })
    .sort((a, b) => natural(a.key, b.key));

  const dropOff = [...countBy(mvs.filter((m) => m.state === 'left'), (m) => m.lastScene)]
    .map(([lastScene, n]) => ({ lastScene, n }))
    .sort((a, b) => b.n - a.n || natural(a.lastScene, b.lastScene));

  return {
    module,
    started: mvs.length,
    completed: completed.length,
    completionPct: pct(completed.length, mvs.length),
    activeSec: dist(completed.map((m) => m.activeSec)),
    prePct: dist(paired.map((m) => m.pre.pct)),
    postPct: dist(paired.map((m) => m.post.pct)),
    pairedN: paired.length,
    meanDeltaPct: mean(paired.map((m) => m.post.pct - m.pre.pct)),
    meanGain: mean(gains),
    gainN: gains.length,
    gainLeftOut: paired.length - gains.length,
    replaySessionsPct: pct(mvs.filter((m) => m.replays > 0).length, mvs.length),
    dropOff,
    movedOn: mvs.filter((m) => m.state === 'moved_on').length,
    branches: module === 'M4' ? m4Branches(sessions) : [],
    scenes,
    questions: questionSummaries(sessions, module, pick),
    tasks,
    metrics,
  };
}

/** Sessions per M4 branch (B3), every branch listed (n may be 0), over sessions that reached M4. */
export function m4Branches(sessions: readonly Session[]): { branch: M4Branch; n: number }[] {
  const order: M4Branch[] = ['social', 'ethical', 'both', 'none'];
  const by = countBy(sessions.filter((s) => s.modules.M4 && s.m4Branch), (s) => s.m4Branch ?? 'none');
  return order.map((branch) => ({ branch, n: by.get(branch) ?? 0 }));
}

// ---- Everything at once ------------------------------------------------------------------------------------------

export interface AllAggregates {
  overview: OverviewStats;
  modules: ModuleSummary[];                 // M0..M4
  questions: QuestionSummary[];
  pairs: QuestionPairSummary[];
  items: ItemStats[];
  weekly: WeeklyAccuracy[];
  durationPercentile: Map<string, Percentile | null>;   // runId → session duration vs the filtered sessions
}

export function aggregateAll(sessions: readonly Session[], config: ModulesConfig, pick: AnswerPick = ANSWER_PICK): AllAggregates {
  const questions = questionSummaries(sessions, undefined, pick);
  const rank = makePercentile(sessions.flatMap((s) => (s.durationSec !== undefined ? [s.durationSec] : [])));
  return {
    overview: overviewStats(sessions),
    modules: STUDY_MODULES.map((m) => moduleSummary(sessions, m, config, pick)),
    questions,
    pairs: questionPairSummaries(sessions, config, questions),
    items: itemStats(sessions, config, pick),
    weekly: weeklyAccuracy(sessions, pick),
    durationPercentile: new Map(sessions.map((s) => [s.runId, s.durationSec !== undefined ? rank(s.durationSec) : null])),
  };
}
