// normalize(raw, config, nowMs): Dataset — PLAN.md §4.2. Pure: no React, no Firebase.
import { moduleDef, requiredScenes } from './config.ts';
import { pairQuestions, type QuestionMeta } from './pairs.ts';
import type {
  AnswerRec, DataWarning, Dataset, EffStatus, Env, MetricRec, ModuleDef, ModuleId, ModulesConfig, ModuleState,
  ModuleVisit, Phase, RawStatus, SceneVisit, Score, Session, TaskRec, WarningCode,
} from './types.ts';
import { MODULE_IDS } from './types.ts';

export type AnswerPick = 'first' | 'last';
/** Which visit's answer counts when a question is answered in more than one visit (Q2). Tunable. */
export const ANSWER_PICK: AnswerPick = 'first';

export interface NormalizeOptions { answerPick?: AnswerPick }

const HOUR_MS = 3_600_000;

// ---------------------------------------------------------------------------------------------------------------
// Defensive coercion

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Firebase turns objects with small integer keys into arrays; treat both as keyed children. */
function children(v: unknown): [string, unknown][] {
  if (Array.isArray(v)) return v.flatMap((x, i): [string, unknown][] => (x === null || x === undefined ? [] : [[String(i), x]]));
  return isObj(v) ? Object.entries(v) : [];
}
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
const triBool = (v: unknown): boolean | null => (v === true ? true : v === false ? false : null);
/** Code-unit order: deterministic and far cheaper than localeCompare. */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isModuleId = (v: string): v is ModuleId => (MODULE_IDS as readonly string[]).includes(v);
const rawStatusOf = (v: unknown): RawStatus => (v === 'completed' || v === 'quit_early' ? v : 'in_progress');
const envOf = (v: unknown): Env | undefined => (v === 'editor' || v === 'device' ? v : undefined);
const phaseOf = (v: unknown): Phase => (v === 'pre' || v === 'post' ? v : 'in_module');
const parseUtc = (v: unknown): number | undefined => {
  const s = str(v);
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : undefined;
};

// ---------------------------------------------------------------------------------------------------------------
// §4.2 step 5 — effective status

/**
 * | rawStatus   | condition                                                         | status      |
 * | completed   | —                                                                 | completed   |
 * | quit_early  | —                                                                 | quit_early  |
 * | in_progress | nowMs − (lastActivityAtMs ?? startedAtMs) ≤ staleAfterHours·3600000 | in_progress |
 * | in_progress | otherwise                                                         | stale       |
 */
export function effectiveStatus(raw: RawStatus, lastActivityMs: number | undefined, startedMs: number, nowMs: number, staleAfterHours: number): EffStatus {
  if (raw !== 'in_progress') return raw;
  return nowMs - (lastActivityMs ?? startedMs) <= staleAfterHours * HOUR_MS ? 'in_progress' : 'stale';
}

// ---------------------------------------------------------------------------------------------------------------
// §4.2 step 6 — module visit state

export interface ModuleStateResult {
  state: ModuleState; completedSource: 'headset' | 'computed' | null;
  requiredMissing: string[]; optionalDone: string[];
}

/**
 * | # | condition (first match wins)                                                          | state       |
 * | 1 | no scene visit with this module                                                       | not_started |
 * | 2 | run.modulesCompleted[M] === true → 'headset'                                          | completed   |
 * | 3 | every required scene has ≥1 completed visit AND (no optional OR ≥1 optional completed) | completed   |
 * | 4 | any visit has status in_progress                                                      | in_progress |
 * | 5 | otherwise                                                                             | left        |
 */
