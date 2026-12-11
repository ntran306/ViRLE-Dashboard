// Chart-ready rows for the v1 visuals (PLAN.md §5a) that the aggregates in aggregate.ts don't already give.
// Pure: no React, no Firebase. Every function takes sessions that are already filtered (§4.3).
import { dist, isoWeek, localDay, sessionAnswers, type Dist, type QuestionSummary } from './aggregate.ts';
import { defaultConfig, moduleDef, requiredScenes, trackedScenes } from './config.ts';
import { moduleReached } from './statusOverride.ts';
import type { ModuleId, ModulesConfig, ModuleState, OverrideMark, Phase, Session, SessionStatus } from './types.ts';
import { STUDY_MODULES } from './types.ts';

const DAY_MS = 86_400_000;
const natural = new Intl.Collator('en', { numeric: true }).compare;
const mean = (v: readonly number[]): number | null => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : null);
const pct = (part: number, whole: number): number | null => (whole > 0 ? (100 * part) / whole : null);

// ---- V1 KPI strip ------------------------------------------------------------------------------------------------

export interface Kpis {
  sessions: number;
  completed: number; completedPct: number | null;
  durationN: number; medianMin: number | null;
  preN: number; meanPrePct: number | null;      // over module visits (all modules) with a pre score
  postN: number; meanPostPct: number | null;
  gainN: number; meanGain: number | null;       // normalized gain g over module visits that have one
}

export function kpis(sessions: readonly Session[]): Kpis {
  const pre: number[] = [], post: number[] = [], gain: number[] = [], dur: number[] = [];
  let completed = 0;
  for (const s of sessions) {
    if (s.status === 'completed') completed++;
    if (s.durationSec !== undefined) dur.push(s.durationSec / 60);
    for (const mv of Object.values(s.modules)) {
      if (!mv) continue;
      if (mv.pre?.pct != null) pre.push(mv.pre.pct);
      if (mv.post?.pct != null) post.push(mv.post.pct);
      if (mv.gain !== null) gain.push(mv.gain);
    }
  }
  return {
    sessions: sessions.length,
    completed, completedPct: pct(completed, sessions.length),
    durationN: dur.length, medianMin: dist(dur)?.median ?? null,
    preN: pre.length, meanPrePct: mean(pre),
    postN: post.length, meanPostPct: mean(post),
    gainN: gain.length, meanGain: mean(gain),
  };
}

/** The `count` ISO weeks ending at the week of `endMs`, oldest first ("2026-W49"). */
export function weeksEnding(endMs: number, count: number): string[] {
  const out: string[] = [];
  for (let k = count - 1; k >= 0; k--) out.push(isoWeek(endMs - k * 7 * DAY_MS));
  return out;
}

/** KPIs per ISO week of session start, for the last `count` weeks up to the newest session (V1 sparklines). */
export function weeklyKpis(sessions: readonly Session[], count = 8): { week: string; kpis: Kpis }[] {
  if (sessions.length === 0) return [];
  const newest = Math.max(...sessions.map((s) => s.startedMs));
  const byWeek = new Map<string, Session[]>();
  for (const s of sessions) {
    const w = isoWeek(s.startedMs);
    const list = byWeek.get(w);
    if (list) list.push(s); else byWeek.set(w, [s]);
  }
  return weeksEnding(newest, count).map((week) => ({ week, kpis: kpis(byWeek.get(week) ?? []) }));
}

// ---- V3 sessions per day × status ---------------------------------------------------------------------------------

/** Stack order bottom → top. Chosen so no two adjacent status colours fail the CVD / normal-vision checks. */
export const DAY_STATUS_ORDER: readonly SessionStatus[] = ['completed', 'stale', 'in_progress', 'quit_early', 'unknown'];

/** `byHand`: how many of the n have their status set by hand (status override). */
export interface DayStatusRow { day: string; status: SessionStatus; n: number; dayTotal: number; byHand: number }

