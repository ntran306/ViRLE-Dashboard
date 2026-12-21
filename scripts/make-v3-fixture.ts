// Writes fixtures/synthetic-v3.json: a small schemaVersion 3 dataset (virle + virleEvents + virleParticipants) for
// the participant page (B8), the event log and the v3 session fields. `npm run fixture:v3`, then `npm run dev:v3`.
// Synthetic only (git-ignored like every fixtures/synthetic-*.json); study IDs are valid 6-digit Luhn IDs.
//
//   104521  run A (12-19): typed, M0 + part of M1, ended by a crash the next launch recorded; event seqs 5, 9–10 missing
//           run B (12-20): resumes A: login row, M2, M4 (Pre picks social then ethical, EthicalIssues, Post)
//           run C (12-20): a headset dev trial (devTrial true), hidden on the participant page by default
//           run D (12-21): in the participant index only (not synced into virle/ yet)
//   999999  the test code: a dev trial                      nologin  no login (source none): a dev trial
//   User15  an old schemaVersion 2 run (no index, no events)
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addRows, iso, runIdAt, runRow, sceneRow, type AnswerSpec, type Obj, type SceneRowSpec } from './fixture-lib.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'fixtures/synthetic-v3.json');
const MIN = 60_000;
const PID = '104521';
const BUILD = '1.0.0+20261219.abc1234';
const HEADSET = 'Quest-02';

type Row = [string, string, Obj];
type SceneSpec = Omit<SceneRowSpec, 'runId' | 'participantId' | 'environment' | 'seq' | 'startedMs' | 'endedMs'> & { min: number; durMin?: number };

const virle: Obj = {};
const virleEvents: Obj = {};
const virleParticipants: Obj = {};

const ans = (phase: AnswerSpec['phase'], choice: string, correct: boolean | null, order: number, tSec: number): AnswerSpec =>
  ({ phase, choice, correct, graded: correct !== null, order, tSec });

/** Builds one run: rows from `scenes` (minutes after start), the run row with v3 fields, and its event log. */
function addRun(o: {
  suffix: string; startMs: number; participantId: string; v3: Obj; scenes: SceneSpec[];
  status: 'in_progress' | 'completed' | 'quit_early'; endReason?: string; endRecordedBy?: string;
  heartbeatMin?: number; dropEvents?: number[]; index?: Obj; rowPatch?: (seq: number, row: Obj) => void;
}): string {
  const runId = runIdAt(o.startMs, o.suffix);
  const rows: Row[] = o.scenes.map((s, i) => {
    const startedMs = o.startMs + s.min * MIN;
    const endedMs = s.status === 'in_progress' ? undefined : startedMs + (s.durMin ?? 3) * MIN;
    const r = sceneRow({ ...s, runId, participantId: o.participantId, environment: 'device', seq: i + 1, startedMs, ...(endedMs ? { endedMs } : {}) });
    r[2].schemaVersion = 3;
    Object.assign(r[2], { build: BUILD, headsetId: HEADSET });
    o.rowPatch?.(i + 1, r[2]);
    return r;
  });
  const last = rows[rows.length - 1][2];
  const lastActivityMs = Number(last.lastActivityAtMs);
  const run = runRow({
    runId, participantId: o.participantId, environment: 'device', status: o.status, startedMs: o.startMs, lastActivityMs,
    ...(o.endReason ? { endReason: o.endReason, endedMs: lastActivityMs } : {}),
  }, rows);

  // Event log: run_start, login, scene_enter/exit per row, a heartbeat, run_end. Keys "000001"….
  const events: Obj[] = [];
  const ev = (event: string, atMs: number, data: Obj, scene?: Obj) => events.push({ event, headsetMs: atMs, headsetUtc: iso(atMs), serverMs: atMs + 900, ...(scene ?? {}), data });
  ev('run_start', o.startMs, { entry: o.v3.resumeOf ? 'resume' : 'first_launch', ...(o.v3.resumeOf ? { resumeOf: o.v3.resumeOf as string } : {}), devTrial: o.v3.devTrial === true });
  for (const [g, k, r] of rows) {
    const scene: Obj = { module: r.module, scene: r.scene, sceneRow: `${g}/${k}`, sceneAttempt: r.sceneAttempt };
    ev('scene_enter', Number(r.startedAtMs), { entry: String(r.entry), tracked: true }, scene);
    if (r.module === 'M0') ev('login', Number(r.startedAtMs) + 15_000, { source: String(o.v3.participantIdSource ?? 'typed'), resumed: !!o.v3.resumeOf }, scene);
    for (const [taskId, t] of Object.entries((r.tasks ?? {}) as Obj)) {
      const errs = Number((t as Obj).errors ?? 0);
      for (let e = 0; e < errs; e++) ev('task_error', Number(r.startedAtMs) + (20 + e) * 1000, { taskId, code: 'wrong_spot' }, scene);
      ev('task', Number(r.startedAtMs) + 40_000, { taskId, success: (t as Obj).success, errors: errs }, scene);
    }
    for (const [questionId, a] of Object.entries((r.answers ?? {}) as Obj)) {
      if (questionId === 'm4_branch') ev('m4_branch', Number(r.startedAtMs) + 50_000, { choice: (a as Obj).choice }, scene);
      else ev('answer', Number(r.startedAtMs) + 30_000, { questionId, phase: (a as Obj).phase, choice: (a as Obj).choice, correct: (a as Obj).correct }, scene);
    }
    // Halfway through the scene, so it falls between scene_enter and scene_exit.
    if (o.heartbeatMin !== undefined) ev('heartbeat', (Number(r.startedAtMs) + Number(r.lastActivityAtMs)) / 2, { uptimeSec: 60, batteryLevel: 0.8, online: true, queued: 0 }, scene);
    ev('scene_exit', Number(r.lastActivityAtMs), { status: String(r.status), ...(r.durationSec !== undefined ? { durationSec: r.durationSec } : {}) }, scene);
  }
  if (o.endReason) ev('run_end', lastActivityMs, { status: o.status, endReason: o.endReason, recordedBy: o.endRecordedBy ?? 'live' });
  const log: Obj = {};
  events.forEach((e, i) => {
    const seq = i + 1;
    if (!o.dropEvents?.includes(seq)) log[String(seq).padStart(6, '0')] = { ...e, seq, runId, participantId: o.participantId, schemaVersion: 3, build: BUILD, headsetId: HEADSET };
  });
  virleEvents[runId] = log;

  Object.assign(run, { schemaVersion: 3, build: BUILD, buildCode: 12, headsetId: HEADSET, deviceModel: 'Quest 3', devBuild: false, eventCount: events.length, ...o.v3 });
  if (o.endRecordedBy) run.endRecordedBy = o.endRecordedBy;
  if (o.heartbeatMin !== undefined) Object.assign(run, { lastHeartbeatAtMs: o.startMs + o.heartbeatMin * MIN, lastHeartbeatUtc: iso(o.startMs + o.heartbeatMin * MIN) });
  addRows(virle, runId, run, rows);
  if (o.index) {
    const p = ((virleParticipants[o.participantId] ??= { runs: {} }) as Obj).runs as Obj;
    p[runId] = { startedAtMs: o.startMs, build: BUILD, headsetId: HEADSET, site: '1', ...o.index };
  }
  return runId;
}

