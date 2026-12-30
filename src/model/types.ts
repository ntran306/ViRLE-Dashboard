// Data shapes of the dashboard model (PLAN.md §4.1, §5a.8). Pure types: no React, no Firebase.

export type ModuleId = 'M0' | 'M1' | 'M2' | 'M3' | 'M4' | 'unlisted';
export type Env = 'device' | 'editor';
export type RawStatus = 'in_progress' | 'completed' | 'quit_early';
export type EffStatus = RawStatus | 'stale';
export type Phase = 'pre' | 'post' | 'in_module';
/**
 * `moved_on`: not complete, but the session went on to another module after this module's last visit (DEV_TASKS B5).
 * `left` ("quit here"): not complete and the session's last visit is in this module.
 */
export type ModuleState = 'not_started' | 'in_progress' | 'completed' | 'moved_on' | 'left';
export type SessionStatus = EffStatus | 'unknown';
/** M4 layout (B3): `new` = M4 - PreQuestions → Social OR Ethical → M4 - PostQuestions; `old` = Social → Ethical. */
export type M4Version = 'old' | 'new';
/** The M4 branch a session took (B3). */
export type M4Branch = 'social' | 'ethical' | 'both' | 'none';

export const MODULE_IDS: readonly ModuleId[] = ['M0', 'M1', 'M2', 'M3', 'M4', 'unlisted'];
/** The study modules in order (no `unlisted`): funnel rows, chips, cards. */
export const STUDY_MODULES: readonly Exclude<ModuleId, 'unlisted'>[] = ['M0', 'M1', 'M2', 'M3', 'M4'];