/** One row per (local start day, status) with n > 0, days ascending, statuses in DAY_STATUS_ORDER. */
export function sessionsPerDayByStatus(sessions: readonly Session[]): DayStatusRow[] {
  const days = new Map<string, Map<SessionStatus, number>>();
  const byHand = new Map<string, number>();
  for (const s of sessions) {
    const d = localDay(s.startedMs);
    let m = days.get(d);
    if (!m) days.set(d, (m = new Map()));
    m.set(s.status, (m.get(s.status) ?? 0) + 1);
    if (s.override?.statusOriginal !== undefined) byHand.set(`${d}|${s.status}`, (byHand.get(`${d}|${s.status}`) ?? 0) + 1);
  }
  const out: DayStatusRow[] = [];
  for (const day of [...days.keys()].sort()) {
    const m = days.get(day) ?? new Map<SessionStatus, number>();
    const dayTotal = [...m.values()].reduce((a, b) => a + b, 0);
    for (const status of DAY_STATUS_ORDER) {
      const n = m.get(status) ?? 0;
      if (n > 0) out.push({ day, status, n, dayTotal, byHand: byHand.get(`${day}|${status}`) ?? 0 });
    }
  }
  return out;
}

// ---- V4 pre → post by module (paired sessions only) -------------------------------------------------------------

/** Two-sided 95 % Student t critical value for `df` degrees of freedom. */
export function t975(df: number): number {
  const table = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
    2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
  if (df < 1) return Number.NaN;
  if (df <= 30) return table[Math.floor(df) - 1];
  if (df <= 60) return 2.042 - ((df - 30) * (2.042 - 2.0)) / 30;
  if (df <= 120) return 2.0 - ((df - 60) * (2.0 - 1.98)) / 60;
  return 1.96;
}

export interface MeanCi { mean: number; lo: number | null; hi: number | null }   // lo/hi only when n ≥ ciMinN

export function meanCi(values: readonly number[], ciMinN = 10): MeanCi | null {
  const m = mean(values);
  if (m === null) return null;
  const n = values.length;
  if (n < ciMinN || n < 2) return { mean: m, lo: null, hi: null };
  const sd = Math.sqrt(values.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1));
  const half = (t975(n - 1) * sd) / Math.sqrt(n);
  return { mean: m, lo: m - half, hi: m + half };
}

export interface PairedModuleRow { module: ModuleId; pairedN: number; pre: MeanCi; post: MeanCi; deltaPts: number }

/** Per study module with ≥ 1 paired session (pre and post both scored): mean pre % and post % over those sessions. */
export function pairedModuleMeans(sessions: readonly Session[]): PairedModuleRow[] {
  const out: PairedModuleRow[] = [];
  for (const module of STUDY_MODULES) {
    const pre: number[] = [], post: number[] = [];
    for (const s of sessions) {
      const mv = s.modules[module];
      if (mv?.pre?.pct != null && mv.post?.pct != null) { pre.push(mv.pre.pct); post.push(mv.post.pct); }
    }
    const a = meanCi(pre), b = meanCi(post);
    if (a && b) out.push({ module, pairedN: pre.length, pre: a, post: b, deltaPts: b.mean - a.mean });
  }
  return out;
}

// ---- V6 session matrix -------------------------------------------------------------------------------------------

export interface MatrixCell {
  runId: string; participantId: string; startedMs: number; module: ModuleId; state: ModuleState;
  activeMin: number | null; prePct: number | null; postPct: number | null;
  /** Set when the state was set by hand (status override); `stateOriginal` is what the data says. */
  override?: OverrideMark & { stateOriginal: ModuleState };
}

