// normalize(raw, config, nowMs): Dataset — PLAN.md §4.2. Pure: no React, no Firebase.
import { moduleDef, optionalNeeded, requiredScenes, uncountedScenes } from './config.ts';
import { pairQuestions, type QuestionMeta } from './pairs.ts';
import type {
  AnswerRec, AnswerTry, DataWarning, Dataset, EffStatus, Env, M4Branch, M4Version, MetricRec, ModuleDef, ModuleId, ModulesConfig,
  ModuleState, ModuleVisit, Phase, RawStatus, SceneVisit, Score, Session, SessionStatus, TaskRec, WarningCode,
} from './types.ts';
import { MODULE_IDS, STUDY_MODULES } from './types.ts';

export type AnswerPick = 'first' | 'last';
/** Which visit's answer counts when a question is answered in more than one visit (Q2). Tunable. */
export const ANSWER_PICK: AnswerPick = 'first';

export interface NormalizeOptions { answerPick?: AnswerPick }

const HOUR_MS = 3_600_000;
/**
 * App build when the run row has no `build` (Unity A7 is not sent yet): every run so far is the first iteration of the
 * app (Nathan, 2026-12-11). A recorded `build` always wins.
 */
export const DEFAULT_BUILD = '1.0';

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
// B4 — session status

/**
 * Rules 3–5 of the session status (DEV_TASKS B4), i.e. the status when not every module is complete:
 *
 * | # | condition (first match wins)                                                           | status      |
 * | 3 | the run has no recorded end AND nowMs − lastActivityMs ≤ staleAfterHours·3 600 000      | in_progress |
 * | 4 | the headset's run status is in_progress (and rule 3 failed)                             | stale       |
 * | 5 | otherwise                                                                               | quit_early  |
 *
 * No run row (orphan): `unknown`. A recorded end is a run `endReason` or `endedAtMs`.
 */
export function activityStatus(
  run: { rawStatus: RawStatus; ended: boolean } | undefined, lastActivityMs: number, nowMs: number, staleAfterHours: number,
): SessionStatus {
  if (!run) return 'unknown';
  if (!run.ended && nowMs - lastActivityMs <= staleAfterHours * HOUR_MS) return 'in_progress';
  return run.rawStatus === 'in_progress' ? 'stale' : 'quit_early';
}

/**
 * The session status (DEV_TASKS B4), first match wins:
 *
 * | # | condition                                              | status          |
 * | 1 | status override on the session (statusOverride.ts)     | override value  |
 * | 2 | every study module M0–M4 is complete (auto or override) | completed       |
 * | 3–5 | see activityStatus                                   | in_progress / stale / quit_early (unknown: orphan) |
 */
export function sessionStatus(allModulesComplete: boolean, activity: SessionStatus): SessionStatus {
  return allModulesComplete ? 'completed' : activity;
}

// ---------------------------------------------------------------------------------------------------------------
// §4.2 step 6 + DEV_TASKS B3/B5 — module completion and state

export interface ModuleCompletion {
  completed: boolean; completedSource: 'headset' | 'computed' | null;
  requiredMissing: string[]; optionalDone: string[];
  /** Only for a module with a `legacy` layout (M4). */
  version?: M4Version;
}
export interface ModuleStateResult extends ModuleCompletion { state: ModuleState }

/**
 * Which layout a session used in a module with a `legacy` block: `versionHint` (the run-row `<module>Version`, e.g.
 * `m4Version`) when it is "old" or "new"; else "new" if any visit is in a `detectAbsent` scene, else "old".
 */
export function layoutVersion(visits: readonly SceneVisit[], def: ModuleDef | undefined, versionHint?: unknown): M4Version | undefined {
  if (!def?.legacy) return undefined;
  if (versionHint === 'old' || versionHint === 'new') return versionHint;
  const marks = def.legacy.detectAbsent;
  return visits.some((v) => marks.includes(v.scene)) ? 'new' : 'old';
}

const phaseWord = (p: Phase): string => (p === 'in_module' ? 'an in-module' : `a ${p}-test`);

/**
 * Is the module complete? (first match wins)
 *
 * | # | condition                                                                                    | completed / source |
 * | 1 | no scene visit                                                                               | no                 |
 * | 2 | run.modulesCompleted[M] === true                                                             | yes, headset       |
 * | 3 | layout new / no legacy: every required scene has ≥ 1 completed visit AND ≥ optionalMin optional scenes completed | yes, computed |
 * | 4 | layout old (legacy): ≥ legacy.optionalMin of legacy.optional completed AND ≥ 1 answer with phase legacy.requirePhase | yes, computed |
 * | 5 | otherwise                                                                                    | no                 |
 *
 * optionalMin defaults to 1 and is capped at the number of optional scenes (M1: 0, so the trades are not needed).
 * The B1 status override is applied later (statusOverride.ts).
 */
