// Writes fixtures/synthetic-tutor.json: runs with AI tutor events (PLAN §16.1), dated from now so the live run is live
// and the "last 30 days" default finds them. `npm run dev:tutor` makes it and starts the dev server on it.
//   --runs <n>   n more made-up runs (loading test)
// Synthetic only (git-ignored like every fixtures/synthetic-*.json). The nine runs below are written out by hand:
// src/model/tutor.test.ts checks the summaries against values worked out from them on paper.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { luhnCheckDigit } from '../src/model/events.ts';
import type { ModuleId } from '../src/model/types.ts';
import { addRows, iso, makeRng, runIdAt, runRow, sceneRow, type Obj } from './fixture-lib.ts';

const MIN = 60_000;
const DAY = 86_400_000;
const BUILD = '1.0.0+20261222.abc1234';
/** Elia introduces herself, "explain it more simply", "show me where", and AI hints only from the 2nd mistake. */
const BUILD_ELIA = '1.0.0+20261224.def5678';

/** One exchange: what `tutor_question` carries, plus the ratings that follow it. `scene` = the scene row's seq. */
interface Ask {
  scene: number; n: number; mode: string; concept: string; trigger: string; status: string; endedBy: string; citations?: number;
  heldMs?: number; voiceWaitMs?: number; spokenMs?: number; latencyMs?: number;
  /** Token counts, as builds since 2026-12-22 send them. */
  model?: string; calls?: number; tokIn?: number; tokOut?: number; tokCached?: number;
  /** As builds with "explain it more simply" and "show me where" send them. */
  answerKind?: string; shown?: string;
  /** No requestId, as builds before 55417aa. */
  noId?: true;
  /** [item, value, scene row it is logged in (default: the question's)], in order. */
  ratings?: [string, string | number, number?][];
}
const LITE = 'gemini-3.5-flash-lite';

interface TutorRunSpec {
  suffix: string; startMs: number; participantId: string; v3: Obj;
  build?: string;
  /** The participant was shown how to ask, in the first scene. */
  intro?: string;
  scenes: [ModuleId, string][];
  asks: Ask[];
  /** [scene seq, level]. */
  hints?: [number, number][];
  /** Ratings of a question that isn't in the log: [n, scene seq]. */
  strayRatings?: [number, number][];
  /** Still running: the last scene is open and the heartbeat is this old. */
  live?: { heartbeatAgoMs: number; nowMs: number };
}

/** The same id for the same exchange every time, so the mock laptop can answer for it. */
export const requestIdOf = (suffix: string, n: number): string => createHash('md5').update(`${suffix}-${n}`).digest('hex');
const studyId = (first5: string): string => first5 + luhnCheckDigit(first5);

