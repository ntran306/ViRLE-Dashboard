// Pearson / Spearman / n of the survey correlation table (correlation.ts) on hand-made data.
import { describe, expect, it } from 'vitest';
import { correlate, correlationTable, fmtCorr, ranks, spearman } from './correlation.ts';
import type { SurveyDataset } from './survey.ts';
import type { ActiveSurvey } from './surveyScores.ts';
import type { ModuleVisit, Session } from './types.ts';

describe('ranks and Spearman', () => {
  it('gives tied values the mean of their ranks', () => {
    expect(ranks([10, 20, 20, 5])).toEqual([2, 3.5, 3.5, 1]);
    expect(ranks([])).toEqual([]);
  });
  it('is 1 for any monotone relation and −1 for a reversed one', () => {
    expect(spearman([1, 2, 3, 4], [1, 8, 27, 64])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [9, 4, 1, 0])).toBeCloseTo(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
  });
  it('matches a textbook value with ties (ρ on average ranks)', () => {
    // ranks x = 1,2,3,4,5; ranks y = 1.5,1.5,3,5,4 → Pearson of the ranks = 0.8721
    expect(spearman([1, 2, 3, 4, 5], [2, 2, 3, 9, 4])).toBeCloseTo(0.8721, 4);
  });
});

describe('correlate', () => {
  it('returns n, r and ρ; nothing below n = 3', () => {
    const c = correlate([[1, 2], [2, 4], [3, 5], [4, 4], [5, 6]]);
    expect(c.n).toBe(5);
    expect(c.r).toBeCloseTo(0.8528, 4);
    expect(c.rho).toBeCloseTo(0.8208, 4);
    expect(correlate([[1, 2], [2, 3]])).toEqual({ n: 2, r: null, rho: null });
    expect(correlate([[1, 2], [Number.NaN, 3], [2, 3]]).n).toBe(2);
  });
  it('formats with a real minus sign', () => {
    expect(fmtCorr(-0.456)).toBe('−0.46');
    expect(fmtCorr(0.999)).toBe('1.00');
    expect(fmtCorr(-0.001)).toBe('0.00');
    expect(fmtCorr(null)).toBe('—');
  });
});

describe('correlationTable', () => {
  const visit = (activeSec: number, pre: number | null, post: number | null): ModuleVisit => ({
    runId: 'r', module: 'M1', state: 'completed', scenes: [], startedMs: 0, activeSec, wallSec: null, completed: true,
    completedSource: 'computed', requiredMissing: [], optionalDone: [],
    pre: pre === null ? null : { correct: 0, graded: 1, pct: pre, questionIds: [] },
    post: post === null ? null : { correct: 0, graded: 1, pct: post, questionIds: [] },
    deltaPct: null, gain: pre !== null && post !== null && pre < 100 ? (post - pre) / (100 - pre) : null, replays: 0, lastScene: 'x',
  });
  const session = (runId: string, participantId: string, startedMs: number, mv: ModuleVisit): Session => ({
    runId, participantId, environment: 'device', status: 'completed', orphan: false, missingRows: 0, startedMs,
    pauseCount: 0, pausedTotalSec: 0, build: '1.0', modules: { M1: mv }, sceneVisits: [],
  });
  const dataset: SurveyDataset = {
    name: 'd', instrument: 'SUS', by: 'x', atMs: 0,
    columns: { c00: { label: 'SUS', type: 'number' }, c01: { label: 'Group', type: 'category' } },
    rows: { user1: { c00: 10, c01: 'A' }, user2: { c00: 20 }, user3: { c00: 30 }, user4: { c00: 40 } },
  };
  const active: ActiveSurvey[] = [{ datasetId: 'd1', instrument: 'SUS', dataset }];
  const sessions = [
    session('a', 'User1', 1, visit(60, 0, 20)),
    session('b', 'User2', 1, visit(120, 0, 40)),
    session('c', 'User3', 1, visit(180, 0, 60)),
    session('d', 'User4', 1, visit(240, null, 80)),
    // A later run of User1 is ignored: the earliest run that visited the module counts.
    session('a2', 'user1', 9, visit(6000, 0, 100)),
    session('p', 'pending', 1, visit(1, 0, 0)),
  ];
  const table = correlationTable(sessions, active, 5);
  const row = (measure: string, module = 'M1') => table.find((r) => r.measure === measure && r.module === module);

  it('uses number columns only, every measure × module', () => {
    expect(table).toHaveLength(15);
    expect(new Set(table.map((r) => r.column.key))).toEqual(new Set(['c00']));
  });
  it('minutes and post % use the earliest run; gain only paired participants', () => {
    expect(row('minutes')).toMatchObject({ n: 4, small: true });
    expect(row('minutes')?.r).toBeCloseTo(1);
    expect(row('post')?.rho).toBeCloseTo(1);
    expect(row('gain')).toMatchObject({ n: 3 });
    expect(row('minutes', 'M0')).toMatchObject({ n: 0, r: null, rho: null });
  });
  it('is empty without number columns', () => {
    expect(correlationTable(sessions, [], 5)).toEqual([]);
  });
});