export function moduleCompletion(visits: readonly SceneVisit[], def: ModuleDef | undefined, headsetCompleted: boolean, versionHint?: unknown): ModuleCompletion {
  const done = new Set(visits.filter((v) => v.status === 'completed').map((v) => v.scene));
  const version = layoutVersion(visits, def, versionHint);
  const legacy = version === 'old' ? def?.legacy : undefined;
  const optional = legacy ? legacy.optional : def?.optional ?? [];
  const need = legacy ? Math.min(legacy.optionalMin, legacy.optional.length) : def ? optionalNeeded(def) : 0;
  const optionalDone = optional.filter((s) => done.has(s));
  const requiredMissing = legacy || !def ? [] : requiredScenes(def).filter((s) => !done.has(s));
  if (optionalDone.length < need) requiredMissing.push(`${need === 1 ? 'one' : need} of ${optional.join(' / ')}`);
  if (legacy?.requirePhase && !visits.some((v) => v.answers.some((a) => a.phase === legacy.requirePhase))) {
    requiredMissing.push(`${phaseWord(legacy.requirePhase)} answer`);
  }
  const base = { requiredMissing, optionalDone, ...(version ? { version } : {}) };
  if (visits.length === 0) return { completed: false, completedSource: null, ...base };
  if (headsetCompleted) return { completed: true, completedSource: 'headset', ...base };
  if (def && requiredMissing.length === 0) return { completed: true, completedSource: 'computed', ...base };
  return { completed: false, completedSource: null, ...base };
}

/** Where the module sits in the session's path (DEV_TASKS B5). */
export interface ModulePlace {
  /** The session status is in_progress (B4). */
  sessionInProgress: boolean;
  /** The session's last visit (last study-module visit, by seq) is in this module. */
  holdsLastVisit: boolean;
}

/**
 * Module state (DEV_TASKS B5), first match wins:
 *
 * | # | condition                                                                   | state       |
 * | 1 | no scene visit with this module                                             | not_started |
 * | 2 | complete (moduleCompletion; the B1 override is applied later)               | completed   |
 * | 3 | a visit is in_progress AND the session is in_progress                       | in_progress |
 * | 4 | the session's last visit is in this module                                  | left ("quit here") |
 * | 5 | otherwise: the session went on to another module after this one's last visit | moved_on    |
 *
 * Without `place` the module is taken as the session's current one (rows 4–5 → left), as before B5.
 */
export function moduleState(
  visits: readonly SceneVisit[], def: ModuleDef | undefined, headsetCompleted: boolean,
  place: ModulePlace = { sessionInProgress: true, holdsLastVisit: true }, versionHint?: unknown,
): ModuleStateResult {
  return withState(moduleCompletion(visits, def, headsetCompleted, versionHint), visits, place);
}

function withState(c: ModuleCompletion, visits: readonly SceneVisit[], place: ModulePlace): ModuleStateResult {
  const state: ModuleState = visits.length === 0 ? 'not_started'
    : c.completed ? 'completed'
    : place.sessionInProgress && visits.some((v) => v.status === 'in_progress') ? 'in_progress'
    : place.holdsLastVisit ? 'left'
    : 'moved_on';
  return { ...c, state };
}

/** M4 branch scenes (B3): which scene stands for which branch. */
export const M4_BRANCH_SCENES = { social: 'SocialIssues', ethical: 'EthicalIssues' } as const;
/** The answer id the headset writes when the participant picks an M4 branch (B3, contract §3). */
export const M4_BRANCH_ANSWER = 'm4_branch';

const branchOf = (v: unknown): 'social' | 'ethical' | undefined => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s === 'social' || s === 'ethical' ? s : undefined;
};

/** The last pick of one m4_branch answer: its highest try, else finalChoice, else choice. */
function lastPick(a: AnswerRec): string {
  return a.tries.length ? a.tries[a.tries.length - 1].choice : a.finalChoice || a.choice;
}

