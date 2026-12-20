// Synthetic schemaVersion 3 headset traffic for the rules tests (Unity VIRLE_FINAL_DATA_PLAN.md §2, §10). Every value
// is invented: the editor captures it mirrors stay outside the repo. One typed-ID run (study ID 104521, a valid Luhn
// ID of site 1) that sends every one of the 22 event kinds, the participant index PUT, run-row and scene-row PATCHes,
// and the next-launch close of an older run of the same person (resumeOf). Shapes follow ViRLEDataService: events and
// the index are PUT to a fixed key, rows are PATCHed with lastSyncAtMs + participantId stamped on.

export type HeadsetWrite = { method: 'PUT' | 'PATCH'; path: string; body: Record<string, unknown> };

export const TS = { '.sv': 'timestamp' } as const;
export const STUDY_ID = '104521';
export const OLD_RUN = '20261221T090000Z_0a1b';
export const RUN_V3 = '20261221T100000Z_c3d4';
const BUILD = '1.0.0+20261221.abc1234';
const HEADSET = 'Quest-02';
const T0 = Date.UTC(2026, 11, 21, 10, 0, 0);

export const EVENT_KINDS = [
  'run_start', 'login', 'scene_enter', 'scene_exit', 'answer', 'task', 'task_error', 'm4_branch', 'heartbeat',
  'app_pause', 'app_resume', 'focus_lost', 'focus_gained', 'headset_off', 'headset_on', 'app_quit', 'run_end',
  'session_flag', 'tutor_question', 'tutor_rating', 'tutor_hint', 'tutor_link',
] as const;
export const TASK_ERROR_CODES = ['wrong_spot', 'wrong_choice', 'wrong_touch', 'wrong_order', 'dropped'] as const;

export const seqKey = (n: number) => String(n).padStart(6, '0');
const utc = (ms: number) => new Date(ms).toISOString();

type Scene = { module: string; scene: string; row: string; attempt: number } | null;

/** One event body exactly as the headset sends it (participantId stamped at send time). */
export function eventBody(runId: string, seq: number, event: string, data: Record<string, unknown>, scene: Scene, atMs = T0 + seq * 1000): Record<string, unknown> {
  return {
    event, seq, runId,
    ...(scene ? { module: scene.module, scene: scene.scene, sceneRow: scene.row, sceneAttempt: scene.attempt } : {}),
    headsetUtc: utc(atMs), headsetMs: atMs, serverMs: TS, build: BUILD, headsetId: HEADSET, schemaVersion: 3,
    ...(Object.keys(data).length ? { data } : {}),
    participantId: STUDY_ID,
  };
}

/** The participant index entry written once at login. */
export function indexBody(runId: string, startedAtMs: number, resumeOf?: string): Record<string, unknown> {
  return {
    runId, startedAtMs, startedUtc: utc(startedAtMs), ...(resumeOf ? { resumeOf } : {}),
    devTrial: false, build: BUILD, headsetId: HEADSET, site: 'gatech', schemaVersion: 3,
  };
}

const stamp = (body: Record<string, unknown>) => ({ ...body, lastSyncAtMs: TS, participantId: STUDY_ID });

