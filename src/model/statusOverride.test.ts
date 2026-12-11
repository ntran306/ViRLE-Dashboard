import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { moduleSummary, overviewStats } from './aggregate.ts';
import { defaultConfig as config } from './config.ts';
import { csvRows } from './csv.ts';
import { applyFilters } from './filters.ts';
import { normalize } from './normalize.ts';
import {
  applyOverride, applyStatusOverrides, effectiveStatus, isActiveOverride, overrideHistoryText, overrideTip,
  parseStatusOverride, type StatusOverride,
} from './statusOverride.ts';
import { applySubset } from './subset.ts';
import { kpis, sceneFunnel, sessionMatrix, sessionsPerDayByStatus } from './visuals.ts';

const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
const byId = (id: string) => {
  const s = cases.find((c) => c.runId === id);
  if (!s) throw new Error(id);
  return s;
};
// User10: quit_early, M3 left. User2: quit_early, M0 + M1 completed, M2 left.
const U10 = byId('20261122T150000Z_c010');
const U2 = byId('20261112T160000Z_c002');
const AT = Date.UTC(2026, 11, 10, 9, 30);
const o = (over: Partial<StatusOverride> = {}): StatusOverride => ({ by: 'jane@x.org', atMs: AT, ...over });

describe('parseStatusOverride', () => {
  it('accepts a status (with a note) and a clear', () => {
    expect(parseStatusOverride({ status: 'completed', by: 'a', atMs: 1 })).toEqual({ status: 'completed', by: 'a', atMs: 1 });
    expect(parseStatusOverride({ status: 'quit_early', by: 'a', atMs: 1, note: 'n' })).toEqual({ status: 'quit_early', by: 'a', atMs: 1, note: 'n' });
    expect(parseStatusOverride({ cleared: true, by: 'a', atMs: 1 })).toEqual({ cleared: true, by: 'a', atMs: 1 });
  });
  it.each([
    null, 'x', {},
    { status: 'completed', atMs: 1 },
    { status: 'completed', by: 'a' },
    { status: 'stale', by: 'a', atMs: 1 },
    { by: 'a', atMs: 1 },
    { cleared: true, status: 'completed', by: 'a', atMs: 1 },
    // Module overrides are not allowed (the rules deny them): such a record is ignored whole.
    { modules: { M4: 'completed' }, by: 'a', atMs: 1 },
    { status: 'completed', modules: { M4: 'completed' }, by: 'a', atMs: 1 },
    { cleared: true, modules: { M4: 'completed' }, by: 'a', atMs: 1 },
    { status: 'completed', modules: {}, by: 'a', atMs: 1 },
  ])('rejects %j', (v) => {
    expect(parseStatusOverride(v)).toBeNull();
  });
});

describe('effectiveStatus', () => {
  it('| override | result | table', () => {
    expect(effectiveStatus(U10)).toBe('quit_early');
    expect(effectiveStatus(U10, null)).toBe('quit_early');
    expect(effectiveStatus(U10, o({ status: 'completed' }))).toBe('completed');
    expect(effectiveStatus(U10, o({ cleared: true }))).toBe('quit_early');
    // The override wins over any computed status, stale included.
    expect(effectiveStatus({ status: 'stale' }, o({ status: 'in_progress' }))).toBe('in_progress');
    expect(effectiveStatus({ status: 'stale' }, o({ status: 'completed' }))).toBe('completed');
  });
  it('isActiveOverride', () => {
    expect(isActiveOverride(undefined)).toBe(false);
    expect(isActiveOverride(o({ cleared: true }))).toBe(false);
    expect(isActiveOverride(o())).toBe(false);
    expect(isActiveOverride(o({ status: 'completed' }))).toBe(true);
  });
});