// ---- 104521 ------------------------------------------------------------------------------------------------------
const A0 = Date.UTC(2026, 11, 19, 14, 0);
const runA = addRun({
  suffix: '0a1b', startMs: A0, participantId: PID, status: 'quit_early', endReason: 'crash', endRecordedBy: 'next_launch',
  v3: { participantIdSource: 'typed', devTrial: false, site: '1', course: 'unset', m4Version: 'new' },
  dropEvents: [5, 9, 10], index: { devTrial: false },
  scenes: [
    { module: 'M0', scene: 'Introduction', entry: 'first_scene', status: 'completed', min: 0, durMin: 4 },
    { module: 'M1', scene: 'Masonry Pre-Test', entry: 'next_scene', status: 'completed', min: 5, durMin: 3,
      answers: { pre1_lifting: ans('pre', 'bend_knees', true, 1, 12), pre2_exo_fit: ans('pre', 'loose_straps', false, 2, 31), pre3_breaks: ans('pre', 'every_hour', true, 3, 47) } },
    { module: 'M1', scene: 'M1 - Start', entry: 'next_scene', status: 'completed', min: 9, durMin: 2 },
    { module: 'M1', scene: 'Masonry', entry: 'next_scene', status: 'quit_early', endReason: 'app_closed', min: 12, durMin: 6,
      tasks: { m1_lift_block: { durationSec: 48, success: true, attempts: 2, order: 1, tSec: 20 } } },
  ],
  rowPatch: (seq, row) => {
    if (seq === 2) ((row.answers as Obj).pre2_exo_fit as Obj).tries = { 1: { choice: 'tight_straps', correct: false, tSec: 22 }, 2: { choice: 'loose_straps', correct: false, tSec: 31 } };
    if (seq === 2) ((row.answers as Obj).pre2_exo_fit as Obj).attempt = 2;
    if (seq === 4) Object.assign((row.tasks as Obj).m1_lift_block as Obj, { errors: 1, firstCorrectSec: 41.5 });
  },
});

