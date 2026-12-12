// Writes a synthetic `virle` export in the exact schemaVersion-2 shape (PLAN.md §2).
//   npx tsx scripts/make-fixture.ts --sessions 200 --seed 1        → fixtures/synthetic-200.json
//   options: --out <path>  --pretty
//   --builds 1.0,1.1   round-robin app builds (D7 filters). The first build is left off the run row (as every run before
//                      Unity A7: normalize reads it as "1.0"); runs of the other builds also get the A7 fields
//                      headsetId, personalization and llmAssistant. Without it the output is unchanged.
// Deterministic for a given (sessions, seed). Synthetic data only: never put real exports in fixtures/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModuleId } from '../src/model/types.ts';
import {
  TRADES, addRows, makeRng, runIdAt, runRow, sceneDef, sceneRow,
  type AnswerSpec, type Obj, type Rng, type SceneRowSpec, type TaskSpec, SCENES,
} from './fixture-lib.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---- CLI ---------------------------------------------------------------------------------------------------------

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const SESSIONS = Number(arg('sessions') ?? 200);
const SEED = Number(arg('seed') ?? 1);
const OUT = resolve(ROOT, arg('out') ?? `fixtures/synthetic-${SESSIONS}.json`);
const PRETTY = process.argv.includes('--pretty');
const BUILDS = arg('builds')?.split(',').map((b) => b.trim()).filter(Boolean) ?? [];
if (!Number.isInteger(SESSIONS) || SESSIONS < 1 || !Number.isInteger(SEED)) {
  console.error('usage: make-fixture.ts --sessions <n ≥ 1> --seed <int> [--out path] [--pretty]');
  process.exit(1);
}

// ---- Tunables ----------------------------------------------------------------------------------------------------

const STUDY_START_MS = Date.UTC(2026, 9, 5);      // 2026-10-05
const STUDY_DAYS = 57;                            // → 2026-11-30
const EDITOR_P = 0.08;                            // share of editor runs
const QUIT_HAZARD = 0.012;                        // per scene: leaves the app mid-scene
const KILLED_P = 0.03;                            // app killed: run and last row stay in_progress
const HEADSET_FLAG_P = 0.85;                      // headset writes modulesCompleted[M] for a finished module
const M4_REPLAY_P = 0.12;                         // Replay pressed in EthicalIssues → SocialIssues attempt 2
const EXO_REPLAY_P = 0.05;                        // ExoskeletonLearning replayed from the menu
const POST_BOOST = 0.9;                           // logit boost on post questions (learning)

// ---- Consistency check with modules.json --------------------------------------------------------------------------

const modulesJson = JSON.parse(readFileSync(resolve(ROOT, 'src/config/modules.json'), 'utf8')) as {
  modules: { id: string; scenes: string[]; untracked: string[] }[];
};
for (const s of Object.values(SCENES)) {
  const m = modulesJson.modules.find((x) => x.id === s.module);
  if (!m?.scenes.includes(s.scene) || m.untracked.includes(s.scene)) throw new Error(`catalog scene "${s.scene}" is not a tracked ${s.module} scene in modules.json`);
}

// ---- Simulation --------------------------------------------------------------------------------------------------

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));
const lognormalSec = (rng: Rng, mean: number): number => Math.max(5, Math.round(mean * Math.exp(rng.normal(0, 0.35)) * 10) / 10);

interface Step { scene: string; module: ModuleId; entry: string; attempt: number; previous?: string }

function plan(rng: Rng, editor: boolean): Step[] {
  const steps: Step[] = [];
  const add = (scene: string, entry = 'next_scene'): void => {
    const attempt = steps.filter((s) => s.scene === scene).length + 1;
    steps.push({ scene, module: sceneDef(scene).module, entry: steps.length === 0 ? 'first_scene' : entry, attempt });
  };
  add('Introduction');
  add('Masonry Pre-Test');
  add('M1 - Start');
  const nTrades = rng.chance(0.6) ? 1 : rng.chance(0.75) ? 2 : 3;
  const shuffled: string[] = [...TRADES];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = rng.int(0, i); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  const trades = shuffled.slice(0, nTrades);
  for (const t of TRADES) if (trades.includes(t)) add(t);
  add('M1 - ExoskeletonLearning');
  if (rng.chance(EXO_REPLAY_P)) add('M1 - ExoskeletonLearning', 'menu_play');
  add('Drywall Post Test');
  for (const m of ['M2', 'M3']) {
    for (const n of [1, 2, 3]) add(`${m} - PreQuestion${n}`);
    for (const n of [1, 2, 3]) add(`${m} - PostQuestion${n}`);
  }
  add('SocialIssues');
  add('EthicalIssues');
  if (rng.chance(M4_REPLAY_P)) { add('SocialIssues', 'replay'); add('EthicalIssues'); }
  if (editor) {
    // editor runs: jump straight to a random scene and stop after a few
    const start = rng.int(0, steps.length - 3);
    return steps.slice(start, start + rng.int(1, 4)).map((st, i, cut) => ({
      ...st,
      entry: i === 0 ? 'debug_jump' : st.entry,
      attempt: cut.slice(0, i + 1).filter((x) => x.scene === st.scene).length,
    }));
  }
  return steps;
}

