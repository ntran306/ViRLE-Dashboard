import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig as config } from './config.ts';
import { applyFilters, DEFAULT_FILTERS, FACETS, facetKey, facetOptions, facetValue, parseFilters, serializeFilters, visibleFacets } from './filters.ts';
import { normalize } from './normalize.ts';

const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
const ids = (f: Parameters<typeof applyFilters>[1]): string[] => applyFilters(cases, f).map((s) => s.runId.slice(-4)).sort();

describe('§4.3 filters', () => {
  it('env: device by default (editor hidden), all shows everything', () => {
    expect(ids(DEFAULT_FILTERS)).toHaveLength(9);
    expect(ids({ env: 'all' })).toHaveLength(10);
  });
  it('from/to: local days, inclusive', () => {
    expect(ids({ env: 'all', from: '2026-11-14', to: '2026-11-16' })).toEqual(['c003', 'c004', 'c005']);
    expect(ids({ env: 'all', from: '2026-12-02' })).toEqual(['c006', 'c007']);
  });
  it('status list and q substring', () => {
    expect(ids({ env: 'all', status: ['stale', 'unknown'] })).toEqual(['c005', 'c006']);
    expect(ids({ env: 'all', q: 'pend' })).toEqual(['c007']);
    expect(ids({ env: 'all', q: 'C010' })).toEqual(['c010']);
  });
  it('parse / serialize round trip; bad values fall back to defaults', () => {
    const f = parseFilters('?env=all&from=2026-11-01&to=2026-11-30&status=completed,stale,bogus&q=User');
    expect(f).toEqual({ env: 'all', from: '2026-11-01', to: '2026-11-30', status: ['completed', 'stale'], q: 'User' });
    expect(parseFilters(serializeFilters(f))).toEqual(f);
    expect(parseFilters('env=x&from=11/01/2026')).toEqual({ env: 'device' });
    expect(serializeFilters(DEFAULT_FILTERS)).toBe('');
  });
});

describe('D7 subgroup filters (facets)', () => {
  // cases.json sends no A7 field: give two runs a build, a headset and the flags by hand.
  const sessions = cases.map((s, i) => (i < 2 ? { ...s, build: '1.1', headsetId: 'Quest-02', personalization: true, llmAssistant: i === 0, site: 'Lab A', course: 'CM 101' } : s));
  const pick = (facets: Record<string, string>) => applyFilters(sessions, { env: 'all', facets }).map((s) => s.runId);

  it('facetValue reads the run fields; booleans read on / off; missing = not recorded', () => {
    expect(FACETS.map((k) => facetValue(sessions[0], k))).toEqual(['Lab A', 'CM 101', '1.1', 'Quest-02', 'on', 'on']);
    expect(FACETS.map((k) => facetKey(sessions[5], k))).toEqual(['none', 'none', '1.0', 'none', 'none', 'none']);
    expect(facetValue(sessions[1], 'llm')).toBe('off');
  });

  it('keeps only the sessions with the picked value, `none` = not recorded, and combines with the other filters', () => {
    expect(pick({ build: '1.1' })).toEqual([sessions[0].runId, sessions[1].runId]);
    expect(pick({ build: '1.0' })).toHaveLength(8);
    expect(pick({ llm: 'on' })).toEqual([sessions[0].runId]);
    expect(pick({ llm: 'off' })).toEqual([sessions[1].runId]);
    expect(pick({ llm: 'none' })).toHaveLength(8);
    expect(pick({ build: '1.1', llm: 'off' })).toEqual([sessions[1].runId]);
    expect(pick({ site: 'Lab A', course: 'CM 101' })).toHaveLength(2);
    expect(pick({ headset: 'Quest-09' })).toEqual([]);
  });

  it('options sort numerically with `none` last; a facet shows only with > 1 value or when set', () => {
    expect(facetOptions(sessions, 'build')).toEqual([{ value: '1.0', n: 8 }, { value: '1.1', n: 2 }]);
    expect(facetOptions(sessions, 'llm')).toEqual([{ value: 'off', n: 1 }, { value: 'on', n: 1 }, { value: 'none', n: 8 }]);
    expect(facetOptions([{ ...cases[0], build: '1.10' }, { ...cases[1], build: '1.9' }], 'build').map((o) => o.value)).toEqual(['1.9', '1.10']);
    expect(visibleFacets(sessions, {})).toEqual([...FACETS]);
    // Today's data: every run is build 1.0 with nothing else recorded → no subgroup control at all.
    expect(visibleFacets(cases, {})).toEqual([]);
    expect(visibleFacets(cases, { facets: { build: '1.1' } })).toEqual(['build']);
  });

  it('round-trips through the URL in a fixed order; empty values are dropped', () => {
    const f = parseFilters('?env=all&llm=off&build=1.1&site=Lab%20A&course=');
    expect(f).toEqual({ env: 'all', facets: { llm: 'off', build: '1.1', site: 'Lab A' } });
    expect(serializeFilters(f)).toBe('env=all&site=Lab+A&build=1.1&llm=off');
    expect(parseFilters(serializeFilters(f))).toEqual(f);
  });
});
