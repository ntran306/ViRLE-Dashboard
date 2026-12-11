import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { moduleSummary, overviewStats } from './aggregate.ts';
import { defaultConfig as config } from './config.ts';
import { csvRows } from './csv.ts';
import { applyFilters } from './filters.ts';
import { normalize } from './normalize.ts';
import {
  applyOverride, applyStatusOverrides, effectiveModuleState, effectiveStatus, isActiveOverride, overrideHistoryText, overrideTip,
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
  it('accepts a status, modules, both, and a clear', () => {
    expect(parseStatusOverride({ status: 'completed', by: 'a', atMs: 1 })).toEqual({ status: 'completed', by: 'a', atMs: 1 });
    expect(parseStatusOverride({ modules: { M4: 'completed' }, by: 'a', atMs: 1, note: 'n' })).toEqual({ modules: { M4: 'completed' }, by: 'a', atMs: 1, note: 'n' });
    expect(parseStatusOverride({ cleared: true, by: 'a', atMs: 1 })).toEqual({ cleared: true, by: 'a', atMs: 1 });
  });
  it.each([
    null, 'x', {},
    { status: 'completed', atMs: 1 },
    { status: 'completed', by: 'a' },
    { status: 'stale', by: 'a', atMs: 1 },
    { modules: { M5: 'completed' }, by: 'a', atMs: 1 },
    { modules: { M4: 'quit_early' }, by: 'a', atMs: 1 },
    { modules: 'completed', by: 'a', atMs: 1 },
    { by: 'a', atMs: 1 },
    { modules: {}, by: 'a', atMs: 1 },
    { cleared: true, status: 'completed', by: 'a', atMs: 1 },
  ])('rejects %j', (v) => {
    expect(parseStatusOverride(v)).toBeNull();
  });
});

describe('effectiveStatus / effectiveModuleState', () => {
  it('| override | result | table', () => {
    expect(effectiveStatus(U10)).toBe('quit_early');
    expect(effectiveStatus(U10, null)).toBe('quit_early');
    expect(effectiveStatus(U10, o({ modules: { M3: 'completed' } }))).toBe('quit_early');
    expect(effectiveStatus(U10, o({ status: 'completed' }))).toBe('completed');
    expect(effectiveStatus(U10, o({ cleared: true }))).toBe('quit_early');
    expect(effectiveStatus({ status: 'stale' }, o({ status: 'in_progress' }))).toBe('in_progress');
  });
  it('module: unreached stays not_started; reached takes the override', () => {
    expect(effectiveModuleState(U10, 'M3')).toBe('left');
    expect(effectiveModuleState(U10, 'M3', o({ modules: { M3: 'completed' } }))).toBe('completed');
    expect(effectiveModuleState(U10, 'M3', o({ status: 'completed' }))).toBe('left');
    expect(effectiveModuleState(U10, 'M4', o({ modules: { M4: 'completed' } }))).toBe('not_started');
    expect(effectiveModuleState(U10, 'M3', o({ cleared: true }))).toBe('left');
  });
  it('isActiveOverride', () => {
    expect(isActiveOverride(undefined)).toBe(false);
    expect(isActiveOverride(o({ cleared: true }))).toBe(false);
    expect(isActiveOverride(o({ modules: {} }))).toBe(false);
    expect(isActiveOverride(o({ status: 'completed' }))).toBe(true);
  });
});

describe('applyOverride', () => {
  it('replaces status and module state, keeps the computed values, never mutates', () => {
    const e = applyOverride(U10, o({ status: 'completed', modules: { M3: 'completed' }, note: 'cut short' }));
    expect(e).not.toBe(U10);
    expect(e.status).toBe('completed');
    expect(e.override).toEqual({ by: 'jane@x.org', atMs: AT, note: 'cut short', statusOriginal: 'quit_early' });
    expect(e.modules.M3).toMatchObject({ state: 'completed', completed: true, completedSource: 'override' });
    expect(e.modules.M3?.override).toMatchObject({ stateOriginal: 'left', completedSourceOriginal: null, by: 'jane@x.org' });
    expect(U10.status).toBe('quit_early');
    expect(U10.modules.M3?.state).toBe('left');
    expect(U10.override).toBeUndefined();
    // Everything else is the same data.
    expect(e.sceneVisits).toBe(U10.sceneVisits);
    expect(e.modules.M3?.scenes).toBe(U10.modules.M3?.scenes);
  });
  it('a module-only override keeps the status and has no statusOriginal', () => {
    const e = applyOverride(U2, o({ modules: { M2: 'completed' } }));
    expect(e.status).toBe('quit_early');
    expect(e.override).toEqual({ by: 'jane@x.org', atMs: AT });
    expect(e.modules.M1).toBe(U2.modules.M1);
  });
  it('returns the same object for none, a clear, or only unreached modules', () => {
    expect(applyOverride(U10, undefined)).toBe(U10);
    expect(applyOverride(U10, o({ cleared: true }))).toBe(U10);
    expect(applyOverride(U10, o({ modules: { M4: 'completed' } }))).toBe(U10);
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
    expect(overrideTip({ by: 'j', atMs: 1, note: 'n' }, 'left', () => 'D')).toBe('Set by j on D; recorded as left\n“n”');
    expect(overrideHistoryText(o({ status: 'completed', modules: { M4: 'completed', M0: 'left' } }), () => 'D'))
      .toBe('Set status completed, M0 quit early, M4 completed by jane@x.org on D');
    expect(overrideHistoryText(o({ cleared: true }), () => 'D')).toBe('Cleared the status override by jane@x.org on D');
  });
});