/** One cell per (session, study module), sessions newest first. */
export function sessionMatrix(sessions: readonly Session[]): MatrixCell[] {
  return [...sessions]
    .sort((a, b) => b.startedMs - a.startedMs)
    .flatMap((s) => STUDY_MODULES.map((module): MatrixCell => {
      const mv = s.modules[module];
      return {
        runId: s.runId, participantId: s.participantId, startedMs: s.startedMs, module,
        state: mv?.state ?? 'not_started',
        activeMin: mv ? mv.activeSec / 60 : null,
        prePct: mv?.pre?.pct ?? null, postPct: mv?.post?.pct ?? null,
        ...(mv?.override ? { override: { by: mv.override.by, atMs: mv.override.atMs, ...(mv.override.note ? { note: mv.override.note } : {}), stateOriginal: mv.override.stateOriginal } } : {}),
      };
    }));
}

// ---- V8 / V9 questions ---------------------------------------------------------------------------------------------

export interface AccuracyRow {
  questionId: string; module: ModuleId; phase: Phase; label: string; n: number;
  correctPct: number; smallN: boolean; hard: boolean;     // hard = < 50 % correct
}

/**
 * A readable name for a question id when no text is known: the module prefix goes, the phase token reads as words
 * and underscores become spaces. "m2_pre1_lower_back_sensor" → "Pre 1 · lower back sensor". The raw id stays in the
 * tooltip and the CSV.
 */
export function readableQuestionId(id: string): string {
  const parts = id.replace(/^m\d+[_-]/i, '').split(/[_-]+/).filter(Boolean);
  if (parts.length === 0) return id;
  const phase = /^(pre|post|in(?:module)?)(\d*)$/i.exec(parts[0]);
  if (phase) {
    const word = { pre: 'Pre', post: 'Post' }[phase[1].toLowerCase()] ?? 'In-module';
    const head = phase[2] ? `${word} ${phase[2]}` : word;
    return parts.length > 1 ? `${head} · ${parts.slice(1).join(' ')}` : head;
  }
  const text = parts.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Question label (§4.4): the answers' questionText, else modules.json `questionText`, else a readable form of the id. */
export const questionLabel = (q: { questionId: string; questionText?: string }, config: ModulesConfig = defaultConfig): string =>
  q.questionText ?? config.questionText?.[q.questionId] ?? readableQuestionId(q.questionId);

/**
 * V8 rows: graded questions only. `group`: module order M1…M4 (as given), ascending % correct inside each module;
 * `all`: ascending % correct overall. Small-n rows always go last in their group so they are never ranked first.
 */
export function accuracyRows(questions: readonly QuestionSummary[], smallN: number, order: 'group' | 'all' = 'group'): AccuracyRow[] {
  const rank = (m: ModuleId): number => (order === 'group' ? STUDY_MODULES.indexOf(m as (typeof STUDY_MODULES)[number]) : 0);
  return questions
    .flatMap((q): AccuracyRow[] => (q.graded && q.correctPct !== null
      ? [{ questionId: q.questionId, module: q.module, phase: q.phase, label: questionLabel(q), n: q.n,
           correctPct: q.correctPct, smallN: q.n < smallN, hard: q.correctPct < 50 }]
      : []))
    .sort((a, b) => rank(a.module) - rank(b.module) || Number(a.smallN) - Number(b.smallN)
      || a.correctPct - b.correctPct || natural(a.questionId, b.questionId));
}

export interface ChoiceSegment {
  questionId: string; choice: string; label: string; n: number; pct: number;
  x1: number; x2: number;                                 // cumulative % extent of the segment (0–100)
  correct: boolean | null; topDistractor: boolean; smallN: boolean;
}

/** V9: one 100 % stacked bar, segments ordered by count (desc). */
export function choiceSegments(q: QuestionSummary, smallN: number): ChoiceSegment[] {
  const total = q.choices.reduce((s, c) => s + c.n, 0);
  if (total === 0) return [];
  const top = q.choices.filter((c) => c.correct !== true).sort((a, b) => b.n - a.n)[0];
  let x = 0;
  return [...q.choices].sort((a, b) => b.n - a.n || natural(a.choice, b.choice)).map((c) => {
    const p = (100 * c.n) / total;
    const seg: ChoiceSegment = {
      questionId: q.questionId, choice: c.choice, label: c.choiceText ?? c.choice, n: c.n, pct: p,
      x1: x, x2: x + p, correct: c.correct, topDistractor: q.graded && c === top, smallN: c.n < smallN,
    };
    x += p;
    return seg;
  });
}

/** V10 line class by Δ: ≥ +5 pts up, ≤ −5 pts down, else flat. */
export function deltaClass(deltaPts: number | null): 'up' | 'down' | 'flat' {
  if (deltaPts === null) return 'flat';
  return deltaPts >= 5 ? 'up' : deltaPts <= -5 ? 'down' : 'flat';
}

// ---- V14 paired pre → post per session --------------------------------------------------------------------------

export interface PairedSessionRow { runId: string; participantId: string; prePct: number; postPct: number; gain: number | null }

export function pairedSessions(sessions: readonly Session[], module: ModuleId): PairedSessionRow[] {
  return sessions.flatMap((s) => {
    const mv = s.modules[module];
    return mv?.pre?.pct != null && mv.post?.pct != null
      ? [{ runId: s.runId, participantId: s.participantId, prePct: mv.pre.pct, postPct: mv.post.pct, gain: mv.gain }]
      : [];
  });
}

export interface Bin { x0: number; x1: number; n: number; label: string }

/** Gain histogram: 20 bins of 0.1 on [−1, 1]; g < −1 is counted in the first bin, g = 1 in the last. */
export function gainBins(gains: readonly number[]): Bin[] {
  const bins: Bin[] = Array.from({ length: 20 }, (_, i) => {
    const x0 = Math.round((-1 + i * 0.1) * 10) / 10;
    const x1 = Math.round((x0 + 0.1) * 10) / 10;
    return { x0, x1, n: 0, label: `${x0.toFixed(1)} to ${x1.toFixed(1)}` };
  });
  bins[0].label = `< ${bins[0].x1.toFixed(1)}`;
  for (const g of gains) {
    if (!Number.isFinite(g)) continue;
    const i = Math.min(19, Math.max(0, Math.floor((g + 1) * 10 + 1e-9)));
    bins[i].n++;
  }
  return bins;
}

/** Equal-width histogram (V19 numeric metrics). */
export function histogram(values: readonly number[], count = 10): Bin[] {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length === 0) return [];
  const min = Math.min(...v), max = Math.max(...v);
  if (min === max) return [{ x0: min, x1: max, n: v.length, label: fmtNum(min) }];
  const w = (max - min) / count;
  const bins: Bin[] = Array.from({ length: count }, (_, i) => {
    const x0 = min + i * w, x1 = i === count - 1 ? max : min + (i + 1) * w;
    return { x0, x1, n: 0, label: `${fmtNum(x0)}–${fmtNum(x1)}` };
  });
  for (const x of v) bins[Math.min(count - 1, Math.floor((x - min) / w))].n++;
  return bins;
}