export function moduleState(visits: SceneVisit[], def: ModuleDef | undefined, headsetCompleted: boolean): ModuleStateResult {
  const done = new Set(visits.filter((v) => v.status === 'completed').map((v) => v.scene));
  const requiredMissing = def ? requiredScenes(def).filter((s) => !done.has(s)) : [];
  const optionalDone = def ? def.optional.filter((s) => done.has(s)) : [];
  const base = { requiredMissing, optionalDone };
  if (visits.length === 0) return { state: 'not_started', completedSource: null, ...base };
  if (headsetCompleted) return { state: 'completed', completedSource: 'headset', ...base };
  if (def && requiredMissing.length === 0 && (def.optional.length === 0 || optionalDone.length > 0)) {
    return { state: 'completed', completedSource: 'computed', ...base };
  }
  if (visits.some((v) => v.status === 'in_progress')) return { state: 'in_progress', completedSource: null, ...base };
  return { state: 'left', completedSource: null, ...base };
}

// ---------------------------------------------------------------------------------------------------------------
// §4.2 step 7 — scores

/** One answer per questionId: from the lowest seq ('first') or highest seq ('last'); ties by `order`. */
export function pickAnswers(answers: AnswerRec[], pick: AnswerPick = ANSWER_PICK): Map<string, AnswerRec> {
  const out = new Map<string, AnswerRec>();
  for (const a of answers) {
    const cur = out.get(a.questionId);
    if (!cur) { out.set(a.questionId, a); continue; }
    const earlier = a.seq < cur.seq || (a.seq === cur.seq && a.order < cur.order);
    if (pick === 'first' ? earlier : !earlier) out.set(a.questionId, a);
  }
  return out;
}

/** null when the module has no answers of this phase; pct null when none of them is graded. */
export function scoreOf(answers: AnswerRec[], phase: 'pre' | 'post', pick: AnswerPick = ANSWER_PICK): Score | null {
  const ofPhase = answers.filter((a) => a.phase === phase);
  if (ofPhase.length === 0) return null;
  const picked = [...pickAnswers(ofPhase.filter((a) => a.graded), pick).values()]
    .sort((a, b) => a.seq - b.seq || a.order - b.order);
  const correct = picked.filter((a) => a.correct === true).length;
  return { correct, graded: picked.length, pct: picked.length ? (100 * correct) / picked.length : null, questionIds: picked.map((a) => a.questionId) };
}

/** g = (post − pre) / (100 − pre); null when either pct is missing or pre = 100. */
export function normalizedGain(prePct: number | null | undefined, postPct: number | null | undefined): number | null {
  if (prePct == null || postPct == null || prePct >= 100) return null;
  return (postPct - prePct) / (100 - prePct);
}

// ---------------------------------------------------------------------------------------------------------------
// Row parsing

interface RunRow {
  runId: string; participantId?: string; environment?: Env; rawStatus: RawStatus; endReason?: string;
  startedMs?: number; endedMs?: number; durationSec?: number; lastActivityMs?: number;
  pauseCount: number; pausedTotalSec: number; modulesCompleted: Set<string>;
}

class Warnings {
  readonly list: DataWarning[] = [];
  private readonly seen = new Set<string>();
  add(code: WarningCode, path: string, detail: string): void { this.list.push({ code, path, detail }); }
  once(code: WarningCode, path: string, detail: string): void {
    const k = `${code}\u0000${path}`;
    if (this.seen.has(k)) return;
    this.seen.add(k);
    this.add(code, path, detail);
  }
}

function parseRun(runId: string, v: unknown, w: Warnings): RunRow | null {
  if (!isObj(v)) { w.add('W_BAD_RUN', `runs/${runId}`, 'run row is not an object'); return null; }
  const modulesCompleted = new Set(children(v.modulesCompleted).filter(([, done]) => done === true).map(([m]) => m));
  return {
    runId,
    participantId: str(v.participantId),
    environment: envOf(v.environment),
    rawStatus: rawStatusOf(v.status),
    endReason: str(v.endReason),
    startedMs: num(v.startedAtMs),
    endedMs: num(v.endedAtMs),
    durationSec: num(v.durationSec),
    lastActivityMs: num(v.lastActivityAtMs),
    pauseCount: num(v.pauseCount) ?? 0,
    pausedTotalSec: num(v.pausedTotalSec) ?? 0,
    modulesCompleted,
  };
}

