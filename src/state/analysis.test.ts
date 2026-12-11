// getAnalysis applies status overrides before the study split and the filters, and rebuilds when they change.
import { describe, expect, it } from 'vitest';
import { defaultConfig as config } from '../model/config.ts';
import { normalize } from '../model/normalize.ts';
import type { StatusOverride } from '../model/statusOverride.ts';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { getAnalysis } from './analysis.ts';
import type { ViewFilters } from './url.ts';

const dataset = normalize(loadFixture('cases'), config, CASES_NOW);
const U10 = '20261122T150000Z_c010';
const filters = (over: Partial<ViewFilters> = {}): ViewFilters => ({ env: 'all', dev: true, ...over });

describe('getAnalysis with status overrides', () => {
  const overrides = new Map<string, StatusOverride>([[U10, { status: 'completed', by: 'a@x.org', atMs: 1 }]]);

  it('every view sees the effective status; the computed one stays on the session', () => {
    const a = getAnalysis(dataset, filters(), config, undefined, overrides);
    expect(a.byRunId(U10)?.status).toBe('completed');
    expect(a.byRunId(U10)?.override?.statusOriginal).toBe('quit_early');
    expect(a.byRunId(U10)?.modules).toBe(dataset.sessions.find((s) => s.runId === U10)?.modules);
    expect(a.allSessions.find((s) => s.runId === U10)?.status).toBe('completed');
    expect(a.all().overview.completed).toBe(getAnalysis(dataset, filters(), config).all().overview.completed + 1);
    expect(getAnalysis(dataset, filters({ status: ['completed'] }), config, undefined, overrides).sessions.map((s) => s.runId)).toContain(U10);
    expect(dataset.sessions.find((s) => s.runId === U10)?.status).toBe('quit_early');
  });

  it('a new overrides map rebuilds the cache; the same map reuses it', () => {
    const a = getAnalysis(dataset, filters(), config, undefined, overrides);
    expect(getAnalysis(dataset, filters(), config, undefined, overrides)).toBe(a);
    const cleared = new Map<string, StatusOverride>([[U10, { cleared: true, by: 'a@x.org', atMs: 2 }]]);
    expect(getAnalysis(dataset, filters(), config, undefined, cleared).byRunId(U10)?.status).toBe('quit_early');
  });
});
