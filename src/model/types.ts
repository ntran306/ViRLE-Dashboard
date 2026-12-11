// Data shapes of the dashboard model (PLAN.md §4.1, §5a.8). Pure types: no React, no Firebase.

export type ModuleId = 'M0' | 'M1' | 'M2' | 'M3' | 'M4' | 'unlisted';
export type Env = 'device' | 'editor';
export type RawStatus = 'in_progress' | 'completed' | 'quit_early';
export type EffStatus = RawStatus | 'stale';
export type Phase = 'pre' | 'post' | 'in_module';
export type ModuleState = 'not_started' | 'in_progress' | 'completed' | 'left';
export type SessionStatus = EffStatus | 'unknown';

export const MODULE_IDS: readonly ModuleId[] = ['M0', 'M1', 'M2', 'M3', 'M4', 'unlisted'];
/** The study modules in order (no `unlisted`): funnel rows, chips, cards. */
export const STUDY_MODULES: readonly Exclude<ModuleId, 'unlisted'>[] = ['M0', 'M1', 'M2', 'M3', 'M4'];

export interface AnswerRec {
  questionId: string; sceneVisitId: string; module: ModuleId; scene: string; seq: number;
  phase: Phase; questionText?: string; choice: string; choiceText?: string;
  correct: boolean | null; graded: boolean; attempts: number; finalChoice: string;
  order: number; tSec: number; utcMs: number;
  retries: { attempt: number; value: unknown }[];   // from metrics <questionId>_attempt<N>, sorted by N
}
export interface TaskRec {
  taskId: string; sceneVisitId: string; module: ModuleId; scene: string;
  durationSec: number; success: boolean | null; attempts: number; order: number; tSec: number;
  extra?: Record<string, unknown>;
}
export interface MetricRec { key: string; sceneVisitId: string; module: ModuleId; scene: string; value: unknown }

export interface SceneVisit {
  sceneVisitId: string;          // "<runId>_<NN>"
  groupKey: string;              // "module4_social_issues"
  runId: string; participantId: string; environment: Env;
  seq: number; module: ModuleId; scene: string;
  sceneAttempt: number; previousAttempt?: string; entry: string;
  rawStatus: RawStatus; status: EffStatus; endReason?: string;
  startedMs: number; endedMs?: number; durationSec?: number; lastActivityMs?: number;
  answers: AnswerRec[]; tasks: TaskRec[]; metrics: MetricRec[]; results?: Record<string, unknown>;
}
export interface Score { correct: number; graded: number; pct: number | null; questionIds: string[] }  // pct 0–100

export interface ModuleVisit {
  runId: string; module: ModuleId; state: ModuleState;
  scenes: SceneVisit[];          // seq order, every attempt
  startedMs: number; endedMs?: number;
  activeSec: number;             // Σ durationSec of its scene visits
  wallSec: number | null;        // endedMs(last) − startedMs(first)
  completed: boolean; completedSource: CompletedSource;
  requiredMissing: string[]; optionalDone: string[];
  pre: Score | null; post: Score | null; deltaPct: number | null;   // post.pct − pre.pct
  gain: number | null;           // normalized gain (post.pct − pre.pct) / (100 − pre.pct); null when pre missing or pre.pct = 100
  replays: number;               // scene visits with sceneAttempt > 1
  lastScene: string;
  /** Set when a status override replaced `state` (statusOverride.ts); the computed values are kept here. */
  override?: OverrideMark & { stateOriginal: ModuleState; completedSourceOriginal: CompletedSource };
}
export type CompletedSource = 'headset' | 'computed' | 'override' | null;
/** Who set a value by hand (dashboardStatus/), when (server time, epoch ms) and why. */
export interface OverrideMark { by: string; atMs: number; note?: string }
export interface Session {
  runId: string; participantId: string; environment: Env;
  status: SessionStatus; endReason?: string; orphan: boolean;   // orphan = no runs/<runId> row
  startedMs: number; endedMs?: number; durationSec?: number;
  pauseCount: number; pausedTotalSec: number;
  modules: Partial<Record<ModuleId, ModuleVisit>>;   // a module without scene visits (not_started) is absent
  sceneVisits: SceneVisit[];     // seq order
  lastScene?: string;
  /** Set when a status override applies (statusOverride.ts); `statusOriginal` only when it replaced `status`. */
  override?: OverrideMark & { statusOriginal?: SessionStatus };
}
export interface DataWarning { code: WarningCode; path: string; detail: string }
export interface Dataset { loadedAtMs: number; sessions: Session[]; warnings: DataWarning[] }

export type WarningCode =
  | 'W_BAD_ROOT'          // the virle node is not an object
  | 'W_BAD_GROUP'         // a group node is not an object
  | 'W_BAD_ROW'           // scene row missing runId / module / scene / startedAtMs → dropped
  | 'W_BAD_RUN'           // run row unusable (not an object, or no start time anywhere) → dropped
  | 'W_BAD_RECORD'        // an answers/ or tasks/ entry is not an object → dropped
  | 'W_UNKNOWN_MODULE'    // row.module not M0..M4/unlisted → treated as unlisted
  | 'W_UNKNOWN_SCENE'     // row.scene not in its module's list in modules.json
  | 'W_ORPHAN_ROW'        // scene rows whose runId has no runs/<runId> row
  | 'W_UNPAIRED_QUESTION'; // pre/post question with no partner (§5a.8)

// ---- Config (src/config/modules.json) ----

export interface ModuleDef {
  id: Exclude<ModuleId, 'unlisted'>; title: string; subtitle: string;
  scenes: string[]; optional: string[]; untracked: string[];
}
export interface QuestionPairConfig { module: ModuleId; pre: string; post: string }
export interface ModulesConfig {
  staleAfterHours: number;
  smallN: number;
  itemAnalysisMinN: number;
  studyTargetSessions: number | null;
  questionPairs: QuestionPairConfig[];
  /** Auto pairs only when the topic after `pre<n>_` / `post<n>_` matches; others are reported as `differentTopic`. Default false. */
  pairRequiresSameTopic?: boolean;
  /** Which sessions count as study data (studyFilter.ts). Absent = every session is study data. */
  studyFilter?: StudyFilterConfig | null;
  /** Optional question text by question id, for questions whose answers carry none (modules.json `questionText`). */
  questionText?: Readonly<Record<string, string>>;
  modules: ModuleDef[];
}

/** The automatic study-data rule (modules.json `studyFilter`). A session is study data only if every set rule holds. */
export interface StudyFilterConfig {
  environments: string[];             // empty = any environment
  startedOnOrAfter: string | null;    // YYYY-MM-DD, local midnight, inclusive
  minParticipantNumber: number | null; // participantId must be `User<n>` with n ≥ this
  excludeRunIds: string[];
  includeRunIds: string[];            // always study data, whatever the other rules say
}