describe('applyOverride', () => {
  it('replaces the status only, keeps the computed one, never mutates, leaves modules alone', () => {
    const e = applyOverride(U10, o({ status: 'completed', note: 'did everything asked' }));
    expect(e).not.toBe(U10);
    expect(e.status).toBe('completed');
    expect(e.override).toEqual({ by: 'jane@x.org', atMs: AT, note: 'did everything asked', statusOriginal: 'quit_early' });
    expect(U10.status).toBe('quit_early');
    expect(U10.override).toBeUndefined();
    // Module data is the very same objects.
    expect(e.modules).toBe(U10.modules);
    expect(e.sceneVisits).toBe(U10.sceneVisits);
  });
  it('returns the same object for none or a clear', () => {
    expect(applyOverride(U10, undefined)).toBe(U10);
    expect(applyOverride(U10, o({ cleared: true }))).toBe(U10);
  });
  it('applyStatusOverrides keeps the array when nothing applies', () => {
    expect(applyStatusOverrides(cases, undefined)).toBe(cases);
    expect(applyStatusOverrides(cases, new Map())).toBe(cases);
    expect(applyStatusOverrides(cases, new Map([['nope', o({ status: 'completed' })]]))).toBe(cases);
    const out = applyStatusOverrides(cases, new Map([[U10.runId, o({ status: 'completed' })]]));
    expect(out).not.toBe(cases);
    expect(out.filter((s, i) => s !== cases[i]).map((s) => s.runId)).toEqual([U10.runId]);
  });
  it('texts', () => {
    expect(overrideTip({ by: 'jane@x.org', atMs: 1 }, 'quit early', () => 'D')).toBe('Set by jane@x.org on D; recorded as quit early');
    expect(overrideTip({ by: 'j', atMs: 1, note: 'n' }, 'quit early', () => 'D')).toBe('Set by j on D; recorded as quit early\n“n”');
    expect(overrideHistoryText(o({ status: 'completed' }), () => 'D')).toBe('Set status completed by jane@x.org on D');
    expect(overrideHistoryText(o({ cleared: true }), () => 'D')).toBe('Cleared the status override by jane@x.org on D');
  });
});

describe('overrides replace the overall status everywhere it is counted; module numbers stay as recorded', () => {
  const overrides = new Map([
    [U10.runId, o({ status: 'completed' })],
    [U2.runId, o({ status: 'in_progress' })],
  ]);
  const eff = applyStatusOverrides(cases, overrides);

  it('KPI completed and the overview status counts', () => {
    expect(kpis(eff).completed).toBe(kpis(cases).completed + 1);
    const before = overviewStats(cases), after = overviewStats(eff);
    expect(after.completed).toBe(before.completed + 1);
    expect(after.quitEarly).toBe(before.quitEarly - 2);
  });
  it('the status filter', () => {
    expect(applyFilters(eff, { env: 'all', status: ['completed'] }).map((s) => s.runId)).toContain(U10.runId);
    expect(applyFilters(eff, { env: 'all', status: ['quit_early'] }).map((s) => s.runId)).not.toContain(U10.runId);
    expect(applyFilters(eff, { env: 'all', status: ['in_progress'] }).map((s) => s.runId)).toContain(U2.runId);
  });
  it('module funnel, completion, drop-off, scene funnel, subsets and V6 are unchanged', () => {
    expect(overviewStats(eff).funnel).toEqual(overviewStats(cases).funnel);
    for (const m of ['M0', 'M1', 'M2', 'M3', 'M4'] as const) {
      expect(moduleSummary(eff, m, config)).toEqual(moduleSummary(cases, m, config));
      expect(sceneFunnel(eff, m, config)).toEqual(sceneFunnel(cases, m, config));
    }
    expect(applySubset(eff, { module: 'M3', state: 'left' }).map((s) => s.runId)).toContain(U10.runId);
    expect(sessionMatrix(eff)).toEqual(sessionMatrix(cases));
  });
  it('V3 stacks count the statuses set by hand', () => {
    const day = sessionsPerDayByStatus(eff).find((r) => r.status === 'completed' && r.byHand === 1);
    expect(day?.day).toBe('2026-11-22');
    expect(sessionsPerDayByStatus(cases).every((r) => r.byHand === 0)).toBe(true);
  });
  it('CSV: sessions.csv has the status in effect plus the original and who set it; module CSVs are as recorded', () => {
    const rows = csvRows(eff), base = csvRows(cases);
    const s10 = rows['sessions.csv'].find((r) => r.runId === U10.runId)!;
    expect(s10).toMatchObject({
      status: 'completed', statusOriginal: 'quit_early', statusOverride: 'completed', statusSetBy: 'jane@x.org',
      statusSetAtUtc: '2026-12-10T09:30:00.000Z', M3_state: 'left',
    });
    const plain = rows['sessions.csv'].find((r) => r.runId === cases[0].runId)!;
    expect(plain).toMatchObject({ statusOriginal: plain.status, statusOverride: undefined, statusSetBy: undefined, statusSetAtUtc: undefined });
    expect(rows['module_visits.csv']).toEqual(base['module_visits.csv']);
    expect(rows['scene_visits.csv']).toEqual(base['scene_visits.csv']);
  });
});