function specs(nowMs: number): TutorRunSpec[] {
  const typed = { participantIdSource: 'typed', devTrial: false, site: '1', llmAssistant: true };
  return [
    {
      suffix: 'tu0a', startMs: nowMs - 2 * DAY, participantId: studyId('10452'), v3: typed,
      scenes: [['M1', 'Masonry'], ['M1', 'M1 - ExoskeletonLearning']],
      asks: [
        { scene: 1, n: 1, mode: 'voice', concept: 'reba_trunk', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 2, heldMs: 3000, voiceWaitMs: 1200, spokenMs: 8000, latencyMs: 2000, ratings: [['helpful', 'yes'], ['clear', 'yes']] },
        // Rated twice: the first "helpful" stands.
        { scene: 1, n: 2, mode: 'typed', concept: 'reba_neck', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 0, spokenMs: 6000, latencyMs: 1000, ratings: [['helpful', 'no'], ['clear', 'yes'], ['helpful', 'yes']] },
        { scene: 1, n: 3, mode: 'voice', concept: 'reba_legs', trigger: 'mistake', status: 'insufficient_evidence', endedBy: 'finished', heldMs: 2000, voiceWaitMs: 1000, spokenMs: 3000, latencyMs: 3000 },
        { scene: 2, n: 4, mode: 'help', concept: 'exo_fit', trigger: 'help', status: 'ok', endedBy: 'finished', citations: 1, spokenMs: 5000, latencyMs: 4000, noId: true, ratings: [['clear', 'no']] },
        { scene: 2, n: 5, mode: 'voice', concept: 'exo_fit', trigger: 'question', status: 'timeout', endedBy: 'timeout', heldMs: 2500, voiceWaitMs: 15_000, latencyMs: 0 },
        // Put down before any reply: no status, which the headset sends as "other".
        { scene: 2, n: 6, mode: 'voice', concept: 'exo_fit', trigger: 'question', status: 'other', endedBy: 'cancelled', heldMs: 1500 },
      ],
      hints: [[1, 1], [1, 2], [2, 3]],
    },
    {
      suffix: 'tu0b', startMs: nowMs - DAY, participantId: studyId('20341'), v3: { ...typed, site: '2' },
      scenes: [['M1', 'Masonry'], ['M2', 'M2 - Sensor Placing'], ['M2', 'M2 - PostQuestion1']],
      asks: [
        { scene: 1, n: 1, mode: 'voice', concept: 'reba_trunk', trigger: 'question', status: 'private_input', endedBy: 'finished', heldMs: 2000, voiceWaitMs: 1000, spokenMs: 2000, latencyMs: 500, ratings: [['helpful', 'yes']] },
        { scene: 1, n: 2, mode: 'typed', concept: 'reba_neck', trigger: 'success', status: 'busy', endedBy: 'error' },
        { scene: 2, n: 3, mode: 'voice', concept: 'imu_placement', trigger: 'reflection', status: 'error', endedBy: 'error', heldMs: 1000 },
        // Left the scene while it was speaking, then rated in the next scene: that rating matches no question.
        { scene: 2, n: 4, mode: 'voice', concept: 'emg_signal', trigger: 'revisit_check', status: 'ok', endedBy: 'scene_change', citations: 3, heldMs: 1000, voiceWaitMs: 1000, spokenMs: 1000, latencyMs: 1500, model: LITE, calls: 1, tokIn: 5000, tokOut: 400, tokCached: 0, ratings: [['helpful', 'yes', 3]] },
        { scene: 2, n: 5, mode: 'gesture', concept: 'emg_signal', trigger: 'question', status: 'queued', endedBy: 'finished' },
      ],
      strayRatings: [[99, 2]],
    },
    {
      suffix: 'tu0c', startMs: nowMs - 12 * MIN, participantId: studyId('10777'), v3: typed,
      scenes: [['M2', 'M2 - Sensor Placing']],
      asks: [{ scene: 1, n: 1, mode: 'voice', concept: 'imu_placement', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 1, heldMs: 2000, voiceWaitMs: 1000, spokenMs: 7000, latencyMs: 2500, ratings: [['helpful', 'yes'], ['clear', 'yes']] }],
      live: { heartbeatAgoMs: 20_000, nowMs },
    },
    {
      suffix: 'tu0d', startMs: nowMs - 3 * DAY, participantId: '999999', v3: { participantIdSource: 'test_code', devTrial: true, llmAssistant: true },
      scenes: [['M1', 'Masonry']],
      asks: [
        { scene: 1, n: 1, mode: 'voice', concept: 'reba_trunk', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 1, heldMs: 1000, voiceWaitMs: 1000, spokenMs: 1000, latencyMs: 9000, ratings: [['helpful', 'no'], ['clear', 'no']] },
        { scene: 1, n: 2, mode: 'voice', concept: 'reba_trunk', trigger: 'question', status: 'error', endedBy: 'error' },
      ],
    },
    // Tutor events although the run row says the assistant was off: a data check, never in the numbers.
    {
      suffix: 'tu0e', startMs: nowMs - 4 * DAY, participantId: studyId('10888'), v3: { ...typed, llmAssistant: false },
      scenes: [['M1', 'Masonry']],
      asks: [{ scene: 1, n: 1, mode: 'voice', concept: 'reba_trunk', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 1 }],
    },
    // A new build: one 1-7 confidence rating per answer instead of helpful / clear, and answers can be skipped.
    {
      suffix: 'tu0g', startMs: nowMs - 6 * DAY, participantId: studyId('10321'), v3: typed,
      scenes: [['M3', 'M3 - Masonry']],
      asks: [
        // Skipped part-way, then rated twice: the first stands.
        { scene: 1, n: 1, mode: 'voice', concept: 'robot_zone', trigger: 'question', status: 'ok', endedBy: 'skipped', citations: 2, heldMs: 2000, spokenMs: 1000, latencyMs: 2000, model: LITE, calls: 1, tokIn: 4100, tokOut: 310, tokCached: 1000, ratings: [['confidence', 6], ['confidence', 1]] },
        { scene: 1, n: 2, mode: 'voice', concept: 'robot_zone', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 1, heldMs: 2000, spokenMs: 5000, latencyMs: 3000, model: LITE, calls: 2, tokIn: 9200, tokOut: 640, tokCached: 0, ratings: [['confidence', 3]] },
        // Not rated, and from a model without a price.
        { scene: 1, n: 3, mode: 'typed', concept: 'robot_speed', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 1, spokenMs: 4000, latencyMs: 1000, model: 'made-up-model', calls: 1, tokIn: 3000, tokOut: 200, tokCached: 0 },
        // Every call failed: calls, but no tokens.
        { scene: 1, n: 4, mode: 'voice', concept: 'robot_speed', trigger: 'question', status: 'insufficient_evidence', endedBy: 'error', heldMs: 1000, latencyMs: 2000, model: LITE, calls: 1, tokIn: 0, tokOut: 0, tokCached: 0 },
        // Everything came from the cache. The rating is outside 1 to 7: not counted.
        { scene: 1, n: 5, mode: 'voice', concept: 'robot_speed', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 1, heldMs: 1000, spokenMs: 3000, latencyMs: 4000, model: LITE, calls: 1, tokIn: 3000, tokOut: 200, tokCached: 3000, ratings: [['confidence', 0]] },
      ],
    },
    // The build with the introduction: one of every kind of reply, a marker that didn't appear, an AI hint, a timeout.
    {
      suffix: 'tu0h', startMs: nowMs - 7 * 3_600_000, participantId: studyId('10654'), v3: typed, build: BUILD_ELIA, intro: 'elia',
      scenes: [['M4', 'SocialIssues']],
      asks: [
        { scene: 1, n: 1, mode: 'voice', concept: 'data_privacy', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 2, answerKind: 'answer', heldMs: 2000, spokenMs: 6000, latencyMs: 2000, model: LITE, calls: 1, tokIn: 4100, tokOut: 310, tokCached: 1000, ratings: [['confidence', 6]] },
        { scene: 1, n: 2, mode: 'voice', concept: 'data_privacy', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 2, answerKind: 'simpler', heldMs: 1000, spokenMs: 4000, latencyMs: 1000, model: LITE, calls: 1, tokIn: 3000, tokOut: 200, tokCached: 0, ratings: [['confidence', 7]] },
        { scene: 1, n: 3, mode: 'voice', concept: '', trigger: 'question', status: 'ok', endedBy: 'finished', answerKind: 'locate', shown: 'eeg_headset', heldMs: 1000, spokenMs: 2000, latencyMs: 300 },
        { scene: 1, n: 4, mode: 'voice', concept: '', trigger: 'question', status: 'ok', endedBy: 'finished', answerKind: 'locate', heldMs: 1000, spokenMs: 2000, latencyMs: 300 },
        { scene: 1, n: 5, mode: 'help', concept: 'data_privacy', trigger: 'mistake', status: 'ok', endedBy: 'finished', citations: 1, answerKind: 'answer', spokenMs: 3000, latencyMs: 2000, model: LITE, calls: 1, tokIn: 2000, tokOut: 100, tokCached: 0 },
        { scene: 1, n: 6, mode: 'voice', concept: 'data_privacy', trigger: 'question', status: 'timeout', endedBy: 'timeout', heldMs: 1000, latencyMs: 0 },
      ],
    },
    // Shown how to ask on a card, and never asked.
    { suffix: 'tu0i', startMs: nowMs - 5 * 3_600_000, participantId: studyId('10765'), v3: typed, build: BUILD_ELIA, intro: 'card', scenes: [['M4', 'SocialIssues']], asks: [], hints: [[1, 1]] },
    // An ordinary run without the tutor.
    { suffix: 'tu0f', startMs: nowMs - 5 * DAY, participantId: studyId('10999'), v3: { ...typed, llmAssistant: false }, scenes: [['M1', 'Masonry']], asks: [] },
  ];
}