/** The full synthetic write sequence, in send order. */
export function syntheticV3Writes(): HeadsetWrite[] {
  const w: HeadsetWrite[] = [];
  const run = `virle/runs/${RUN_V3}`;
  const intro = { module: 'M0', scene: 'Introduction', row: `module0_introduction/${RUN_V3}_01`, attempt: 1 };
  const m2 = { module: 'M2', scene: 'M2 - Sensor Placing', row: `module2_m2_sensor_placing/${RUN_V3}_02`, attempt: 1 };
  const m4 = { module: 'M4', scene: 'M4 - PreQuestions', row: `module4_m4_pre_questions/${RUN_V3}_03`, attempt: 1 };
  let seq = 0;
  const ev = (event: string, data: Record<string, unknown>, scene: Scene) => {
    seq += 1;
    w.push({ method: 'PUT', path: `virleEvents/${RUN_V3}/${seqKey(seq)}`, body: eventBody(RUN_V3, seq, event, data, scene) });
  };

  // Next launch closes the older run of the same person (crash, recorded by the next launch).
  w.push({ method: 'PATCH', path: `virle/runs/${OLD_RUN}`, body: stamp({ schemaVersion: 3, runId: OLD_RUN, status: 'in_progress', participantIdSource: 'typed', devTrial: false, startedAtMs: T0 - 3_600_000 }) });
  w.push({ method: 'PUT', path: `virleEvents/${OLD_RUN}/000041`, body: eventBody(OLD_RUN, 41, 'run_end', { status: 'quit_early', endReason: 'crash', recordedBy: 'next_launch' }, null, T0 - 60_000) });
  w.push({ method: 'PATCH', path: `virle/runs/${OLD_RUN}`, body: stamp({ status: 'quit_early', endReason: 'crash', endRecordedBy: 'next_launch', eventCount: 41, endedAtMs: T0 - 60_000, endedUtc: utc(T0 - 60_000) }) });

  w.push({ method: 'PATCH', path: run, body: stamp({
    schemaVersion: 3, runId: RUN_V3, environment: 'device', status: 'in_progress', startedUtc: utc(T0), startedAtMs: T0,
    pauseCount: 0, pausedTotalSec: 0, participantIdSource: 'typed', devTrial: false, resumeOf: OLD_RUN, build: BUILD,
    buildCode: 12, headsetId: HEADSET, site: 'gatech', course: 'unset', devBuild: true, deviceModel: 'Quest 3',
    m4Version: 'new', personalization: false, llmAssistant: false, m4QuestionsVersion: 1, currentScene: 'Introduction', currentModule: 'M0',
  }) });
  ev('run_start', { entry: 'resume', resumeOf: OLD_RUN, devTrial: false }, null);
  ev('scene_enter', { entry: 'resume', buildIndex: 0, tracked: true }, intro);
  w.push({ method: 'PATCH', path: `virle/${intro.row}`, body: stamp({ schemaVersion: 3, runId: RUN_V3, sessionId: `${RUN_V3}_01`, seq: 1, module: 'M0', scene: 'Introduction', sceneAttempt: 1, entry: 'resume', environment: 'device', build: BUILD, headsetId: HEADSET, status: 'in_progress', startedAtMs: T0 }) });
  ev('login', { source: 'typed', resumed: true }, intro);
  w.push({ method: 'PUT', path: `virleParticipants/${STUDY_ID}/runs/${RUN_V3}`, body: indexBody(RUN_V3, T0, OLD_RUN) });
  ev('session_flag', { name: 'llmAssistant', value: false }, intro);
  ev('scene_exit', { status: 'quit_early', endReason: 'left_scene', durationSec: 24.6 }, intro);
  w.push({ method: 'PATCH', path: `virle/${intro.row}`, body: stamp({ status: 'quit_early', endReason: 'left_scene', durationSec: 24.6 }) });

  ev('scene_enter', { entry: 'next_scene', buildIndex: 7, tracked: true }, m2);
  ev('task_error', { taskId: 'm2_place_eeg_headset', code: 'wrong_spot' }, m2);
  ev('task', { taskId: 'm2_place_eeg_headset', success: true, durationSec: 31.2, attempts: 2, errors: 1, firstCorrectSec: 31.2 }, m2);
  w.push({ method: 'PATCH', path: `virle/${m2.row}`, body: stamp({ 'tasks/m2_place_eeg_headset/errors': 1, 'tasks/m2_place_eeg_headset/firstCorrectSec': 31.2 }) });
  ev('heartbeat', { uptimeSec: 60, batteryLevel: 0.81, batteryStatus: 'discharging', online: true, queued: 0 }, m2);
  w.push({ method: 'PATCH', path: run, body: stamp({ lastHeartbeatAtMs: T0 + 60_000, lastHeartbeatUtc: utc(T0 + 60_000), lastHeartbeatServerMs: TS, currentScene: m2.scene, currentModule: 'M2', eventCount: seq }) });
  ev('app_pause', {}, m2);
  ev('app_resume', { pausedSec: 12.5 }, m2);
  ev('focus_lost', {}, m2);
  ev('focus_gained', {}, m2);
  ev('headset_off', {}, m2);
  ev('headset_on', {}, m2);
  ev('tutor_link', { available: true }, m2);
  ev('tutor_hint', { taskId: 'm2_place_eeg_headset', concept: 'sensor_placement', level: 2 }, m2);
  ev('tutor_question', { n: 1, mode: 'voice', concept: 'sensor_placement', trigger: 'learner', status: 'ok', latencyMs: 1840, citations: ['m2_manual_p3', 'm2_manual_p4'] }, m2);
  ev('tutor_rating', { n: 1, helpful: 1, clear: 0 }, m2);
  ev('scene_exit', { status: 'completed', endReason: 'finished', durationSec: 95 }, m2);

  ev('scene_enter', { entry: 'next_scene', buildIndex: 20, tracked: true }, m4);
  ev('answer', { questionId: 'pre1_data_privacy', phase: 'pre', choice: 'anonymized_boundaries', correct: true, graded: true, attempt: 1, tryInVisit: 1 }, m4);
  w.push({ method: 'PATCH', path: `virle/${m4.row}`, body: stamp({ 'answers/pre1_data_privacy': { phase: 'pre', choice: 'anonymized_boundaries', correct: true, graded: true, attempt: 1, tries: { 1: { choice: 'anonymized_boundaries', correct: true, tSec: 8.1 } } } }) });
  ev('m4_branch', { choice: 'ethical' }, m4);
  ev('app_quit', {}, m4);
  ev('run_end', { status: 'quit_early', endReason: 'app_closed', recordedBy: 'live' }, m4);
  w.push({ method: 'PATCH', path: run, body: stamp({ status: 'quit_early', endReason: 'app_closed', endRecordedBy: 'live', eventCount: seq }) });
  return w;
}