const fmtNum = (x: number): string => (Number.isInteger(x) ? String(x) : x.toFixed(Math.abs(x) < 10 ? 2 : 1));

// ---- V15 scene funnel inside a module ---------------------------------------------------------------------------

export interface SceneFunnelRow {
  label: string;               // scene name, or "any trade" for M1's merged optional scenes
  scenes: string[];            // the config scenes behind the row
  completedSessions: number;   // sessions with ≥ 1 completed visit to any of `scenes`, or the module set completed by hand
  started: number;             // sessions that started the module
  byHand: number;              // of completedSessions, counted only because the module was set completed by hand
}

/**
 * Required scenes in config order; optional scenes merged into one "any trade" row where the first optional one sits.
 * A module set completed by hand (status override, e.g. M4 cut short on purpose) counts as having passed every row;
 * one set to "not started" is left out.
 */
export function sceneFunnel(sessions: readonly Session[], module: ModuleId, config: ModulesConfig): SceneFunnelRow[] {
  const def = moduleDef(config, module);
  if (!def) return [];
  const mvs = sessions.flatMap((s) => { const mv = s.modules[module]; return moduleReached(mv) ? [mv] : []; });
  const required = requiredScenes(def);
  const groups: { label: string; scenes: string[] }[] = [];
  let optionalAdded = false;
  for (const scene of trackedScenes(def)) {
    if (required.includes(scene)) groups.push({ label: scene, scenes: [scene] });
    else if (def.optional.includes(scene) && !optionalAdded) {
      groups.push({ label: 'any trade', scenes: def.optional.filter((o) => !def.untracked.includes(o)) });
      optionalAdded = true;
    }
  }
  return groups.map((g) => {
    const done = mvs.filter((mv) => mv.scenes.some((v) => g.scenes.includes(v.scene) && v.status === 'completed'));
    const byHand = mvs.filter((mv) => mv.override && mv.state === 'completed' && !done.includes(mv)).length;
    return { ...g, started: mvs.length, completedSessions: done.length + byHand, byHand };
  });
}