const ATTEMPT_METRIC = /^(.+)_attempt(\d+)$/;

function parseSceneRow(groupKey: string, key: string, v: unknown, config: ModulesConfig, nowMs: number, w: Warnings): SceneVisit | null {
  const path = `${groupKey}/${key}`;
  if (!isObj(v)) { w.add('W_BAD_ROW', path, 'scene row is not an object'); return null; }
  const runId = str(v.runId);
  const moduleRaw = str(v.module);
  const scene = str(v.scene);
  const startedMs = num(v.startedAtMs);
  if (!runId || !moduleRaw || !scene || startedMs === undefined) {
    const missing = [!runId && 'runId', !moduleRaw && 'module', !scene && 'scene', startedMs === undefined && 'startedAtMs'].filter(Boolean);
    w.add('W_BAD_ROW', path, `missing ${missing.join(', ')}; row dropped`);
    return null;
  }
  let module: ModuleId = 'unlisted';
  if (isModuleId(moduleRaw)) module = moduleRaw;
  else w.add('W_UNKNOWN_MODULE', path, `module "${moduleRaw}" is not M0..M4/unlisted; shown under unlisted`);

  const def = moduleDef(config, module);
  if (!def?.scenes.includes(scene)) {
    w.once('W_UNKNOWN_SCENE', `${groupKey}:${scene}`, `scene "${scene}" is not in ${module}'s list in modules.json`);
  }

  const sceneVisitId = key;
  const seq = num(v.seq) ?? num(/_(\d+)$/.exec(key)?.[1]) ?? 0;
  const rawStatus = rawStatusOf(v.status);
  const endedMs = num(v.endedAtMs);
  const lastActivityMs = num(v.lastActivityAtMs);
  const durationSec = num(v.durationSec) ?? (endedMs !== undefined ? Math.max(0, (endedMs - startedMs) / 1000) : undefined);

  const answers: AnswerRec[] = [];
  for (const [questionId, a] of children(v.answers)) {
    if (!isObj(a)) { w.add('W_BAD_RECORD', `${path}/answers/${questionId}`, 'answer is not an object; dropped'); continue; }
    const tSec = num(a.tSec) ?? 0;
    const choice = a.choice === undefined || a.choice === null ? '' : String(a.choice);
    answers.push({
      questionId, sceneVisitId, module, scene, seq,
      phase: phaseOf(a.phase),
      questionText: str(a.questionText),
      choice,
      choiceText: str(a.choiceText),
      correct: triBool(a.correct),
      graded: a.graded === true,
      attempts: num(a.attempts) ?? 1,
      finalChoice: a.finalChoice === undefined || a.finalChoice === null ? choice : String(a.finalChoice),
      order: num(a.order) ?? 0,
      tSec,
      utcMs: parseUtc(a.utc) ?? startedMs + tSec * 1000,
      retries: [],
    });
  }
  answers.sort((a, b) => a.order - b.order || cmp(a.questionId, b.questionId));

  const tasks: TaskRec[] = [];
  for (const [taskId, t] of children(v.tasks)) {
    if (!isObj(t)) { w.add('W_BAD_RECORD', `${path}/tasks/${taskId}`, 'task is not an object; dropped'); continue; }
    tasks.push({
      taskId, sceneVisitId, module, scene,
      durationSec: num(t.durationSec) ?? 0,
      success: triBool(t.success),
      attempts: num(t.attempts) ?? 1,
      order: num(t.order) ?? 0,
      tSec: num(t.tSec) ?? 0,
      ...(isObj(t.extra) ? { extra: t.extra } : {}),
    });
  }
  tasks.sort((a, b) => a.order - b.order || cmp(a.taskId, b.taskId));

  // §4.2 step 4: fold <questionId>_attempt<N> metrics into that answer's retries (same row only).
  const answerById = new Map(answers.map((a) => [a.questionId, a]));
  const metrics: MetricRec[] = [];
  for (const [mkey, value] of children(v.metrics)) {
    const m = ATTEMPT_METRIC.exec(mkey);
    const target = m ? answerById.get(m[1]) : undefined;
    if (m && target) target.retries.push({ attempt: Number(m[2]), value });
    else metrics.push({ key: mkey, sceneVisitId, module, scene, value });
  }
  for (const a of answers) a.retries.sort((x, y) => x.attempt - y.attempt);
  metrics.sort((a, b) => cmp(a.key, b.key));

  return {
    sceneVisitId, groupKey, runId,
    participantId: str(v.participantId) ?? '',
    environment: envOf(v.environment) ?? 'device',
    seq, module, scene,
    sceneAttempt: num(v.sceneAttempt) ?? 1,
    ...(str(v.previousAttempt) ? { previousAttempt: str(v.previousAttempt) } : {}),
    entry: str(v.entry) ?? 'unknown',
    rawStatus,
    status: effectiveStatus(rawStatus, lastActivityMs, startedMs, nowMs, config.staleAfterHours),
    ...(str(v.endReason) ? { endReason: str(v.endReason) } : {}),
    startedMs,
    ...(endedMs !== undefined ? { endedMs } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(lastActivityMs !== undefined ? { lastActivityMs } : {}),
    answers, tasks, metrics,
    ...(isObj(v.results) ? { results: v.results } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Module visits and sessions

function buildModuleVisit(runId: string, module: ModuleId, visits: SceneVisit[], config: ModulesConfig, run: RunRow | undefined, pick: AnswerPick): ModuleVisit {
  const st = moduleState(visits, moduleDef(config, module), run?.modulesCompleted.has(module) ?? false);
  const first = visits[0];
  const last = visits[visits.length - 1];
  const startedMs = Math.min(...visits.map((v) => v.startedMs));
  const answers = visits.flatMap((v) => v.answers);
  const pre = scoreOf(answers, 'pre', pick);
  const post = scoreOf(answers, 'post', pick);
  return {
    runId, module, state: st.state,
    scenes: visits,
    startedMs,
    ...(last.endedMs !== undefined ? { endedMs: last.endedMs } : {}),
    activeSec: visits.reduce((s, v) => s + (v.durationSec ?? 0), 0),
    wallSec: last.endedMs !== undefined ? (last.endedMs - first.startedMs) / 1000 : null,
    completed: st.state === 'completed',
    completedSource: st.completedSource,
    requiredMissing: st.requiredMissing,
    optionalDone: st.optionalDone,
    pre, post,
    deltaPct: pre?.pct != null && post?.pct != null ? post.pct - pre.pct : null,
    gain: normalizedGain(pre?.pct, post?.pct),
    replays: visits.filter((v) => v.sceneAttempt > 1).length,
    lastScene: last.scene,
  };
}

function buildSession(runId: string, run: RunRow | undefined, rows: SceneVisit[], config: ModulesConfig, nowMs: number, pick: AnswerPick, w: Warnings): Session | null {
  const startedMs = run?.startedMs ?? (rows.length ? Math.min(...rows.map((r) => r.startedMs)) : undefined);
  if (startedMs === undefined) { w.add('W_BAD_RUN', `runs/${runId}`, 'no startedAtMs and no scene rows; run dropped'); return null; }
  if (!run) w.add('W_ORPHAN_ROW', `runs/${runId}`, `${rows.length} scene row(s) without a runs/${runId} row`);

  const rowsLastActivity = rows.length ? Math.max(...rows.map((r) => r.lastActivityMs ?? r.endedMs ?? r.startedMs)) : undefined;
  const lastActivityMs = run?.lastActivityMs ?? rowsLastActivity;
  const durationSec = run?.durationSec ?? (lastActivityMs !== undefined ? Math.max(0, (lastActivityMs - startedMs) / 1000) : undefined);

  const modules: Partial<Record<ModuleId, ModuleVisit>> = {};
  for (const m of MODULE_IDS) {
    const visits = rows.filter((r) => r.module === m);
    if (visits.length) modules[m] = buildModuleVisit(runId, m, visits, config, run, pick);
  }

  return {
    runId,
    participantId: run?.participantId ?? rows[0]?.participantId ?? 'unknown',
    environment: run?.environment ?? rows[0]?.environment ?? 'device',
    status: run ? effectiveStatus(run.rawStatus, run.lastActivityMs, startedMs, nowMs, config.staleAfterHours) : 'unknown',
    ...(run?.endReason ? { endReason: run.endReason } : {}),
    orphan: !run,
    startedMs,
    ...(run?.endedMs !== undefined ? { endedMs: run.endedMs } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    pauseCount: run?.pauseCount ?? 0,
    pausedTotalSec: run?.pausedTotalSec ?? 0,
    modules,
    sceneVisits: rows,
    ...(rows.length ? { lastScene: rows[rows.length - 1].scene } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------

/** `raw` is the `virle` node (a Firebase snapshot value or an export's `virle` child). */
export function normalize(raw: unknown, config: ModulesConfig, nowMs: number, opts: NormalizeOptions = {}): Dataset {
  const pick = opts.answerPick ?? ANSWER_PICK;
  const w = new Warnings();
  if (raw === null || raw === undefined) return { loadedAtMs: nowMs, sessions: [], warnings: [] };
  if (!isObj(raw)) {
    w.add('W_BAD_ROOT', 'virle', `expected an object, got ${Array.isArray(raw) ? 'array' : typeof raw}`);
    return { loadedAtMs: nowMs, sessions: [], warnings: w.list };
  }

  const runs = new Map<string, RunRow>();
  const rowsByRun = new Map<string, SceneVisit[]>();

  for (const [key, node] of Object.entries(raw)) {
    if (key === 'userCounter') continue;
    if (key === 'runs') {
      for (const [runId, v] of children(node)) {
        const r = parseRun(runId, v, w);
        if (r) runs.set(runId, r);
      }
      continue;
    }
    if (!isObj(node) && !Array.isArray(node)) { w.add('W_BAD_GROUP', key, 'group node is not an object; skipped'); continue; }
    for (const [rowKey, v] of children(node)) {
      const row = parseSceneRow(key, rowKey, v, config, nowMs, w);
      if (!row) continue;
      const list = rowsByRun.get(row.runId);
      if (list) list.push(row);
      else rowsByRun.set(row.runId, [row]);
    }
  }

  const sessions: Session[] = [];
  for (const runId of new Set([...runs.keys(), ...rowsByRun.keys()])) {
    const rows = (rowsByRun.get(runId) ?? []).sort((a, b) => a.seq - b.seq || a.startedMs - b.startedMs || cmp(a.sceneVisitId, b.sceneVisitId));
    const s = buildSession(runId, runs.get(runId), rows, config, nowMs, pick, w);
    if (s) sessions.push(s);
  }
  sessions.sort((a, b) => b.startedMs - a.startedMs || cmp(a.runId, b.runId));

  // §5a.8: pre/post questions without a partner.
  const metas = new Map<string, QuestionMeta>();
  for (const s of sessions) for (const v of s.sceneVisits) for (const a of v.answers) {
    if (!metas.has(a.questionId)) metas.set(a.questionId, { questionId: a.questionId, module: a.module, phase: a.phase });
  }
  for (const q of pairQuestions([...metas.values()], config).unpaired) {
    w.add('W_UNPAIRED_QUESTION', `${q.module}/${q.questionId}`, `${q.phase} question has no ${q.phase === 'pre' ? 'post' : 'pre'} partner`);
  }

  return { loadedAtMs: nowMs, sessions, warnings: w.list };
}