function answerFor(rng: Rng, q: NonNullable<ReturnType<typeof sceneDef>['questions']>[number], ability: number, order: number, tSec: number): { spec: AnswerSpec; retries: Obj } {
  const pickWrong = (): string => {
    const wrong = q.choices.filter((c) => c.id !== q.correct);
    // first distractor is the tempting one (weight 3 : 1 : 1)
    const w = wrong.map((_, i) => (i === 0 ? 3 : 1));
    let r = rng.next() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < wrong.length; i++) { r -= w[i]; if (r <= 0) return wrong[i].id; }
    return wrong[wrong.length - 1].id;
  };
  const text = (id: string): string | undefined => q.choices.find((c) => c.id === id)?.text;
  if (q.correct === null) {
    const choice = rng.pick(q.choices).id;
    return { spec: { phase: q.phase, questionText: q.text, choice, choiceText: text(choice), correct: null, graded: false, order, tSec }, retries: {} };
  }
  const pCorrect = sigmoid(ability - q.difficulty + (q.phase === 'post' ? POST_BOOST : 0));
  const right = rng.chance(pCorrect);
  const first = right ? q.correct : pickWrong();
  let attempts = 1;
  let final = first;
  const retries: Obj = {};
  if (!right && q.retryFlow) {
    // M2/M3 directors let people retry until right (max 3); each try is logged as <id>_attempt<N>
    attempts = rng.chance(0.7) ? 2 : 3;
    final = q.correct;
    for (let n = 1; n <= attempts; n++) {
      const choice = n === attempts ? q.correct : n === 1 ? first : pickWrong();
      retries[`${q.id}_attempt${n}`] = { choice, correct: choice === q.correct, tSec: Math.round((tSec + (n - 1) * 8) * 10) / 10 };
    }
  }
  return { spec: { phase: q.phase, questionText: q.text, choice: first, choiceText: text(first), correct: right, graded: true, attempts, finalChoice: final, order, tSec }, retries };
}

