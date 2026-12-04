// Shared pieces for fixture generation: a seeded RNG, the scene/question catalog, and builders that emit
// rows in the exact schemaVersion-2 shape the headsets write (PLAN.md §2). Synthetic data only.
import type { ModuleId, Phase } from '../src/model/types.ts';

// ---- RNG ---------------------------------------------------------------------------------------------------------

export interface Rng { next(): number; int(lo: number, hi: number): number; pick<T>(xs: readonly T[]): T; chance(p: number): boolean; normal(mu?: number, sd?: number): number; hex(n: number): string }

/** mulberry32 — small, fast, deterministic. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: Rng = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (xs) => xs[Math.floor(next() * xs.length)],
    chance: (p) => next() < p,
    normal: (mu = 0, sd = 1) => {
      const u = 1 - next(), v = next();
      return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    hex: (n) => Array.from({ length: n }, () => Math.floor(next() * 16).toString(16)).join(''),
  };
  return rng;
}

// ---- Catalog -----------------------------------------------------------------------------------------------------

export interface ChoiceDef { id: string; text: string }
export interface QuestionDef {
  id: string; phase: Phase; text: string; choices: ChoiceDef[];
  correct: string | null;        // null = ungraded
  difficulty: number;            // logit offset; higher = harder
  retryFlow?: boolean;           // M2/M3 directors: retries allowed, write <id>_attempt<N> metrics
}
export interface TaskDef { id: string; meanSec: number; successP: number }
export interface SceneDef {
  scene: string; module: ModuleId; meanSec: number;
  questions?: QuestionDef[]; tasks?: TaskDef[];
  metrics?: (rng: Rng) => Record<string, unknown>;
  results?: (rng: Rng) => Record<string, unknown>;
}

const abcd = (texts: [string, string, string, string]): ChoiceDef[] => texts.map((text, i) => ({ id: 'abcd'[i], text }));

function q(id: string, phase: Phase, text: string, choices: [string, string, string, string], correct: string, difficulty: number, retryFlow = false): QuestionDef {
  return { id, phase, text, choices: abcd(choices), correct, difficulty, ...(retryFlow ? { retryFlow } : {}) };
}

// Pre and post ask the same topic (so V10 can pair `…pre1_x` with `…post1_x`).
const M1_TOPICS: [string, string, [string, string, string, string], string, number][] = [
  ['lifting_posture', 'Which posture is safest when lifting a block?', ['Bend at the waist', 'Bend the knees, straight back', 'Twist while lifting', 'Lift with arms only'], 'b', -0.6],
  ['back_injury', 'Which task puts most load on the lower back?', ['Overhead drilling', 'Repeated floor-level lifting', 'Walking on scaffolds', 'Measuring drywall'], 'b', 0.1],
  ['reba_purpose', 'What does a REBA score estimate?', ['Task duration', 'Tool weight', 'Ergonomic risk of a posture', 'Worker experience'], 'c', 0.5],
];
const M2_TOPICS: [string, string, [string, string, string, string], string, number][] = [
  ['sensor_types', 'Which sensor measures muscle activity?', ['IMU', 'EMG', 'Load cell', 'Thermometer'], 'b', 0.2],
  ['imu_placement', 'Where should an IMU go to track trunk flexion?', ['Wrist', 'Ankle', 'Upper back', 'Helmet strap'], 'c', 0.6],
  ['emg_signal', 'A rising EMG amplitude usually means…', ['Less effort', 'More muscle effort', 'Sensor fell off', 'Lower heart rate'], 'b', -0.2],
];
const M3_TOPICS: [string, string, [string, string, string, string], string, number][] = [
  ['exo_types', 'A passive back exoskeleton is powered by…', ['Motors', 'Springs or elastic bands', 'Hydraulics', 'Batteries'], 'b', 0.3],
  ['fit_adjust', 'Before using an exoskeleton you should first…', ['Remove your harness', 'Adjust it to your body size', 'Run to warm it up', 'Lubricate the joints'], 'b', -0.4],
  ['task_match', 'Which task benefits most from a shoulder exoskeleton?', ['Overhead drywall work', 'Driving a forklift', 'Reading drawings', 'Walking inspections'], 'a', 0.4],
];
const M4_TOPICS: [string, string, [string, string, string, string], string, number][] = [
  ['data_privacy', 'Who should see sensor data recorded on site?', ['Anyone on site', 'Only people the worker agreed to', 'Social media', 'Insurance companies by default'], 'b', -0.1],
  ['job_displacement', 'Exoskeletons on construction sites are mainly meant to…', ['Replace workers', 'Reduce strain on workers', 'Slow work down', 'Track workers\' location'], 'b', 0.2],
];

const prePost = (prefix: string, topics: typeof M1_TOPICS, phase: 'pre' | 'post', n: number, retryFlow: boolean): QuestionDef => {
  const [topic, text, choices, correct, diff] = topics[n - 1];
  return q(`${prefix}${phase}${n}_${topic}`, phase, text, choices, correct, diff, retryFlow);
};

export const TRADES = ['Masonry', 'Electrician', 'Drywall', 'Carpentry', 'Laborers'] as const;
const REBA_PART = (id: string, text: string): QuestionDef => ({
  id, phase: 'in_module', text, correct: null, difficulty: 0,
  choices: [1, 2, 3, 4].map((n) => ({ id: String(n), text: `${n} point${n > 1 ? 's' : ''}` })),
});

function tradeScene(trade: string): SceneDef {
  return {
    scene: trade, module: 'M1', meanSec: 240,
    questions: [REBA_PART('m1_reba_trunk', 'REBA: trunk score'), REBA_PART('m1_reba_neck', 'REBA: neck score'), REBA_PART('m1_reba_legs', 'REBA: legs score')],
    metrics: (rng) => ({ reba_score_total: rng.int(2, 11), reba_risk_level: rng.pick(['low', 'medium', 'high']) }),
  };
}

export const SCENES: Record<string, SceneDef> = Object.fromEntries(([
  { scene: 'Introduction', module: 'M0', meanSec: 300,
    tasks: [{ id: 'intro_grab_tool', meanSec: 40, successP: 0.97 }, { id: 'intro_teleport', meanSec: 30, successP: 0.95 }, { id: 'intro_menu', meanSec: 20, successP: 0.99 }] },
  { scene: 'Masonry Pre-Test', module: 'M1', meanSec: 150, questions: [1, 2, 3].map((n) => prePost('m1_', M1_TOPICS, 'pre', n, false)) },
  { scene: 'M1 - Start', module: 'M1', meanSec: 60,
    questions: [{ id: 'm1_reba_activity', phase: 'in_module', text: 'Which trade do you want to assess?', correct: null, difficulty: 0, choices: TRADES.map((t) => ({ id: t.toLowerCase(), text: t })) }],
    metrics: (rng) => ({ intro_video_watched: rng.chance(0.8) }) },
  ...TRADES.map(tradeScene),
  { scene: 'M1 - ExoskeletonLearning', module: 'M1', meanSec: 420,
    tasks: [1, 2, 3].map((n) => ({ id: `exo_station_${n}`, meanSec: 90, successP: 0.85 })),
    results: (rng) => ({ stationsDone: 3, exoComfort: rng.int(1, 5) }) },
  { scene: 'Drywall Post Test', module: 'M1', meanSec: 150, questions: [1, 2, 3].map((n) => prePost('m1_', M1_TOPICS, 'post', n, false)) },
  ...[1, 2, 3].map((n): SceneDef => ({ scene: `M2 - PreQuestion${n}`, module: 'M2', meanSec: 45, questions: [prePost('m2_', M2_TOPICS, 'pre', n, true)] })),
  ...[1, 2, 3].map((n): SceneDef => ({ scene: `M2 - PostQuestion${n}`, module: 'M2', meanSec: 45, questions: [prePost('m2_', M2_TOPICS, 'post', n, true)] })),
  ...[1, 2, 3].map((n): SceneDef => ({ scene: `M3 - PreQuestion${n}`, module: 'M3', meanSec: 45, questions: [prePost('m3_', M3_TOPICS, 'pre', n, true)] })),
  ...[1, 2, 3].map((n): SceneDef => ({ scene: `M3 - PostQuestion${n}`, module: 'M3', meanSec: 45, questions: [prePost('m3_', M3_TOPICS, 'post', n, true)] })),
  { scene: 'SocialIssues', module: 'M4', meanSec: 360,
    questions: [1, 2].map((n) => prePost('', M4_TOPICS, 'pre', n, false)),
    tasks: [1, 2, 3].map((n) => ({ id: `fit_step_${n}`, meanSec: 60, successP: 0.9 })) },
  { scene: 'EthicalIssues', module: 'M4', meanSec: 300,
    questions: [...[1, 2].map((n) => prePost('', M4_TOPICS, 'post', n, false)),
      { id: 'm4_opinion_exo_mandatory', phase: 'in_module', text: 'Should exoskeletons be mandatory on site?', correct: null, difficulty: 0,
        choices: [{ id: 'agree', text: 'Agree' }, { id: 'neutral', text: 'Neutral' }, { id: 'disagree', text: 'Disagree' }] }] },
] satisfies SceneDef[]).map((s) => [s.scene, s]));

export function sceneDef(scene: string): SceneDef {
  const d = SCENES[scene];
  if (!d) throw new Error(`unknown scene ${scene}`);
  return d;
}

// ---- Row builders ------------------------------------------------------------------------------------------------

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };

export const iso = (ms: number): string => new Date(ms).toISOString();

export function snake(s: string): string {
  return s.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function groupKeyOf(module: ModuleId, scene: string): string {
  return module === 'unlisted' ? `unlisted_${scene.replace(/[^A-Za-z0-9]/g, '')}` : `module${module.slice(1)}_${snake(scene)}`;
}

export const sceneKeyOf = (scene: string): string => scene.replace(/[^A-Za-z0-9]/g, '');
export const nn = (seq: number): string => String(seq).padStart(2, '0');

export function runIdAt(ms: number, suffix: string): string {
  return `${iso(ms).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}_${suffix}`;
}

export interface AnswerSpec {
  phase: Phase; questionText?: string; choice: string; choiceText?: string; correct: boolean | null; graded: boolean;
  attempts?: number; finalChoice?: string; order: number; tSec: number;
}
export interface TaskSpec { durationSec: number; success: boolean | null; attempts?: number; order: number; tSec: number; extra?: Obj }

export interface SceneRowSpec {
  runId: string; participantId: string; environment: 'device' | 'editor'; seq: number;
  module: ModuleId; scene: string; sceneAttempt?: number; previousAttempt?: string;
  entry: string; status: 'in_progress' | 'completed' | 'quit_early'; endReason?: string;
  startedMs: number; endedMs?: number; lastActivityMs?: number;
  answers?: Record<string, AnswerSpec>; tasks?: Record<string, TaskSpec>; metrics?: Obj; results?: Obj;
}

export function answerJson(a: AnswerSpec, startedMs: number): Obj {
  const utc = startedMs + a.tSec * 1000;
  const o: Obj = { phase: a.phase };
  if (a.questionText) o.questionText = a.questionText;
  o.choice = a.choice;
  if (a.choiceText) o.choiceText = a.choiceText;
  Object.assign(o, {
    correct: a.correct, graded: a.graded, attempts: a.attempts ?? 1, finalChoice: a.finalChoice ?? a.choice,
    order: a.order, tSec: a.tSec, utc: iso(utc), lastUtc: iso(utc + ((a.attempts ?? 1) - 1) * 8000),
  });
  return o;
}

export function taskJson(t: TaskSpec, startedMs: number): Obj {
  const utc = startedMs + t.tSec * 1000;
  const o: Obj = { durationSec: t.durationSec, success: t.success, attempts: t.attempts ?? 1, order: t.order, tSec: t.tSec, utc: iso(utc), lastUtc: iso(utc + t.durationSec * 1000) };
  if (t.extra) o.extra = t.extra;
  return o;
}

/** One scene row: `virle/<groupKey>/<runId>_<NN>`. Returns [groupKey, rowKey, row]. */
export function sceneRow(s: SceneRowSpec): [string, string, Obj] {
  const groupKey = groupKeyOf(s.module, s.scene);
  const key = `${s.runId}_${nn(s.seq)}`;
  const lastActivity = s.lastActivityMs ?? s.endedMs ?? s.startedMs;
  const row: Obj = {
    participantId: s.participantId, runId: s.runId, sessionId: key, seq: s.seq,
    module: s.module, scene: s.scene, environment: s.environment, schemaVersion: 2,
    sceneAttempt: s.sceneAttempt ?? 1,
  };
  if (s.previousAttempt) row.previousAttempt = s.previousAttempt;
  row.entry = s.entry;
  row.status = s.status;
  if (s.endReason) row.endReason = s.endReason;
  row.startedUtc = iso(s.startedMs);
  row.startedAtMs = s.startedMs;
  if (s.endedMs !== undefined) {
    row.endedUtc = iso(s.endedMs);
    row.endedAtMs = s.endedMs;
    row.durationSec = Math.round((s.endedMs - s.startedMs) / 100) / 10;
  }
  row.lastActivityUtc = iso(lastActivity);
  row.lastActivityAtMs = lastActivity;
  row.lastSyncAtMs = lastActivity + 1200;
  if (s.answers && Object.keys(s.answers).length) row.answers = Object.fromEntries(Object.entries(s.answers).map(([id, a]) => [id, answerJson(a, s.startedMs)]));
  if (s.tasks && Object.keys(s.tasks).length) row.tasks = Object.fromEntries(Object.entries(s.tasks).map(([id, t]) => [id, taskJson(t, s.startedMs)]));
  if (s.metrics && Object.keys(s.metrics).length) row.metrics = s.metrics;
  if (s.results) row.results = s.results;
  return [groupKey, key, row];
}

