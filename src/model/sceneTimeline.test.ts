import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { csvRows, toCsv } from './csv.ts';
import { defaultConfig as config } from './config.ts';
import { normalize } from './normalize.ts';
import { etClock, etDateTime, etDay, NO_EXIT, sceneTimelineRows, TIMELINE_CSV_COLUMNS, timelineCsvRows } from './sceneTimeline.ts';
import type { SceneVisit } from './types.ts';

const visit = (over: Partial<SceneVisit>): SceneVisit => ({
  sceneVisitId: 'r_01', groupKey: 'module0', runId: 'r', participantId: 'User1', environment: 'device', seq: 1, module: 'M0',
  scene: 'Tutorial', sceneAttempt: 1, entry: 'menu_select', rawStatus: 'completed', status: 'completed', startedMs: 0,
  answers: [], tasks: [], metrics: [], ...over,
});

describe('ET times (America/New_York)', () => {
  it('uses EST in winter and EDT in summer, always with the ET suffix', () => {
    expect(etDateTime(Date.UTC(2026, 11, 1, 3, 0, 5))).toBe('2026-11-30 22:00:05 ET');   // UTC−5
    expect(etDateTime(Date.UTC(2026, 6, 1, 12, 30, 0))).toBe('2026-07-01 08:30:00 ET');  // UTC−4
    expect(etClock(Date.UTC(2026, 11, 1, 19, 32, 59))).toBe('14:32 ET');
    expect(etDay(Date.UTC(2026, 11, 1, 3, 0))).toBe('2026-11-30');
  });
  it('handles the DST switch (2026-11-01 06:00 UTC = 01:00 EST, an hour after 01:00 EDT)', () => {
    expect(etDateTime(Date.UTC(2026, 10, 1, 5, 0))).toBe('2026-11-01 01:00:00 ET');
    expect(etDateTime(Date.UTC(2026, 10, 1, 6, 0))).toBe('2026-11-01 01:00:00 ET');
    expect(etDateTime(Date.UTC(2026, 10, 1, 7, 0))).toBe('2026-11-01 02:00:00 ET');
  });
  it('writes midnight as 00, not 24', () => {
    expect(etClock(Date.UTC(2026, 11, 2, 5, 0))).toBe('00:00 ET');
  });
});

describe('sceneTimelineRows (B2)', () => {
  const start = Date.UTC(2026, 11, 1, 19, 0, 0);
  it('one row per visit with ET and UTC times and minutes', () => {
    const [r] = sceneTimelineRows({ sceneVisits: [visit({ startedMs: start, endedMs: start + 150_000, durationSec: 150, entry: 'menu_select' })] });
    expect(r).toMatchObject({
      seq: 1, scene: 'Tutorial', module: 'M0', attempt: 1, entry: 'menu select', status: 'completed',
      enteredEt: '2026-12-01 14:00:00 ET', leftEt: '2026-12-01 14:02:30 ET',
      enteredUtc: '2026-12-01T19:00:00.000Z', leftUtc: '2026-12-01T19:02:30.000Z', minutes: 2.5,
    });
  });
  it('no endedAtMs → "no exit logged", no minutes, even when the row has a duration', () => {
    const [r] = sceneTimelineRows({ sceneVisits: [visit({ startedMs: start, durationSec: 300, lastActivityMs: start + 400_000, status: 'stale' })] });
    expect(r.leftEt).toBe(NO_EXIT);
    expect(r.leftUtc).toBe('');
    expect(r.leftMs).toBeUndefined();
    expect(r.minutes).toBeNull();
  });
  it('CSV: one row per scene visit, ET and UTC columns', () => {
    const sessions = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
    const s = sessions.find((x) => x.sceneVisits.length > 3);
    if (!s) throw new Error('no session');
    const rows = timelineCsvRows(s);
    expect(rows).toHaveLength(s.sceneVisits.length);
    expect(rows.map((r) => r.sceneVisitId)).toEqual(s.sceneVisits.map((v) => v.sceneVisitId));
    expect(rows.every((r) => String(r.enteredEt).endsWith(' ET') && /Z$/.test(String(r.enteredUtc)))).toBe(true);
    const csv = toCsv(TIMELINE_CSV_COLUMNS, rows);
    expect(csv.split('\r\n')[0]).toContain('enteredEt,leftEt,enteredUtc,leftUtc');
    expect(csv.trimEnd().split('\r\n')).toHaveLength(s.sceneVisits.length + 1);
    // Same visit count as scene_visits.csv for that run.
    expect(csvRows([s])['scene_visits.csv']).toHaveLength(rows.length);
  });
});
