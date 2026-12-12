// D1 live alert rules (live.ts).
import { describe, expect, it } from 'vitest';
import { rawVirle } from '../test/fixtures.ts';
import { defaultConfig } from './config.ts';
import { currentScene, fmtElapsed, isLive, LIVE, liveAlerts, liveRows } from './live.ts';
import { normalize } from './normalize.ts';
import type { SceneVisit, Session } from './types.ts';

const NOW = Date.UTC(2026, 11, 11, 15, 0, 0);
const MIN = 60_000;
const CONFIG = { staleAfterHours: 0.5 };

const visit = (seq: number, scene: string, startedMs: number, endedMs?: number): SceneVisit =>
  ({ seq, scene, module: 'M2', startedMs, ...(endedMs !== undefined ? { endedMs } : {}) }) as SceneVisit;

function session(over: Partial<Session> = {}): Session {
  return {
    runId: 'r1', participantId: 'User40', environment: 'device', status: 'in_progress', orphan: false, missingRows: 0,
    startedMs: NOW - 40 * MIN, pauseCount: 0, pausedTotalSec: 0, modules: {}, build: '1.0',
    sceneVisits: [visit(0, 'Introduction', NOW - 40 * MIN, NOW - 30 * MIN), visit(1, 'M2 - PreQuestion1', NOW - 5 * MIN)],
    lastActivityMs: NOW - 30_000,
    ...over,
  };
}

describe('liveAlerts', () => {
  it('no alert up to the thresholds (inclusive)', () => {
    expect(liveAlerts(LIVE.noActivityMin * MIN, LIVE.longSceneMin * MIN, false)).toEqual([]);
  });
  it('no activity > 2 min is amber without a heartbeat, red with one', () => {
    expect(liveAlerts(2 * MIN + 1, 0, false)).toEqual([{ kind: 'no_activity', level: 'amber', text: 'No activity > 2 min' }]);
    expect(liveAlerts(2 * MIN + 1, 0, true)).toEqual([{ kind: 'no_activity', level: 'red', text: 'Heartbeat stopped > 2 min' }]);
  });
  it('a scene longer than 20 min is red', () => {
    expect(liveAlerts(0, 20 * MIN + 1, false)).toEqual([{ kind: 'long_scene', level: 'red', text: 'In this scene > 20 min' }]);
  });
  it('both at once; unknown times raise nothing', () => {
    expect(liveAlerts(3 * MIN, 25 * MIN, false).map((a) => a.kind)).toEqual(['no_activity', 'long_scene']);
    expect(liveAlerts(null, null, true)).toEqual([]);
  });
});

describe('liveRows', () => {
  it('lists in-progress sessions with the open scene and both timers', () => {
    const [row] = liveRows([session()], NOW, CONFIG);
    expect(row).toMatchObject({ scene: 'M2 - PreQuestion1', inSceneSec: 300, sinceActivitySec: 30, heartbeat: false, alerts: [] });
  });
  it('the current scene is the newest visit without an end', () => {
    const s = session({ sceneVisits: [visit(0, 'A', NOW - 9 * MIN), visit(1, 'B', NOW - 8 * MIN, NOW - 7 * MIN)] });
    expect(currentScene(s)?.scene).toBe('A');
    expect(liveRows([session({ sceneVisits: [visit(0, 'A', NOW - 9 * MIN, NOW - 8 * MIN)] })], NOW, CONFIG)[0]).toMatchObject({ inSceneSec: null });
  });
  it('skips sessions that are not in progress, or went quiet past the 30 min window since the snapshot', () => {
    expect(liveRows([session({ status: 'completed' }), session({ status: 'stale' })], NOW, CONFIG)).toEqual([]);
    expect(isLive(session({ lastActivityMs: NOW - 31 * MIN }), NOW, CONFIG)).toBe(false);
    expect(isLive(session({ lastActivityMs: NOW - 29 * MIN }), NOW, CONFIG)).toBe(true);
  });
  it('a heartbeat turns "no activity" red; the longest-quiet session comes first', () => {
    const rows = liveRows([
      session({ runId: 'quiet', lastActivityMs: NOW - 3 * MIN }),
      session({ runId: 'hb', lastActivityMs: NOW - 5 * MIN, lastHeartbeatMs: NOW - 5 * MIN }),
      session({ runId: 'ok' }),
    ], NOW, CONFIG);
    expect(rows.map((r) => [r.runId, r.alerts.map((a) => a.level)])).toEqual([['hb', ['red']], ['quiet', ['amber']], ['ok', []]]);
  });
});

describe('fmtElapsed', () => {
  it('formats seconds, minutes and hours', () => {
    expect([fmtElapsed(null), fmtElapsed(12.7), fmtElapsed(299), fmtElapsed(3900)]).toEqual(['–', '12 s', '4 min', '1 h 05 min']);
  });
});

describe('normalize keeps the run heartbeat (A5)', () => {
  it('lastHeartbeatAtMs on the run row → session.lastHeartbeatMs; absent otherwise', () => {
    const raw = rawVirle(
      { runId: 'hb', startedAtMs: NOW - 10 * MIN, status: 'in_progress', extra: { lastHeartbeatAtMs: NOW - MIN }, rows: [] },
      { runId: 'no', startedAtMs: NOW - 10 * MIN, status: 'in_progress', rows: [] },
    );
    const ds = normalize(raw, defaultConfig, NOW);
    expect(ds.sessions.find((s) => s.runId === 'hb')?.lastHeartbeatMs).toBe(NOW - MIN);
    expect(ds.sessions.find((s) => s.runId === 'no')?.lastHeartbeatMs).toBeUndefined();
  });
});
