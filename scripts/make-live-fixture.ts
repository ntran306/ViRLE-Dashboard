// Writes fixtures/synthetic-live.json: a few runs in progress RIGHT NOW, for the Live page (D1) in fixture mode.
//   npm run fixture:live, then VITE_FIXTURE=synthetic-live in .env.fixture.local and npm run dev:fixture
// The times are relative to when the script runs, so regenerate it before looking (after 30 min nothing is live).
// Synthetic data only (git-ignored like every fixtures/synthetic-*.json).
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addRows, runIdAt, runRow, sceneRow, type Obj, type SceneRowSpec } from './fixture-lib.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'fixtures/synthetic-live.json');
const NOW = Date.now();
const MIN = 60_000;

interface LiveRun {
  participantId: string; environment: 'device' | 'editor'; suffix: string;
  /** [module, scene, minutes ago it started, minutes ago it ended (absent = open)] */
  scenes: [SceneRowSpec['module'], string, number, number?][];
  lastActivityMinAgo: number;
  heartbeatMinAgo?: number;
  finished?: boolean;
}

const RUNS: LiveRun[] = [
  // Fine: in the M2 pre-test, active 20 s ago.
  { participantId: 'User41', environment: 'device', suffix: 'a001', lastActivityMinAgo: 0.33,
    scenes: [['M0', 'Introduction', 12, 8], ['M2', 'M2 - PreQuestion1', 4]] },
  // Amber "no activity" (3 min, no heartbeat) and red "long scene" (25 min in one scene).
  { participantId: 'User42', environment: 'device', suffix: 'a002', lastActivityMinAgo: 3,
    scenes: [['M0', 'Introduction', 31, 27], ['M1', 'M1 - ExoskeletonLearning', 25]] },
  // Red "heartbeat stopped" (the run sends lastHeartbeatAtMs, Unity A5).
  { participantId: 'User43', environment: 'device', suffix: 'a003', lastActivityMinAgo: 4, heartbeatMinAgo: 4,
    scenes: [['M0', 'Introduction', 9, 6], ['M3', 'M3 - PreQuestion2', 5]] },
  // An editor run (a dev trial): shown with the dev-trial mark.
  { participantId: 'User1', environment: 'editor', suffix: 'e001', lastActivityMinAgo: 0.1,
    scenes: [['M0', 'Introduction', 1]] },
  // Finished an hour ago: not live.
  { participantId: 'User39', environment: 'device', suffix: 'a000', lastActivityMinAgo: 60, finished: true,
    scenes: [['M0', 'Introduction', 70, 60]] },
];

const virle: Obj = {};
for (const r of RUNS) {
  const startedMs = NOW - Math.max(...r.scenes.map((s) => s[2])) * MIN;
  const runId = runIdAt(startedMs, r.suffix);
  const lastActivityMs = NOW - r.lastActivityMinAgo * MIN;
  const rows = r.scenes.map(([module, scene, startAgo, endAgo], seq) => {
    const open = endAgo === undefined;
    return sceneRow({
      runId, participantId: r.participantId, environment: r.environment, seq, module, scene, entry: seq ? 'next_scene' : 'first_scene',
      status: open ? 'in_progress' : 'completed', startedMs: NOW - startAgo * MIN,
      ...(open ? { lastActivityMs } : { endedMs: NOW - endAgo * MIN }),
    });
  });
  const run = runRow({
    runId, participantId: r.participantId, environment: r.environment, startedMs, lastActivityMs,
    status: r.finished ? 'quit_early' : 'in_progress',
    ...(r.finished ? { endReason: 'app_closed', endedMs: lastActivityMs } : {}),
  }, rows);
  if (r.heartbeatMinAgo !== undefined) run.lastHeartbeatAtMs = NOW - r.heartbeatMinAgo * MIN;
  addRows(virle, runId, run, rows);
}

writeFileSync(OUT, JSON.stringify({ virle }));
console.log(`wrote ${OUT} (${RUNS.length} runs, now = ${new Date(NOW).toISOString()})`);