describe('overrides replace the computed values everywhere numbers are counted', () => {
  const overrides = new Map([
    [U10.runId, o({ status: 'completed', modules: { M3: 'completed' } })],
    [U2.runId, o({ modules: { M2: 'not_started' } })],
  ]);
  const eff = applyStatusOverrides(cases, overrides);
  const e10 = eff.find((s) => s.runId === U10.runId)!;

  it('KPI completed, overview counts and the module funnel', () => {
    expect(kpis(eff).completed).toBe(kpis(cases).completed + 1);
    const before = overviewStats(cases), after = overviewStats(eff);
    expect(after.completed).toBe(before.completed + 1);
    expect(after.quitEarly).toBe(before.quitEarly - 1);
    const f = (st: typeof before, m: string) => st.funnel.find((x) => x.module === m)!;
    expect(f(after, 'M3').completed).toBe(f(before, 'M3').completed + 1);
    expect(f(after, 'M3').started).toBe(f(before, 'M3').started);
    // M2 set to "not started" by hand: no longer counted as started.
    expect(f(after, 'M2').started).toBe(f(before, 'M2').started - 1);
  });
  it('the status filter and the session subsets', () => {
    expect(applyFilters(eff, { env: 'all', status: ['completed'] }).map((s) => s.runId)).toContain(U10.runId);
    expect(applyFilters(eff, { env: 'all', status: ['quit_early'] }).map((s) => s.runId)).not.toContain(U10.runId);
    expect(applySubset(eff, { module: 'M3', state: 'completed' }).map((s) => s.runId)).toContain(U10.runId);
    expect(applySubset(eff, { module: 'M2' }).map((s) => s.runId)).not.toContain(U2.runId);
  });
  it('module completion %, drop-off ("quit early") and the scene funnel', () => {
    const before = moduleSummary(cases, 'M3', config), after = moduleSummary(eff, 'M3', config);
    expect(after.completed).toBe(before.completed + 1);
    expect(after.dropOff.reduce((t, d) => t + d.n, 0)).toBe(before.dropOff.reduce((t, d) => t + d.n, 0) - 1);
    const funnel = sceneFunnel(eff, 'M3', config);
    expect(funnel.every((r) => r.completedSessions >= sceneFunnel(cases, 'M3', config).find((b) => b.label === r.label)!.completedSessions)).toBe(true);
    expect(funnel.some((r) => r.byHand === 1)).toBe(true);
    expect(moduleSummary(eff, 'M2', config).started).toBe(moduleSummary(cases, 'M2', config).started - 1);
  });
  it('V3 stacks and the V6 matrix carry the override', () => {
    const day = sessionsPerDayByStatus(eff).find((r) => r.status === 'completed' && r.byHand === 1);
    expect(day?.day).toBe('2026-11-22');
    const cell = sessionMatrix(eff).find((c) => c.runId === U10.runId && c.module === 'M3');
    expect(cell).toMatchObject({ state: 'completed', override: { stateOriginal: 'left', by: 'jane@x.org' } });
    expect(sessionMatrix(eff).find((c) => c.runId === U10.runId && c.module === 'M0')?.override).toBeUndefined();
  });
  it('CSV: effective values plus the original, the override and who set it', () => {
    const rows = csvRows(eff);
    const s10 = rows['sessions.csv'].find((r) => r.runId === U10.runId)!;
    expect(s10).toMatchObject({
      status: 'completed', statusOriginal: 'quit_early', statusOverride: 'completed', statusSetBy: 'jane@x.org',
      statusSetAtUtc: '2026-12-10T09:30:00.000Z', M3_state: 'completed',
    });
    const s2 = rows['sessions.csv'].find((r) => r.runId === U2.runId)!;
    expect(s2).toMatchObject({ status: 'quit_early', statusOriginal: 'quit_early', statusOverride: undefined, statusSetBy: 'jane@x.org', M2_state: 'not_started' });
    const plain = rows['sessions.csv'].find((r) => r.runId === cases[0].runId)!;
    expect(plain).toMatchObject({ statusOriginal: plain.status, statusOverride: undefined, statusSetBy: undefined, statusSetAtUtc: undefined });
    const m3 = rows['module_visits.csv'].find((r) => r.runId === U10.runId && r.module === 'M3')!;
    expect(m3).toMatchObject({ state: 'completed', completed: true, completedSource: 'override', stateOriginal: 'left', stateOverride: 'completed' });
    const m0 = rows['module_visits.csv'].find((r) => r.runId === U2.runId && r.module === 'M0')!;
    expect(m0).toMatchObject({ stateOriginal: 'completed', stateOverride: undefined });
    expect(e10.modules.M3?.override?.stateOriginal).toBe('left');
  });
});