function simulateRun(rng: Rng, index: number, virle: Obj): void {
  const editor = rng.chance(EDITOR_P);
  const day = rng.int(0, STUDY_DAYS - 1);
  const startMs = STUDY_START_MS + day * 86_400_000 + rng.int(14 * 3600, 22 * 3600) * 1000 + rng.int(0, 999);
  const runId = runIdAt(startMs, rng.hex(4));
  const steps = plan(rng, editor);
  const pending = !editor && rng.chance(0.02);
  const participantId = editor ? 'Editor' : pending ? 'pending' : `User${index + 1}`;
  const environment = editor ? 'editor' : 'device';
  const ability = rng.normal(0.3, 0.8);

  // How does the run end? quit at scene k (hazard), killed at scene k, or finished.
  let endAt = steps.length;
  let ending: 'finished' | 'quit' | 'killed' = 'finished';
  for (let i = 0; i < steps.length; i++) if (rng.chance(QUIT_HAZARD)) { endAt = i; ending = 'quit'; break; }
  if (ending === 'finished' && rng.chance(KILLED_P)) { endAt = rng.int(1, steps.length - 1); ending = 'killed'; }
  if (pending && ending === 'finished') { endAt = 0; ending = 'quit'; }   // "pending" = left before naming
  const quitReason = rng.chance(0.6) ? 'new_participant' : 'app_closed';

  const rows: [string, string, Obj][] = [];
  const pathOf = new Map<string, string>();     // scene → path of its latest attempt
  let t = startMs + rng.int(5, 30) * 1000;
  let pauseCount = 0, pausedTotalSec = 0;
  const doneScenes: string[] = [];

  for (let i = 0; i <= Math.min(endAt, steps.length - 1); i++) {
    const st = steps[i];
    const def = sceneDef(st.scene);
    const seq = i + 1;
    const isLast = i === endAt;               // the scene the run ends in (not finished)
    const fullSec = lognormalSec(rng, def.meanSec);
    const sec = isLast ? Math.round(fullSec * rng.next() * 10) / 10 : fullSec;
    const status: SceneRowSpec['status'] = isLast ? (ending === 'killed' ? 'in_progress' : 'quit_early') : 'completed';

    const answers: Record<string, AnswerSpec> = {};
    const metrics: Obj = {};
    const tasks: Record<string, TaskSpec> = {};
    let order = 0;
    for (const qd of def.questions ?? []) {
      const tSec = Math.round((10 + order * 20 + rng.next() * 10) * 10) / 10;
      if (isLast && tSec > sec) break;
      const { spec, retries } = answerFor(rng, qd, ability, order + 1, tSec);
      answers[qd.id] = spec;
      Object.assign(metrics, retries);
      order++;
    }
    let tt = 5;
    for (const td of def.tasks ?? []) {
      const d = lognormalSec(rng, td.meanSec);
      if (isLast && tt + d > sec) break;
      const success = rng.chance(td.successP);
      tasks[td.id] = { durationSec: d, success, attempts: success ? 1 : rng.int(2, 3), order: Object.keys(tasks).length + 1, tSec: Math.round(tt * 10) / 10 };
      tt += d + 3;
    }
    if (!isLast) Object.assign(metrics, def.metrics?.(rng) ?? {});

    const spec: SceneRowSpec = {
      runId, participantId, environment, seq, module: st.module, scene: st.scene,
      sceneAttempt: st.attempt, previousAttempt: st.attempt > 1 ? pathOf.get(st.scene) : undefined,
      entry: st.entry, status,
      endReason: status === 'completed' ? (i === steps.length - 1 ? 'finished' : 'left_scene') : status === 'quit_early' ? quitReason : undefined,
      startedMs: t,
      endedMs: status === 'in_progress' ? undefined : t + sec * 1000,
      lastActivityMs: t + sec * 1000,
      answers, tasks, metrics,
      results: !isLast ? def.results?.(rng) as Obj | undefined : undefined,
    };
    const row = sceneRow(spec);
    rows.push(row);
    pathOf.set(st.scene, `${row[0]}/${row[1]}`);
    if (status === 'completed') doneScenes.push(st.scene);
    t += sec * 1000 + rng.int(4, 20) * 1000;
    if (rng.chance(0.04)) { const p = rng.int(20, 240); pauseCount++; pausedTotalSec += p; t += p * 1000; }
  }

  const lastActivityMs = Math.max(...rows.map(([, , r]) => Number(r.lastActivityAtMs)));
  // headset flags: a module is flagged when its last tracked scene was finished
  const flagged: ModuleId[] = [];
  const lastOf: Partial<Record<ModuleId, string>> = { M0: 'Introduction', M1: 'Drywall Post Test', M2: 'M2 - PostQuestion3', M3: 'M3 - PostQuestion3', M4: 'EthicalIssues' };
  for (const [m, scene] of Object.entries(lastOf) as [ModuleId, string][]) {
    if (doneScenes.includes(scene) && rng.chance(HEADSET_FLAG_P)) flagged.push(m);
  }

  const run = runRow({
    runId, participantId, environment,
    status: ending === 'finished' ? 'completed' : ending === 'quit' ? 'quit_early' : 'in_progress',
    endReason: ending === 'finished' ? 'finished' : ending === 'quit' ? quitReason : undefined,
    startedMs: startMs,
    endedMs: ending === 'killed' ? undefined : lastActivityMs + rng.int(1, 5) * 1000,
    lastActivityMs,
    pauseCount, pausedTotalSec, segmentCount: 1,
    modulesCompleted: flagged,
  }, rows);
  if (BUILDS.length > 1 && index % BUILDS.length > 0) {
    // Index-based, not rng-based: the rest of the fixture stays identical to a run without --builds.
    Object.assign(run, { build: BUILDS[index % BUILDS.length], headsetId: `Quest-0${(index % 3) + 1}`, personalization: (index >> 1) % 2 === 0, llmAssistant: index % 3 === 1 });
  }
  addRows(virle, runId, run, rows);
}

const rng = makeRng(SEED);
const virle: Obj = { userCounter: 0 };
for (let i = 0; i < SESSIONS; i++) simulateRun(rng, i, virle);
virle.userCounter = SESSIONS;

mkdirSync(dirname(OUT), { recursive: true });
const text = JSON.stringify({ virle }, null, PRETTY ? 2 : undefined);
writeFileSync(OUT, text + '\n');
const rowCount = Object.entries(virle).filter(([k]) => k !== 'runs' && k !== 'userCounter').reduce((n, [, g]) => n + Object.keys(g as Obj).length, 0);
console.log(`wrote ${OUT}: ${SESSIONS} runs, ${rowCount} scene rows, ${(text.length / 1e6).toFixed(2)} MB (seed ${SEED})`);