/**
 * The M4 branch (B3; v3 fix 2026-12-20), first match wins. "Before" = a lower scene seq than the first COMPLETED visit to
 * SocialIssues or EthicalIssues (no such visit: every visit counts). A pick or result other than social / ethical
 * ("unknown", empty) is no branch and falls through.
 *
 * | # | condition                                                                                   | branch           |
 * | 1 | the LATEST answers/m4_branch pick (highest seq, then order; its last try) in a visit before   | that pick        |
 * | 2 | completed visits in both branch scenes                                                      | both             |
 * | 3 | completed visits in one branch scene                                                        | social / ethical |
 * | 4 | a visit's `results.m4Branch` (latest visit first)                                           | that value       |
 * | 5 | otherwise                                                                                   | none             |
 *
 * m4_branch is a choice, not a question: it is never graded (parseSceneRow forces graded false), so it never counts
 * in a score.
 */
export function m4Branch(visits: readonly SceneVisit[]): M4Branch {
  const isBranchScene = (s: string) => s === M4_BRANCH_SCENES.social || s === M4_BRANCH_SCENES.ethical;
  const firstDone = Math.min(...visits.filter((v) => isBranchScene(v.scene) && v.status === 'completed').map((v) => v.seq));
  const picks = visits
    .filter((v) => v.seq < firstDone)
    .flatMap((v) => v.answers.filter((a) => a.questionId === M4_BRANCH_ANSWER))
    .sort((a, b) => b.seq - a.seq || b.order - a.order);
  for (const a of picks) {
    const b = branchOf(lastPick(a));
    if (b) return b;
  }
  const done = (scene: string) => visits.some((v) => v.scene === scene && v.status === 'completed');
  const social = done(M4_BRANCH_SCENES.social), ethical = done(M4_BRANCH_SCENES.ethical);
  if (social || ethical) return social && ethical ? 'both' : social ? 'social' : 'ethical';
  for (const v of [...visits].sort((a, b) => b.seq - a.seq)) {
    const b = branchOf(v.results?.m4Branch);
    if (b) return b;
  }
  return 'none';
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
  startedMs?: number; endedMs?: number; durationSec?: number; lastActivityMs?: number; lastHeartbeatMs?: number;
  pauseCount: number; pausedTotalSec: number; modulesCompleted: Set<string>;
  /** Unity A7 run-row fields (planned): app build, headset name, condition flags. */
  build?: string; headsetId?: string; personalization?: boolean; llmAssistant?: boolean;
  /** Run-row `site` / `course` (D7 subgroup filters). */
  site?: string; course?: string;
  /** schemaVersion 3 run-row fields (Unity plan §2.3). */
  v3: V3RunFields;
  /** Run-row `<module>Version` values, e.g. { M4: "old" } from `m4Version` (B3). */
  versions: Partial<Record<ModuleId, unknown>>;
  /** runs/<id>/scenes entries: seq, scene and the row path they point at (C2). */
  sceneEntries: { key: string; seq: number | undefined; scene?: string; path?: string }[];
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

/** The schemaVersion 3 run-row fields, as they go on the Session (each absent when not recorded). */
type V3RunFields = Pick<Session, 'schemaVersion' | 'participantIdSource' | 'headsetDevTrial' | 'resumeOf' | 'studySessionId' | 'devBuild' | 'buildCode'
  | 'deviceModel' | 'endRecordedBy' | 'currentScene' | 'currentModule' | 'eventCount' | 'm4QuestionsVersion'>;

const trimmed = (v: unknown): string | undefined => str(typeof v === 'string' ? v.trim() : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const int = (v: unknown): number | undefined => {
  const n = num(v);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
};

/** Drops undefined values, so absent fields stay absent on the Session. */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)) as T;
}