export interface AnswerRec {
  questionId: string; sceneVisitId: string; module: ModuleId; scene: string; seq: number;
  phase: Phase; questionText?: string; choice: string; choiceText?: string;
  correct: boolean | null; graded: boolean; attempts: number; finalChoice: string;
  order: number; tSec: number; utcMs: number;
  retries: { attempt: number; value: unknown }[];   // from metrics <questionId>_attempt<N>, sorted by N
  /** schemaVersion 3 (A4): run-wide try number of this visit's first answer (1 = first ever in the run). */
  attempt?: number;
  /** schemaVersion 3 (A4): every try in this visit, from `tries/<n>` (array or object), sorted by n. */
  tries: AnswerTry[];
}
/** One `answers/<q>/tries/<n>` entry (n = run-wide try number). */
export interface AnswerTry { n: number; choice: string; correct: boolean | null; tSec?: number; utcMs?: number }
export interface TaskRec {
  taskId: string; sceneVisitId: string; module: ModuleId; scene: string;
  durationSec: number; success: boolean | null; attempts: number; order: number; tSec: number;
  extra?: Record<string, unknown>;
  /** schemaVersion 3 (A8): TaskError calls + failed results; seconds from task start to the first success (null = never). */
  errors?: number; firstCorrectSec?: number | null; startedTSec?: number;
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
  completed: boolean; completedSource: 'headset' | 'computed' | null;
  requiredMissing: string[]; optionalDone: string[];
  pre: Score | null; post: Score | null; deltaPct: number | null;   // post.pct − pre.pct
  gain: number | null;           // normalized gain (post.pct − pre.pct) / (100 − pre.pct); null when pre missing or pre.pct = 100
  replays: number;               // scene visits with sceneAttempt > 1
  lastScene: string;
  /** Only on a module with a `legacy` block (M4): which layout the completion rule used. */
  version?: M4Version;
}
/** Who set a value by hand (dashboardStatus/), when (server time, epoch ms) and why. */
export interface OverrideMark { by: string; atMs: number; note?: string }
export interface Session {
  runId: string; participantId: string; environment: Env;
  /** Study session shared by retries, from the top-level Unity run row. */
  studySessionId?: string;
  /** The status in effect: status override → all of M0–M4 complete → activity (B4, normalize.ts sessionStatus). */
  status: SessionStatus; endReason?: string; orphan: boolean;   // orphan = no runs/<runId> row
  /** The headset's own run `status` ("recorded"); absent for an orphan. */
  recordedStatus?: RawStatus;
  /** max(run lastHeartbeatAtMs, run lastActivityAtMs, newest scene activity), epoch ms. */
  lastActivityMs?: number;
  /** The run row's `lastHeartbeatAtMs` (Unity A5, every 30 s), epoch ms; absent on every run before A5. With it, the
   *  Live page's "no activity" alert is red and the end reason can read "crash". */
  lastHeartbeatMs?: number;
  /** M4 layout and branch (B3); absent when the session never reached M4. */
  m4Version?: M4Version; m4Branch?: M4Branch;
  /** Scene rows the run lists or the `seq` numbering implies, but that are not in the data (C2, W_MISSING_ROW). */
  missingRows: number;
  startedMs: number; endedMs?: number; durationSec?: number;
  pauseCount: number; pausedTotalSec: number;
  /** App build: run-row `build` (Unity A7), else DEFAULT_BUILD "1.0" (normalize.ts). */
  build: string;
  /** Unity A7 run-row fields; absent when not recorded (every run so far). */
  headsetId?: string; personalization?: boolean; llmAssistant?: boolean;
  /** Run-row `site` (schemaVersion 3: from the study ID's first digit, "unset" for test / no login) and `course`
   *  (always "unset" from the headset; joined later from a survey or a label, D7). */
  site?: string; course?: string;
  // ---- schemaVersion 3 run-row fields (PLAN §15 #5, Unity plan §2.3); every one absent on older runs ----
  schemaVersion?: number;
  /** How the participant id was set: typed | test_code | none | editor (| counter on older runs). Drives the study filter. */
  participantIdSource?: string;
  /** The headset's own dev-trial mark (test code, no login, editor). Not the dashboard flag. */
  headsetDevTrial?: boolean;
  /** The run this one continues ("Continue where you stopped?" = Yes). */
  resumeOf?: string;
  /** `Debug.isDebugBuild`: shown as info only, never makes a dev trial on its own. */
  devBuild?: boolean;
  buildCode?: number; deviceModel?: string;
  /** live | next_launch: who wrote the run's end reason. */
  endRecordedBy?: string;
  currentScene?: string; currentModule?: string;
  /** Last event seq the run reported (events gap check). */
  eventCount?: number;
  /** M4 question set version; absent = the built-in questions. */
  m4QuestionsVersion?: number;
  /** A resumed run's Introduction row that only covers the login panel (§15.3): kept out of M0 and the paths. */
  loginVisit?: SceneVisit;
  modules: Partial<Record<ModuleId, ModuleVisit>>;   // a module without scene visits (not_started) is absent
  sceneVisits: SceneVisit[];     // seq order
  lastScene?: string;
  /** Set when a status override replaced `status` (statusOverride.ts); `statusOriginal` is the computed one. */
  override?: OverrideMark & { statusOriginal: SessionStatus };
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
  | 'W_UNPAIRED_QUESTION' // pre/post question with no partner (§5a.8)
  | 'W_STATUS_MISMATCH'   // the headset says completed but not every module is, or says quit_early but every module is
  | 'W_MISSING_ROW';      // a runs/<id>/scenes entry with no row at its path, or a gap in the scene seq numbers

// ---- Config (src/config/modules.json) ----

export interface ModuleDef {
  id: Exclude<ModuleId, 'unlisted'>; title: string; subtitle: string;
  scenes: string[]; optional: string[]; untracked: string[];
  /**
   * schemaVersion 3 `recordOnlyScenes` (Unity plan §2.7): the scene writes a row and events, but never counts toward
   * completion or optionalMin, and a missing row is no warning (modules.json `recordOnly`, default []).
   */
  recordOnly: string[];
  /** How many optional scenes must be completed (modules.json `optionalMin`, default 1; ignored when `optional` is empty). */
  optionalMin: number;
  /** An older scene layout of the same module still in the data (M4 before the split). */
  legacy?: LegacyLayout;
  /** The steps of the path chart, in order (sessionPath.ts). Absent = one step per scene. */
  steps?: StepDef[];
}
/** scene = one scene; choice = the participant takes one of `scenes`; questions = one question per scene, shown as one step. */
export type StepKind = 'scene' | 'choice' | 'questions';
export interface StepDef {
  id: string; label: string; kind: StepKind; scenes: string[];
  /** choice: a name per scene, in the same order. */
  optionLabels?: string[];
  /** choice: scenes the app doesn't offer yet; shown only when someone visited them. */
  notOffered?: string[];
  /** choice: where the pick itself is recorded: an answer id, and a `results` key as the fallback. */
  pickAnswer?: string; pickResult?: string;
}
/**
 * modules.json `legacy`: a session is in the old layout when it has no visit in any `detectAbsent` scene (a run-row
 * `<module>Version`, e.g. `m4Version`, wins). Old layout complete = ≥ `optionalMin` of `optional` completed AND
 * ≥ 1 answer with phase `requirePhase` in the module.
 */
export interface LegacyLayout { detectAbsent: string[]; optional: string[]; optionalMin: number; requirePhase: Phase | null; steps?: StepDef[] }
/** An explicit pre/post pair (wins over pairing by number); `topic` names what both questions ask, for labels. */
export interface QuestionPairConfig { module: ModuleId; pre: string; post: string; topic?: string }
export interface ModulesConfig {
  /** B4 activity window, in hours (0.5 = 30 min): a session with activity this recent is in progress. Tunable. */
  staleAfterHours: number;
  smallN: number;
  itemAnalysisMinN: number;
  studyTargetSessions: number | null;
  questionPairs: QuestionPairConfig[];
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
