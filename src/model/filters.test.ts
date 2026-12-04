import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig as config } from './config.ts';
import { applyFilters, DEFAULT_FILTERS, parseFilters, serializeFilters } from './filters.ts';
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