function bulk(count: number, nowMs: number): TutorRunSpec[] {
  const rng = makeRng(16);
  const scenes: [ModuleId, string][] = [['M1', 'Masonry'], ['M1', 'M1 - ExoskeletonLearning'], ['M2', 'M2 - Sensor Placing'], ['M3', 'M3 - Masonry'], ['M4', 'SocialIssues']];
  return Array.from({ length: count }, (_, i): TutorRunSpec => ({
    suffix: `tb${String(i).padStart(3, '0')}`, startMs: nowMs - rng.int(1, 14) * DAY - rng.int(0, 600) * MIN, participantId: studyId(`3${String(1000 + i)}`),
    v3: { participantIdSource: 'typed', devTrial: false, site: '3', llmAssistant: true }, scenes,
    asks: Array.from({ length: rng.int(4, 20) }, (_a, k): Ask => {
      const failed = rng.chance(0.08);
      return {
        scene: rng.int(1, scenes.length), n: k + 1, mode: rng.pick(['voice', 'voice', 'typed', 'help']), concept: rng.pick(['reba_trunk', 'imu_placement', 'exo_fit', 'data_privacy']),
        trigger: rng.pick(['question', 'mistake', 'help']), status: failed ? 'timeout' : rng.chance(0.1) ? 'insufficient_evidence' : 'ok', endedBy: failed ? 'timeout' : 'finished',
        citations: rng.int(0, 3), heldMs: rng.int(800, 6000), voiceWaitMs: rng.int(500, 4000), spokenMs: rng.int(2000, 15_000), latencyMs: rng.int(700, 6000),
        ...(failed ? {} : { model: LITE, calls: rng.int(1, 2), tokIn: rng.int(2500, 9500), tokOut: rng.int(120, 700), tokCached: rng.int(0, 2000) }),
        ...(rng.chance(0.5) ? { ratings: [['confidence', rng.int(1, 7)]] as [string, number][] } : {}),
      };
    }),
  }));
}