export interface RunSpec {
  runId: string; participantId: string; environment: 'device' | 'editor';
  status: 'in_progress' | 'completed' | 'quit_early'; endReason?: string;
  startedMs: number; endedMs?: number; lastActivityMs: number;
  pauseCount?: number; pausedTotalSec?: number; segmentCount?: number;
  modulesCompleted?: ModuleId[];
}

/** The run row `virle/runs/<runId>`, with its scenes index built from the scene rows. */
export function runRow(r: RunSpec, rows: [string, string, Obj][]): Obj {
  const row: Obj = {
    participantId: r.participantId, runId: r.runId, environment: r.environment, schemaVersion: 2, status: r.status,
  };
  if (r.endReason) row.endReason = r.endReason;
  row.startedUtc = iso(r.startedMs);
  row.startedAtMs = r.startedMs;
  if (r.endedMs !== undefined) {
    row.endedUtc = iso(r.endedMs);
    row.endedAtMs = r.endedMs;
    row.durationSec = Math.round((r.endedMs - r.startedMs) / 1000);
  }
  Object.assign(row, {
    pauseCount: r.pauseCount ?? 0, pausedTotalSec: r.pausedTotalSec ?? 0, segmentCount: r.segmentCount ?? 1,
    lastActivityUtc: iso(r.lastActivityMs), lastActivityAtMs: r.lastActivityMs, lastSyncAtMs: r.lastActivityMs + 1500,
    localLogFolder: `ViRLE/${r.runId}`,
  });
  if (r.modulesCompleted?.length) row.modulesCompleted = Object.fromEntries(r.modulesCompleted.map((m) => [m, true]));
  const attempts: Record<string, number> = {};
  for (const [, , sr] of rows) {
    const scene = String(sr.scene);
    attempts[scene] = Math.max(attempts[scene] ?? 0, Number(sr.sceneAttempt));
  }
  const replayed = Object.fromEntries(Object.entries(attempts).filter(([, n]) => n > 1));
  if (Object.keys(replayed).length) row.sceneAttempts = replayed;
  if (rows.length) {
    row.scenes = Object.fromEntries(rows.map(([g, k, sr]) => [
      `${nn(Number(sr.seq))}_${sceneKeyOf(String(sr.scene))}`,
      { path: `${g}/${k}`, module: sr.module, scene: sr.scene, sceneAttempt: sr.sceneAttempt, entry: sr.entry, status: sr.status, startedUtc: sr.startedUtc },
    ]));
  }
  return row;
}

/** Adds rows into a `virle` node. */
export function addRows(virle: Obj, runId: string, run: Obj | null, rows: [string, string, Obj][]): void {
  if (run) {
    const runs = (virle.runs ??= {}) as Obj;
    runs[runId] = run;
  }
  for (const [g, k, row] of rows) {
    const group = (virle[g] ??= {}) as Obj;
    group[k] = row;
  }
}
