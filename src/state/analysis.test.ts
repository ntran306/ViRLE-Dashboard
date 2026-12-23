// getAnalysis applies status overrides before the study split and the filters, and rebuilds when they change.
// D7: the subgroup filters (build, …) narrow `sessions`, so every chart, table and aggregate built from it follows.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aggregateAll } from '../model/aggregate.ts';
import { defaultConfig as config } from '../model/config.ts';
import { flowCounts } from '../model/flow.ts';
import { pathLinks } from '../model/paths.ts';
import type { Session } from '../model/types.ts';
import { normalize } from '../model/normalize.ts';
import type { StatusOverride } from '../model/statusOverride.ts';
import { CASES_NOW, loadFixture, ROOT } from '../test/fixtures.ts';
import { getAnalysis } from './analysis.ts';
import { describeFilters, type ViewFilters } from './url.ts';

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

describe('D7 subgroup filters reach every chart', () => {
  // synthetic-200 with every second run on build 1.1 (as `npm run fixture:builds` writes it), the rest unrecorded = 1.0.
  const raw = structuredClone(loadFixture('synthetic-200')) as { runs: Record<string, Record<string, unknown>> };
  Object.values(raw.runs).forEach((r, i) => { if (i % 2) Object.assign(r, { build: '1.1', headsetId: `Quest-0${(i % 3) + 1}`, llmAssistant: i % 3 === 1 }); });
  const ds = normalize(raw, config, Date.UTC(2026, 11, 1));
  const all = getAnalysis(ds, filters());
  const b11 = getAnalysis(ds, filters({ facets: { build: '1.1' } }));
  const only11 = all.sessions.filter((s) => s.build === '1.1');

  it('the filtered sessions are exactly the build-1.1 runs, and the cache key tells the views apart', () => {
    expect(only11.length).toBeGreaterThan(20);
    expect(only11.length).toBeLessThan(all.sessions.length);
    expect(b11.sessions.map((s) => s.runId)).toEqual(only11.map((s) => s.runId));
    expect(b11).not.toBe(all);
    expect(describeFilters(b11.filters)).toContain('App build 1.1');
  });

  it('every aggregate (Overview, Module, Questions pages) is computed from the filtered sessions only', () => {
    expect(b11.all()).toEqual(aggregateAll(only11, config));
    expect(b11.all().overview.sessions).not.toBe(all.all().overview.sessions);
    expect(b11.all().modules.map((m) => m.started)).not.toEqual(all.all().modules.map((m) => m.started));
  });

  it('the flow chart (V26) and the path view (V27) follow the filter too', () => {
    const started = (sessions: Session[]) => sessions.filter((s) => s.sceneVisits.length).length;
    expect(flowCounts(b11).included.runs).toBe(started(only11));
    expect(flowCounts(b11).included.runs).not.toBe(flowCounts(all).included.runs);
    for (const scope of ['modules', 'M1', 'M4'] as const) {
      expect(pathLinks(b11.sessions, config, scope)).toEqual(pathLinks(only11, config, scope));
      expect(pathLinks(b11.sessions, config, scope).n).toBeLessThan(pathLinks(all.sessions, config, scope).n);
    }
  });

  it('offers a control only for facets with more than one value; a set facet stays to be cleared', () => {
    expect(all.facetChoices().map((c) => c.facet)).toEqual(['build', 'headset', 'llm']);
    expect(all.facetChoices()[0].options.map((o) => o.value)).toEqual(['1.0', '1.1']);
    expect(getAnalysis(dataset, filters()).facetChoices()).toEqual([]);
    expect(getAnalysis(dataset, filters({ facets: { build: '1.1' } })).facetChoices().map((c) => c.facet)).toEqual(['build']);
  });

  // A participant's page lists every run of that person (dev trials behind a toggle), whatever the filters say.
  it('charts and pages read the filtered `a.sessions`: only the Live and participant pages list every session (by design)', () => {
    const dirs = ['src/charts', 'src/pages'];
    const offenders = dirs.flatMap((d) => readdirSync(`${ROOT}${d}`).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
      .filter((f) => !f.includes('.test.')).map((f) => `${d}/${f}`))
      .filter((f) => /\ballSessions\b|dataset\.sessions/.test(readFileSync(`${ROOT}${f}`, 'utf8')));
    expect(offenders).toEqual(['src/pages/LivePage.tsx', 'src/pages/ParticipantPage.tsx', 'src/pages/SessionPathSection.tsx', 'src/pages/TutorPage.tsx']);
    // The session page looks past the filters once, for the switch between one person's runs; no number uses them.
    const path = readFileSync(`${ROOT}src/pages/SessionPathSection.tsx`, 'utf8');
    expect(path.match(/\ballSessions\b|dataset\.sessions/g)).toHaveLength(1);
    expect(path).toContain('personRuns(a.dataset.sessions,');
    // The Tutor page looks past the filters once, to word its empty states ("none yet" or "none in view").
    const tutor = readFileSync(`${ROOT}src/pages/TutorPage.tsx`, 'utf8');
    expect(tutor.match(/\ballSessions\b|dataset\.sessions/g)).toHaveLength(1);
    expect(tutor).toContain('tutorPresence(a.allSessions,');
  });
});