export interface TutorFixture { virle: Obj; virleEvents: Obj }

export function tutorFixture(nowMs: number, bulkRuns = 0): TutorFixture {
  const virle: Obj = {}, virleEvents: Obj = {};
  for (const s of [...specs(nowMs), ...bulk(bulkRuns, nowMs)]) {
    const runId = runIdAt(s.startMs, s.suffix);
    const each = 10 * MIN, build = s.build ?? BUILD;
    const rows = s.scenes.map(([module, scene], i) => {
      const startedMs = s.startMs + i * each;
      const open = s.live && i === s.scenes.length - 1;
      const [g, k, row] = sceneRow({
        runId, participantId: s.participantId, environment: 'device', seq: i + 1, module, scene, entry: i ? 'next_scene' : 'first_scene',
        status: open ? 'in_progress' : 'completed', startedMs, ...(open ? { lastActivityMs: s.live!.nowMs - s.live!.heartbeatAgoMs } : { endedMs: startedMs + each - MIN }),
      });
      Object.assign(row, { schemaVersion: 3, build, headsetId: 'Quest-02' });
      return [g, k, row] as [string, string, Obj];
    });
    const last = Number(rows[rows.length - 1][2].lastActivityAtMs);
    const log: Obj = {};
    let seq = 0;
    const ev = (event: string, atMs: number, data: Obj, scene?: number) => {
      const row = scene === undefined ? undefined : rows[scene - 1];
      log[String(++seq).padStart(6, '0')] = {
        event, seq, runId, participantId: s.participantId, schemaVersion: 3, build, headsetId: 'Quest-02', headsetMs: atMs, headsetUtc: iso(atMs), serverMs: atMs + 900,
        ...(row ? { module: row[2].module, scene: row[2].scene, sceneRow: `${row[0]}/${row[1]}`, sceneAttempt: 1 } : {}), data,
      };
    };
    ev('run_start', s.startMs, { entry: 'first_launch', devTrial: s.v3.devTrial === true });
    if (s.asks.length) ev('tutor_link', s.startMs + 5000, { available: true });
    rows.forEach(([, , row], i) => {
      const at = Number(row.startedAtMs);
      ev('scene_enter', at, { entry: String(row.entry), tracked: true }, i + 1);
      if (s.intro && i === 0) ev('tutor_link', at + 5000, { available: true, intro: s.intro }, 1);
      for (const [scene, level] of s.hints ?? []) if (scene === i + 1) ev('tutor_hint', at + 10_000, { taskId: 'm1_lift_block', concept: 'reba_trunk', level }, scene);
      s.asks.filter((a) => a.scene === i + 1).forEach((a, k) => {
        const { scene, noId, ratings, ...data } = a;
        const t = at + (k + 1) * 25_000;
        ev('tutor_question', t, { citations: 0, ...data, ...(noId ? {} : { requestId: requestIdOf(s.suffix, a.n) }) }, scene);
        for (const [item, value, where] of ratings ?? []) ev('tutor_rating', t + 4000, { n: a.n, item, value }, where ?? scene);
      });
      for (const [n, scene] of s.strayRatings ?? []) if (scene === i + 1) ev('tutor_rating', at + 200_000, { n, item: 'clear', value: 'no' }, scene);
      if (row.status !== 'in_progress') ev('scene_exit', Number(row.lastActivityAtMs), { status: String(row.status) }, i + 1);
    });
    if (!s.live) ev('run_end', last, { status: 'quit_early', endReason: 'app_closed', recordedBy: 'live' });
    const run = runRow({
      runId, participantId: s.participantId, environment: 'device', status: s.live ? 'in_progress' : 'quit_early', startedMs: s.startMs, lastActivityMs: last,
      ...(s.live ? {} : { endReason: 'app_closed', endedMs: last }),
    }, rows);
    Object.assign(run, { schemaVersion: 3, build, headsetId: 'Quest-02', devBuild: true, eventCount: seq, ...s.v3, ...(s.live ? { lastHeartbeatAtMs: last } : {}) });
    addRows(virle, runId, run, rows);
    virleEvents[runId] = log;
  }
  return { virle, virleEvents };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf('--runs');
  const out = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/synthetic-tutor.json');
  const f = tutorFixture(Date.now(), at > 0 ? Number(process.argv[at + 1]) : 0);
  writeFileSync(out, JSON.stringify(f, null, 1));
  console.log(`wrote ${out} (${Object.keys(f.virle.runs as Obj).length} runs)`);
}
