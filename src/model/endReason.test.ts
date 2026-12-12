import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig as config } from './config.ts';
import { endReason, HEARTBEAT_STOP_MS, type EndReasonInput } from './endReason.ts';
import { normalize } from './normalize.ts';
import { applyOverride } from './statusOverride.ts';

const NOW = Date.UTC(2026, 11, 11, 15, 0);
const MIN = 60_000;
const s = (over: Partial<EndReasonInput> = {}): EndReasonInput => ({ status: 'quit_early', lastActivityMs: NOW - 60 * MIN, ...over });

describe('endReason (B7, §4.5)', () => {
  it.each([
    ['finished', 'finished', 'finished'],
    ['new_participant', 'new_participant', 'new participant'],
    ['app_closed', 'app_closed', 'app closed'],
    ['headset_off', 'headset_off', 'headset off / asleep'],
  ] as const)('run endReason %s → %s', (raw, kind, label) => {
    expect(endReason(s({ endReason: raw }), NOW)).toEqual({ kind, label, lastMs: NOW - 60 * MIN, lastSource: 'activity' });
  });

  it('an unknown endReason is shown as sent, never mapped to a known one', () => {
    expect(endReason(s({ endReason: 'battery_low' }), NOW)).toMatchObject({ kind: 'other', label: 'battery low' });
  });

  it('the recorded end wins over the activity (an ended run is never "still running")', () => {
    expect(endReason(s({ endReason: 'app_closed', status: 'in_progress', lastHeartbeatMs: NOW - 10_000 }), NOW).kind).toBe('app_closed');
  });

  it('no end, computed status in progress → still running', () => {
    expect(endReason(s({ status: 'in_progress', lastActivityMs: NOW - 5 * MIN }), NOW)).toMatchObject({ kind: 'running', label: 'still running' });
  });

  it('uses the computed status, not a status set by hand', () => {
    const running = { status: 'completed' as const, override: { by: 'a', atMs: 1, statusOriginal: 'in_progress' as const } };
    expect(endReason(s(running), NOW).kind).toBe('running');
    const ended = { status: 'in_progress' as const, override: { by: 'a', atMs: 1, statusOriginal: 'quit_early' as const } };
    expect(endReason(s(ended), NOW).kind).toBe('no_end');
  });

  it('no end and no heartbeat data (every run before A5) → no end recorded, with the last activity', () => {
    expect(endReason(s({ status: 'stale' }), NOW)).toEqual({ kind: 'no_end', label: 'no end recorded', lastMs: NOW - 60 * MIN, lastSource: 'activity' });
    expect(endReason({ status: 'unknown' }, NOW)).toEqual({ kind: 'no_end', label: 'no end recorded', lastSource: 'activity' });
  });

  it('with heartbeat data (A5): crash only when the heartbeat stopped > 2 min ago', () => {
    expect(endReason(s({ status: 'stale', lastHeartbeatMs: NOW - HEARTBEAT_STOP_MS - 1 }), NOW))
      .toEqual({ kind: 'crash', label: 'crash', lastMs: NOW - HEARTBEAT_STOP_MS - 1, lastSource: 'heartbeat' });
    expect(endReason(s({ status: 'completed', lastHeartbeatMs: NOW - HEARTBEAT_STOP_MS }), NOW).kind).toBe('running');
    // The heartbeat decides even inside B4's 30-minute activity window.
    expect(endReason(s({ status: 'in_progress', lastHeartbeatMs: NOW - 3 * MIN }), NOW).kind).toBe('crash');
  });

  it('shows the last heartbeat (not the activity) once the run has one', () => {
    expect(endReason(s({ endReason: 'finished', lastHeartbeatMs: NOW - 3 * MIN }), NOW)).toMatchObject({ lastMs: NOW - 3 * MIN, lastSource: 'heartbeat' });
  });

  it('normalize carries the run row lastHeartbeatAtMs to the session', () => {
    const raw = loadFixture('cases') as { runs: Record<string, Record<string, unknown>> };
    const [runId, run] = Object.entries(raw.runs)[0];
    run.lastHeartbeatAtMs = CASES_NOW - MIN;
    delete run.endReason;
    delete run.endedAtMs;
    run.status = 'in_progress';
    const session = normalize(raw, config, CASES_NOW).sessions.find((x) => x.runId === runId);
    expect(session?.lastHeartbeatMs).toBe(CASES_NOW - MIN);
    expect(session && endReason(session, CASES_NOW).kind).toBe('running');
    expect(session && endReason(session, CASES_NOW + 2 * MIN).kind).toBe('crash');
  });

  it('gives every session of the cases fixture a label', () => {
    const sessions = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
    for (const x of sessions) expect(endReason(applyOverride(x, null), CASES_NOW).label).not.toBe('');
  });
});