function parseV3(v: Obj): V3RunFields {
  return defined({
    schemaVersion: int(v.schemaVersion),
    participantIdSource: trimmed(v.participantIdSource),
    headsetDevTrial: bool(v.devTrial),
    resumeOf: trimmed(v.resumeOf),
    studySessionId: trimmed(v.sessionId),
    devBuild: bool(v.devBuild),
    buildCode: int(v.buildCode),
    deviceModel: trimmed(v.deviceModel),
    endRecordedBy: trimmed(v.endRecordedBy),
    currentScene: trimmed(v.currentScene),
    currentModule: trimmed(v.currentModule),
    eventCount: int(v.eventCount),
    // Absent (or not a positive integer) = the built-in questions (until Unity WP6 sends a version).
    m4QuestionsVersion: (() => { const n = int(v.m4QuestionsVersion); return n !== undefined && n >= 1 ? n : undefined; })(),
  });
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
    lastHeartbeatMs: num(v.lastHeartbeatAtMs),
    pauseCount: num(v.pauseCount) ?? 0,
    pausedTotalSec: num(v.pausedTotalSec) ?? 0,
    modulesCompleted,
    // A build may come as a number (1.1); keep it as text, trimmed.
    build: str(typeof v.build === 'number' && Number.isFinite(v.build) ? String(v.build) : typeof v.build === 'string' ? v.build.trim() : undefined),
    headsetId: str(typeof v.headsetId === 'string' ? v.headsetId.trim() : undefined),
    personalization: typeof v.personalization === 'boolean' ? v.personalization : undefined,
    llmAssistant: typeof v.llmAssistant === 'boolean' ? v.llmAssistant : undefined,
    site: str(typeof v.site === 'string' ? v.site.trim() : undefined),
    course: str(typeof v.course === 'string' ? v.course.trim() : undefined),
    versions: Object.fromEntries(STUDY_MODULES.flatMap((m) => {
      const val = v[`${m.toLowerCase()}Version`];
      return val === undefined ? [] : [[m, val]];
    })),
    v3: parseV3(v),
    sceneEntries: children(v.scenes).map(([key, e]) => ({
      key,
      seq: num(isObj(e) ? e.seq : undefined) ?? num(/^(\d+)/.exec(key)?.[1]) ?? num(/_(\d+)$/.exec(isObj(e) ? str(e.path) ?? '' : '')?.[1]),
      ...(isObj(e) && str(e.scene) ? { scene: str(e.scene) } : {}),
      ...(isObj(e) && str(e.path) ? { path: str(e.path) } : {}),
    })),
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
    const branchPick = questionId === M4_BRANCH_ANSWER;
    // tries/<n>: Firebase may return the "1","2",… keys as an array (index 0 null) or as an object; children() reads both.
    const tries: AnswerTry[] = children(a.tries).flatMap(([n, t]): AnswerTry[] => {
      const k = int(n);
      if (k === undefined || !isObj(t)) return [];
      return [defined({ n: k, choice: t.choice === undefined || t.choice === null ? '' : String(t.choice), correct: branchPick ? null : triBool(t.correct), tSec: num(t.tSec), utcMs: parseUtc(t.utc) })];
    }).sort((x, y) => x.n - y.n);
    const attempt = int(a.attempt);
    answers.push({
      questionId, sceneVisitId, module, scene, seq,
      phase: phaseOf(a.phase),
      questionText: str(a.questionText),
      choice,
      choiceText: str(a.choiceText),
      // m4_branch is the M4 branch choice, never a graded question (it has no `correct`), whatever the row says.
      correct: branchPick ? null : triBool(a.correct),
      graded: !branchPick && a.graded === true,
      attempts: num(a.attempts) ?? 1,
      finalChoice: a.finalChoice === undefined || a.finalChoice === null ? choice : String(a.finalChoice),
      order: num(a.order) ?? 0,
      tSec,
      utcMs: parseUtc(a.utc) ?? startedMs + tSec * 1000,
      retries: [],
      ...(attempt !== undefined ? { attempt } : {}),
      tries,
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
      ...(int(t.errors) !== undefined ? { errors: int(t.errors) } : {}),
      // firstCorrectSec: a number, or null when the task was never done right (absent on older rows).
      ...('firstCorrectSec' in t ? { firstCorrectSec: num(t.firstCorrectSec) ?? null } : {}),
      ...(num(t.startedTSec) !== undefined ? { startedTSec: num(t.startedTSec) } : {}),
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

function buildModuleVisit(runId: string, module: ModuleId, visits: SceneVisit[], st: ModuleStateResult, pick: AnswerPick): ModuleVisit {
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
    completedSource: st.state === 'completed' ? st.completedSource : null,
    requiredMissing: st.requiredMissing,
    optionalDone: st.optionalDone,
    pre, post,
    deltaPct: pre?.pct != null && post?.pct != null ? post.pct - pre.pct : null,
    gain: normalizedGain(pre?.pct, post?.pct),
    replays: visits.filter((v) => v.sceneAttempt > 1).length,
    lastScene: last.scene,
    ...(st.version ? { version: st.version } : {}),
  };
}

/**
 * C2 (row level): runs/<id>/scenes entries with no row at their path, and gaps in the scene seq numbers. A seq
 * the run lists for an untracked or recordOnly scene is no missing row (untracked never writes one; a recordOnly row
 * is never required, §15 #1). One W_MISSING_ROW per missing row.
 */
function missingRows(runId: string, run: RunRow | undefined, rows: readonly SceneVisit[], rawPaths: ReadonlySet<string>, untracked: ReadonlySet<string>, w: Warnings): number {
  const haveSeq = new Set(rows.map((r) => r.seq));
  const accounted = new Set<number>();
  let n = 0;
  for (const e of run?.sceneEntries ?? []) {
    if (e.seq !== undefined) accounted.add(e.seq);
    if (e.scene && untracked.has(e.scene)) continue;
    // A row that exists but was dropped (W_BAD_ROW) is not missing.
    if (e.path ? rawPaths.has(e.path) : e.seq !== undefined && haveSeq.has(e.seq)) continue;
    n++;
    w.add('W_MISSING_ROW', `runs/${runId}/scenes/${e.key}`, `the run lists ${e.scene ?? 'a scene'}${e.path ? ` at ${e.path}` : ''} but that row is missing`);
  }
  // A jump: a seq between the lowest and the highest one seen that has neither a row nor a run entry.
  const seen = [...haveSeq, ...accounted];
  const gaps: number[] = [];
  for (let q = Math.min(...seen); q < Math.max(...seen); q++) if (!haveSeq.has(q) && !accounted.has(q)) gaps.push(q);
  for (const q of gaps) w.add('W_MISSING_ROW', `runs/${runId}`, `no scene row with seq ${q} (seq numbers jump)`);
  return n + gaps.length;
}

interface RowIndex { rawPaths: ReadonlySet<string>; untracked: ReadonlySet<string> }

/** The scene where a resumed run shows the login panel (§15.3, WP5). */
export const LOGIN_SCENE = 'Introduction';

/**
 * A resumed run (run-row `resumeOf`) always opens an Introduction row first that only covers the login panel
 * (~20–30 s, `quit_early` / left_scene). That row = login time: not an abandoned M0, not in the M0 funnel or drop-off,
 * not a "left" scene. Rule: run has `resumeOf`, the row is M0 `Introduction`, not completed, and it is the run's first
 * row. M0 completion for the person comes from the merged participant view (B8).
 */
export function isLoginVisit(resumeOf: string | undefined, row: SceneVisit, firstSeq: number): boolean {
  return resumeOf !== undefined && row.module === 'M0' && row.scene === LOGIN_SCENE && row.rawStatus !== 'completed' && row.seq === firstSeq;
}

function buildSession(runId: string, run: RunRow | undefined, allRows: SceneVisit[], config: ModulesConfig, nowMs: number, pick: AnswerPick, idx: RowIndex, w: Warnings): Session | null {
  const loginVisit = allRows.find((r) => isLoginVisit(run?.v3.resumeOf, r, allRows[0].seq));
  const rows = loginVisit ? allRows.filter((r) => r !== loginVisit) : allRows;
  const startedMs = run?.startedMs ?? (allRows.length ? Math.min(...allRows.map((r) => r.startedMs)) : undefined);
  if (startedMs === undefined) { w.add('W_BAD_RUN', `runs/${runId}`, 'no startedAtMs and no scene rows; run dropped'); return null; }
  if (!run) w.add('W_ORPHAN_ROW', `runs/${runId}`, `${rows.length} scene row(s) without a runs/${runId} row`);

  const rowsLastActivity = allRows.length ? Math.max(...allRows.map((r) => r.lastActivityMs ?? r.endedMs ?? r.startedMs)) : undefined;
  const runLastActivity = run?.lastActivityMs ?? rowsLastActivity;
  const durationSec = run?.durationSec ?? (runLastActivity !== undefined ? Math.max(0, (runLastActivity - startedMs) / 1000) : undefined);
  // B4: lastActivityMs = max(run lastHeartbeatAtMs, run lastActivityAtMs, newest scene activity).
  const activityTimes = [run?.lastHeartbeatMs, run?.lastActivityMs, rowsLastActivity].filter((t): t is number => t !== undefined);
  const lastActivityMs = activityTimes.length ? Math.max(...activityTimes) : undefined;

  // B3/B5: completion first, then the session status (B4 rule 2 needs it), then each module's place in the path.
  const byModule = new Map<ModuleId, SceneVisit[]>();
  for (const r of rows) {
    const list = byModule.get(r.module);
    if (list) list.push(r); else byModule.set(r.module, [r]);
  }
  const completion = new Map<ModuleId, ModuleCompletion>();
  for (const [m, visits] of byModule) {
    completion.set(m, moduleCompletion(visits, moduleDef(config, m), run?.modulesCompleted.has(m) ?? false, run?.versions[m]));
  }
  const allComplete = STUDY_MODULES.every((m) => completion.get(m)?.completed === true);
  const activity = activityStatus(run && { rawStatus: run.rawStatus, ended: run.endReason !== undefined || run.endedMs !== undefined }, lastActivityMs ?? startedMs, nowMs, config.staleAfterHours);
  const status = sessionStatus(allComplete, activity);
  // A resumed run holds only what was left; its earlier modules are in the run it resumes (checked on the participant page).
  if (run && run.rawStatus === 'completed' && !allComplete && !run.v3.resumeOf) {
    const missing = STUDY_MODULES.filter((m) => completion.get(m)?.completed !== true);
    w.add('W_STATUS_MISMATCH', `runs/${runId}`, `the headset says completed, but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not complete`);
  } else if (run && run.rawStatus === 'quit_early' && allComplete) {
    w.add('W_STATUS_MISMATCH', `runs/${runId}`, 'the headset says quit_early, but every module M0–M4 is complete');
  }
  const studyRows = rows.filter((r) => r.module !== 'unlisted');
  const lastModule = (studyRows.length ? studyRows : rows)[(studyRows.length ? studyRows : rows).length - 1]?.module;

  const modules: Partial<Record<ModuleId, ModuleVisit>> = {};
  for (const m of MODULE_IDS) {
    const visits = byModule.get(m);
    if (!visits) continue;
    const c = completion.get(m) as ModuleCompletion;
    const st = withState(c, visits, { sessionInProgress: status === 'in_progress', holdsLastVisit: m === lastModule });
    modules[m] = buildModuleVisit(runId, m, visits, st, pick);
  }
  const m4Visits = byModule.get('M4');

  return {
    runId,
    participantId: run?.participantId ?? rows[0]?.participantId ?? 'unknown',
    environment: run?.environment ?? rows[0]?.environment ?? 'device',
    status,
    ...(run?.endReason ? { endReason: run.endReason } : {}),
    orphan: !run,
    ...(run ? { recordedStatus: run.rawStatus } : {}),
    ...(lastActivityMs !== undefined ? { lastActivityMs } : {}),
    ...(run?.lastHeartbeatMs !== undefined ? { lastHeartbeatMs: run.lastHeartbeatMs } : {}),
    ...(m4Visits && modules.M4?.version ? { m4Version: modules.M4.version } : {}),
    ...(m4Visits ? { m4Branch: m4Branch(m4Visits) } : {}),
    missingRows: missingRows(runId, run, allRows, idx.rawPaths, idx.untracked, w),
    startedMs,
    ...(run?.endedMs !== undefined ? { endedMs: run.endedMs } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    pauseCount: run?.pauseCount ?? 0,
    pausedTotalSec: run?.pausedTotalSec ?? 0,
    build: run?.build ?? DEFAULT_BUILD,
    ...(run?.headsetId !== undefined ? { headsetId: run.headsetId } : {}),
    ...(run?.personalization !== undefined ? { personalization: run.personalization } : {}),
    ...(run?.llmAssistant !== undefined ? { llmAssistant: run.llmAssistant } : {}),
    ...(run?.site !== undefined ? { site: run.site } : {}),
    ...(run?.course !== undefined ? { course: run.course } : {}),
    ...run?.v3,
    ...(loginVisit ? { loginVisit } : {}),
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
  const rawPaths = new Set<string>();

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
      rawPaths.add(`${key}/${rowKey}`);
      const row = parseSceneRow(key, rowKey, v, config, nowMs, w);
      if (!row) continue;
      const list = rowsByRun.get(row.runId);
      if (list) list.push(row);
      else rowsByRun.set(row.runId, [row]);
    }
  }

  const sessions: Session[] = [];
  const idx: RowIndex = { rawPaths, untracked: new Set(config.modules.flatMap(uncountedScenes)) };
  for (const runId of new Set([...runs.keys(), ...rowsByRun.keys()])) {
    const rows = (rowsByRun.get(runId) ?? []).sort((a, b) => a.seq - b.seq || a.startedMs - b.startedMs || cmp(a.sceneVisitId, b.sceneVisitId));
    const s = buildSession(runId, runs.get(runId), rows, config, nowMs, pick, idx, w);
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