// ---- V16 time per scene ------------------------------------------------------------------------------------------

export interface BoxStats extends Dist { whiskerLo: number; whiskerHi: number }
export interface SceneTimeRow {
  scene: string; box: BoxStats | null;
  dots: { runId: string; participantId: string; sceneVisitId: string; min: number; outlier: boolean }[];
}

/** Box stats with Tukey whiskers (furthest values within 1.5 IQR). */
export function boxStats(values: readonly number[]): BoxStats | null {
  const d = dist(values);
  if (!d) return null;
  const iqr = d.p75 - d.p25;
  const inside = values.filter((x) => x >= d.p25 - 1.5 * iqr && x <= d.p75 + 1.5 * iqr);
  return { ...d, whiskerLo: Math.min(...inside), whiskerHi: Math.max(...inside) };
}

/** Minutes of completed scene visits, per tracked scene in config order then unknown scenes; scenes with no data dropped. */
export function sceneTimes(sessions: readonly Session[], module: ModuleId, config: ModulesConfig): SceneTimeRow[] {
  const def = moduleDef(config, module);
  const visits = sessions.flatMap((s) => s.modules[module]?.scenes ?? []).filter((v) => v.status === 'completed' && v.durationSec !== undefined);
  const known = def ? trackedScenes(def) : [];
  const extra = [...new Set(visits.map((v) => v.scene))].filter((s) => !known.includes(s)).sort(natural);
  return [...known, ...extra].flatMap((scene) => {
    const vs = visits.filter((v) => v.scene === scene);
    if (vs.length === 0) return [];
    const mins = vs.map((v) => (v.durationSec ?? 0) / 60);
    const box = boxStats(mins);
    return [{
      scene, box,
      dots: vs.map((v, i) => ({
        runId: v.runId, participantId: v.participantId, sceneVisitId: v.sceneVisitId, min: mins[i],
        outlier: box !== null && (mins[i] < box.whiskerLo || mins[i] > box.whiskerHi),
      })),
    }];
  });
}

// ---- V18 tasks ---------------------------------------------------------------------------------------------------

export interface TaskRow { taskId: string; n: number; successN: number; knownN: number; successPct: number | null; minutes: Dist | null }

export function taskRows(sessions: readonly Session[], module: ModuleId): TaskRow[] {
  const by = new Map<string, { n: number; succ: number; known: number; mins: number[] }>();
  for (const s of sessions) for (const v of s.modules[module]?.scenes ?? []) for (const t of v.tasks) {
    let e = by.get(t.taskId);
    if (!e) by.set(t.taskId, (e = { n: 0, succ: 0, known: 0, mins: [] }));
    e.n++;
    if (t.success !== null) { e.known++; if (t.success) e.succ++; }
    e.mins.push(t.durationSec / 60);
  }
  return [...by].map(([taskId, e]) => ({
    taskId, n: e.n, successN: e.succ, knownN: e.known, successPct: pct(e.succ, e.known), minutes: dist(e.mins),
  })).sort((a, b) => natural(a.taskId, b.taskId));
}