const B0 = Date.UTC(2026, 11, 20, 15, 0);
addRun({
  suffix: 'c3d4', startMs: B0, participantId: PID, status: 'quit_early', endReason: 'app_closed', endRecordedBy: 'live', heartbeatMin: 40,
  v3: { participantIdSource: 'typed', devTrial: false, resumeOf: runA, site: '1', course: 'unset', m4Version: 'new' },
  index: { resumeOf: runA, devTrial: false },
  scenes: [
    { module: 'M0', scene: 'Introduction', entry: 'resume', status: 'quit_early', endReason: 'left_scene', min: 0, durMin: 0.4 },
    { module: 'M2', scene: 'M2 - PreQuestion1', entry: 'next_scene', status: 'completed', min: 1, durMin: 2, answers: { m2_pre1: ans('pre', 'emg', true, 1, 15) } },
    { module: 'M2', scene: 'M2 - Sensor Placing', entry: 'next_scene', status: 'completed', min: 4, durMin: 5,
      tasks: { m2_place_eeg_headset: { durationSec: 31.2, success: true, attempts: 2, order: 1, tSec: 20 } } },
    { module: 'M4', scene: 'M4 - PreQuestions', entry: 'next_scene', status: 'completed', min: 10, durMin: 4,
      answers: { pre1_data_privacy: ans('pre', 'anonymized_boundaries', true, 1, 8), m4_branch: { ...ans('in_module', 'ethical', null, 2, 60), graded: false } } },
    { module: 'M4', scene: 'EthicalIssues', entry: 'next_scene', status: 'completed', min: 15, durMin: 12 },
    { module: 'M4', scene: 'M4 - PostQuestions', entry: 'next_scene', status: 'completed', min: 28, durMin: 4,
      answers: { post1_data_privacy: ans('post', 'anonymized_boundaries', true, 1, 9) }, results: { m4Branch: 'ethical' } },
  ],
  rowPatch: (seq, row) => {
    if (seq === 3) Object.assign((row.tasks as Obj).m2_place_eeg_headset as Obj, { errors: 1, firstCorrectSec: 31.2 });
    // The participant picked social, went back and picked ethical: the latest pick before EthicalIssues counts.
    if (seq === 4) Object.assign((row.answers as Obj).m4_branch as Obj, { attempt: 2, tries: { 1: { choice: 'social', tSec: 41 }, 2: { choice: 'ethical', tSec: 60 } } });
  },
});

addRun({
  suffix: 'dd00', startMs: Date.UTC(2026, 11, 20, 17, 0), participantId: PID, status: 'quit_early', endReason: 'new_participant',
  v3: { participantIdSource: 'typed', devTrial: true, site: '1' }, index: { devTrial: true },
  scenes: [{ module: 'M0', scene: 'Introduction', entry: 'first_scene', status: 'completed', min: 0, durMin: 3 }],
});

// In the index only: synced to virleParticipants but its virle/ rows never arrived.
(((virleParticipants[PID] as Obj).runs) as Obj)[runIdAt(Date.UTC(2026, 11, 21, 9, 0), 'ee11')] = { startedAtMs: Date.UTC(2026, 11, 21, 9, 0), build: BUILD, headsetId: HEADSET, site: '1', devTrial: false };

// ---- dev trials and an old run --------------------------------------------------------------------------------------
addRun({
  suffix: 't999', startMs: Date.UTC(2026, 11, 20, 16, 0), participantId: '999999', status: 'quit_early', endReason: 'new_participant',
  v3: { participantIdSource: 'test_code', devTrial: true }, index: { devTrial: true },
  scenes: [{ module: 'M0', scene: 'Introduction', entry: 'first_scene', status: 'completed', min: 0, durMin: 2 }],
});
addRun({
  suffix: 'n0n0', startMs: Date.UTC(2026, 11, 20, 16, 30), participantId: 'nologin', status: 'quit_early', endReason: 'app_closed',
  v3: { participantIdSource: 'none', devTrial: true },
  scenes: [{ module: 'M0', scene: 'Introduction', entry: 'first_scene', status: 'quit_early', min: 0, durMin: 1 }],
});
{
  const startMs = Date.UTC(2026, 11, 18, 10, 0);
  const runId = runIdAt(startMs, 'u015');
  const rows = [sceneRow({ runId, participantId: 'User15', environment: 'device', seq: 1, module: 'M0', scene: 'Introduction', entry: 'first_scene', status: 'completed', startedMs: startMs, endedMs: startMs + 4 * MIN })];
  addRows(virle, runId, runRow({ runId, participantId: 'User15', environment: 'device', status: 'quit_early', endReason: 'app_closed', startedMs: startMs, endedMs: startMs + 4 * MIN, lastActivityMs: startMs + 4 * MIN }, rows), rows);
}

writeFileSync(OUT, JSON.stringify({ virle, virleEvents, virleParticipants }, null, 1));
console.log(`wrote ${OUT} (${Object.keys(virle.runs as Obj).length} runs, ${Object.keys(virleEvents).length} event logs)`);
