import { describe, expect, it } from 'vitest';
import { liveView } from './live.ts';

const selection = { participantId: '999999', runId: 'dev-01' };
const now = Date.parse('2026-12-29T16:00:15Z');
const packet = {
  schemaVersion: 3, mode: 'live_emotibit', source: 'replay', studyActive: true, participantId: '999999',
  studySessionId: 'dev-01', status: 'ready', baselineReady: true, physiologyEnabled: false, feedbackEligible: false,
  servedAtUtc: '2026-12-29T16:00:14Z', observedAtUtc: '2026-12-29T16:00:13Z',
  sourceWindowEndUtc: '2026-12-29T16:00:10Z', coverage: { PI: 0.95 }, hasHeartRate: true, heartRateBpm: 81,
};
const view = (overrides = {}, run = selection, clock = now) => liveView({ ...packet, ...overrides }, run, clock);

describe('physiology replay view', () => {
  it('shows fresh readings and preserves missing channels', () => {
    expect(view()).toMatchObject({ state: 'ready', heartRate: 81, coverage: { PI: 0.95 }, baselineReady: true });
    expect(view({ hasHeartRate: false, heartRateBpm: 0 })).not.toHaveProperty('heartRate');
    expect(view({ coverage: { PI: 1.5, EA: 0 } })).toMatchObject({ coverage: { EA: 0 } });
  });

  it('clears all metrics on stale samples, stalled packets and session mismatch', () => {
    expect(view({}, selection, now + 16_000)).toEqual({ state: 'stale' });
    expect(view({ observedAtUtc: '2026-12-29T15:59:40Z' })).toEqual({ state: 'stale' });
    expect(view({ status: 'disconnected', sensorDiagnostic: 'stale_samples' })).toEqual({ state: 'stale' });
    expect(view({ status: 'disconnected', sensorDiagnostic: 'no_streams' })).toEqual({ state: 'disconnected' });
    expect(view({}, { ...selection, runId: 'dev-02' })).toEqual({ state: 'mismatch' });
    expect(view({ studyActive: false })).toEqual({ state: 'mismatch' });
    expect(view({ sourceWindowEndUtc: '2026-12-29T15:59:30Z' })).toEqual({ state: 'stale' });
  });

  it('refuses unexpected transport data and any enabled feedback', () => {
    expect(view({ source: 'live' })).toEqual({ state: 'invalid' });
    expect(view({ physiologyEnabled: true })).toEqual({ state: 'invalid' });
    expect(view({ feedbackEligible: true })).toEqual({ state: 'invalid' });
  });
});

it('accepts the shared study session across resumes and checks the active run when reported', () => {
  const resumed = { ...selection, runId: 'resume-02', studySessionId: 'dev-01' };
  expect(liveView(packet, resumed, now).state).toBe('ready');
  expect(liveView({ ...packet, runId: 'old-run' }, resumed, now)).toEqual({ state: 'mismatch' });
  expect(liveView({ ...packet, runId: resumed.runId }, resumed, now).state).toBe('ready');
});