// ---- V19 metrics -------------------------------------------------------------------------------------------------

/** The numeric values of metric `key` in one module (V19 histogram). */
export function metricNumbers(sessions: readonly Session[], module: ModuleId, key: string): number[] {
  const out: number[] = [];
  for (const s of sessions) for (const v of s.modules[module]?.scenes ?? []) for (const m of v.metrics) {
    if (m.key === key && typeof m.value === 'number' && Number.isFinite(m.value)) out.push(m.value);
  }
  return out;
}

// ---- V21 timeline ------------------------------------------------------------------------------------------------

export interface TimelineBar {
  sceneVisitId: string; seq: number; module: ModuleId; scene: string; attempt: number; entry: string;
  status: SessionStatus; startMs: number; endMs: number; open: boolean;   // open = no endedMs (in progress / cut off)
  minutes: number | null;
}

/** One bar per scene visit. End = endedMs, else start + durationSec, else lastActivityMs, else start. */
export function timelineBars(session: Session): TimelineBar[] {
  return session.sceneVisits.map((v) => {
    const end = v.endedMs ?? (v.durationSec !== undefined ? v.startedMs + v.durationSec * 1000 : v.lastActivityMs ?? v.startedMs);
    return {
      sceneVisitId: v.sceneVisitId, seq: v.seq, module: v.module, scene: v.scene, attempt: v.sceneAttempt, entry: v.entry,
      status: v.status, startMs: v.startedMs, endMs: Math.max(end, v.startedMs), open: v.endedMs === undefined,
      minutes: v.durationSec !== undefined ? v.durationSec / 60 : v.endedMs !== undefined ? (v.endedMs - v.startedMs) / 60000 : null,
    };
  });
}

// ---- V22 answer grid ---------------------------------------------------------------------------------------------

export interface AnswerGridRow {
  questionId: string; label: string; module: ModuleId; phase: Phase;
  result: 'correct' | 'wrong' | 'ungraded' | 'unanswered';
  choiceLabel?: string; correctLabel?: string;
  cohortPct: number | null; cohortN: number;
}

/**
 * One row per question the cohort or this session has, in cohort order (module, phase, id). Graded cohort questions
 * the session never answered show as `unanswered`; ungraded ones the session didn't answer are left out.
 */
export function answerGrid(session: Session, cohort: readonly QuestionSummary[]): AnswerGridRow[] {
  const mine = new Map(sessionAnswers(session).map((a) => [a.questionId, a]));
  const rows: AnswerGridRow[] = [];
  const seen = new Set<string>();
  const push = (q: { questionId: string; questionText?: string; module: ModuleId; phase: Phase }, c?: QuestionSummary) => {
    seen.add(q.questionId);
    const a = mine.get(q.questionId);
    if (!a && !(c?.graded)) return;
    const correctChoice = c?.choices.find((ch) => ch.correct === true);
    rows.push({
      questionId: q.questionId, label: questionLabel(c ?? q), module: q.module, phase: q.phase,
      result: !a ? 'unanswered' : !a.graded ? 'ungraded' : a.correct === true ? 'correct' : 'wrong',
      ...(a ? { choiceLabel: a.choiceText ?? a.choice } : {}),
      ...(correctChoice ? { correctLabel: correctChoice.choiceText ?? correctChoice.choice } : {}),
      cohortPct: c?.correctPct ?? null, cohortN: c?.n ?? 0,
    });
  };
  for (const c of cohort) push(c, c);
  for (const a of mine.values()) if (!seen.has(a.questionId)) push(a);
  const mRank = (m: ModuleId): number => ['M0', 'M1', 'M2', 'M3', 'M4', 'unlisted'].indexOf(m);
  const pRank = (p: Phase): number => (p === 'pre' ? 0 : p === 'in_module' ? 1 : 2);
  return rows.sort((a, b) => mRank(a.module) - mRank(b.module) || pRank(a.phase) - pRank(b.phase) || natural(a.questionId, b.questionId));
}
