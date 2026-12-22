import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture, rawAnswer, rawVirle, type RunIn } from '../test/fixtures.ts';
import {
  aggregateAll, answerKey, dist, isoWeek, itemStats, localDay, makePercentile, meanGain, moduleSummary, overviewStats,
  pearson, percentileOf, questionPairSummaries, questionSummaries, weeklyAccuracy,
} from './aggregate.ts';
import { defaultConfig as config } from './config.ts';
import { normalize } from './normalize.ts';
import { autoPairKey, pairQuestions } from './pairs.ts';
import { applySubset } from './subset.ts';
import type { ModulesConfig } from './types.ts';

const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;

describe('statistics helpers', () => {
  it('dist: linear-interpolated quartiles, mean; null when empty', () => {
    expect(dist([4, 1, 3, 2])).toEqual({ n: 4, min: 1, p25: 1.75, median: 2.5, p75: 3.25, max: 4, mean: 2.5 });
    expect(dist([7])).toEqual({ n: 1, min: 7, p25: 7, median: 7, p75: 7, max: 7, mean: 7 });
    expect(dist([])).toBeNull();
    expect(dist([Number.NaN])).toBeNull();
  });
  it('localDay / isoWeek (TZ=UTC in tests)', () => {
    expect(localDay(Date.UTC(2026, 11, 3, 23, 59))).toBe('2026-12-03');
    expect(isoWeek(Date.UTC(2026, 11, 3))).toBe('2026-W49');
    expect(isoWeek(Date.UTC(2027, 0, 1))).toBe('2026-W53');   // 2026 has 53 ISO weeks
    expect(isoWeek(Date.UTC(2024, 11, 30))).toBe('2025-W01');
    expect(isoWeek(Date.UTC(2026, 0, 1))).toBe('2026-W01');
  });
  it('percentile: mid-rank among values, plus the quartiles', () => {
    expect(percentileOf(30, [10, 20, 30, 40])).toEqual({ value: 30, p25: 17.5, median: 25, p75: 32.5, percentile: 62.5 });
    expect(percentileOf(5, [10, 20])?.percentile).toBe(0);
    expect(percentileOf(50, [10, 20])?.percentile).toBe(100);
    expect(makePercentile([])(1)).toBeNull();
  });
  it('pearson: null on zero variance', () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(pearson([1, 1, 1], [2, 4, 6])).toBeNull();
  });
});

describe('overviewStats on cases.json', () => {
  const o = overviewStats(cases);
  it('counts by effective status', () => {
    // B4: c003, c004, c009 say completed but miss modules → quit_early; only c001 has every module complete.
    expect(o).toMatchObject({ sessions: 10, completed: 1, quitEarly: 6, inProgress: 1, stale: 1 });   // + c005 unknown (orphan)
  });
  it('funnel M0..M4 (started vs completed)', () => {
    expect(o.funnel).toEqual([
      { module: 'M0', started: 6, completed: 5 },
      { module: 'M1', started: 4, completed: 3 },
      { module: 'M2', started: 4, completed: 2 },
      { module: 'M3', started: 3, completed: 1 },
      { module: 'M4', started: 2, completed: 2 },
    ]);
  });
  it('sessions per local day, sorted', () => {
    expect(o.sessionsPerDay.map((d) => d.day)).toEqual(['2026-11-10', '2026-11-12', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-18', '2026-11-20', '2026-11-22', '2026-12-02']);
    expect(o.sessionsPerDay.at(-1)?.n).toBe(2);
    expect(o.durationSec?.n).toBe(10);
  });
});

describe('moduleSummary on cases.json', () => {
  it('M4: completion, replays, paired Δ, gain', () => {
    const m = moduleSummary(cases, 'M4', config);
    expect(m).toMatchObject({ started: 2, completed: 2, completionPct: 100, replaySessionsPct: 50, pairedN: 2, meanDeltaPct: 50, gainN: 2, gainLeftOut: 0 });
    expect(m.meanGain).toBeCloseTo(0.75);   // c001 g = 1, c003 g = 0.5
    expect(m.branches).toEqual([{ branch: 'social', n: 0 }, { branch: 'ethical', n: 0 }, { branch: 'both', n: 2 }, { branch: 'none', n: 0 }]);
    const social = m.scenes.find((s) => s.scene === 'SocialIssues');
    expect(social).toMatchObject({ required: false, optional: true, visits: 3, sessions: 2, completedVisits: 3, completedSessions: 2, completionPct: 100, replaySessionsPct: 50 });
    expect(social?.entryCounts).toEqual({ next_scene: 1, menu_play: 1, replay: 1 });
  });
  it('M2: drop-off grouped by last scene', () => {
    const m = moduleSummary(cases, 'M2', config);
    expect(m.dropOff).toEqual([{ lastScene: 'M2 - PreQuestion1', n: 1 }, { lastScene: 'M2 - PreQuestion2', n: 1 }]);
    // B6: pre and post over the paired set only: c001, c009 (c002 has no post, c008 quit before answering).
    expect(m.prePct?.n).toBe(2);
    expect(m.postPct?.n).toBe(2);
    expect(m.pairedN).toBe(2);
    expect(moduleSummary(cases, 'M1', config).branches).toEqual([]);
  });
  it('M1: scenes table skips nothing tracked, flags optional trades; metrics numeric vs categorical; tasks', () => {
    const m = moduleSummary(cases, 'M1', config);
    expect(m.scenes.map((s) => s.scene)).toEqual(config.modules[1].scenes);
    expect(m.scenes.find((s) => s.scene === 'Carpentry')).toMatchObject({ optional: true, required: false, visits: 1 });
    expect(m.scenes.find((s) => s.scene === 'Laborers')).toMatchObject({ visits: 0, completionPct: null, durationSec: null });
    expect(m.metrics.find((x) => x.key === 'reba_score_total')?.numeric?.median).toBe(7);
    expect(m.metrics.find((x) => x.key === 'reba_risk_level')?.categorical).toEqual([{ value: 'medium', n: 3 }]);
    expect(m.metrics.find((x) => x.key === 'intro_video_watched')?.categorical).toEqual([{ value: 'true', n: 3 }]);
    expect(m.tasks.find((t) => t.taskId === 'exo_station_2')).toMatchObject({ n: 3, successPct: 0 });
  });
  it('M2/M3: recordOnly scenes are listed but never required; unknown scenes go at the end', () => {
    const m2 = moduleSummary(cases, 'M2', config).scenes;
    expect(m2.find((s) => s.scene === 'M2 - SensorLab')).toMatchObject({ required: false, optional: false, recordOnly: true });
    expect(m2.find((s) => s.scene === 'M2 - PreQuestion1')).toMatchObject({ required: true, recordOnly: false });
    const m3 = moduleSummary(cases, 'M3', config).scenes;
    expect(m3.at(-1)).toMatchObject({ scene: 'M3 - Bonus Lab', required: false, optional: false, recordOnly: false, visits: 1 });
  });
});

describe('answer options: placements that share a code (D3)', () => {
  const base = Date.UTC(2026, 11, 1);
  const RIGHT = 'EMG on Arm, IMU on Waist', RIGHT_SWAPPED_ORDER = 'IMU on Waist, EMG on Arm', WRONG = 'EMG on Waist, IMU on Arm';
  const run = (i: number, choice: string, choiceText: string | undefined, correct: boolean): RunIn => ({
    runId: `r${i}`, startedAtMs: base + i,
    rows: [{ seq: 1, module: 'M2', scene: 'M2 - PreQuestion3', startedAtMs: base + i, answers: { m2_pre3_x: rawAnswer('pre', choice, correct, 1, choiceText ? { choiceText } : {}) } }],
  });
  const summary = (...runs: RunIn[]) => {
    const { sessions } = normalize(rawVirle(...runs), config, base);
    return { sessions, q: questionSummaries(sessions)[0] };
  };

  it('answerKey: placements by their parts in any order, everything else by code', () => {
    expect(answerKey({ choice: 'emg+imu', choiceText: RIGHT })).toBe(RIGHT);
    expect(answerKey({ choice: 'imu+emg', choiceText: RIGHT_SWAPPED_ORDER })).toBe(RIGHT);
    expect(answerKey({ choice: 'emg+imu', choiceText: WRONG })).toBe(WRONG);
    expect(answerKey({ choice: 'b', choiceText: 'Focus on the task, not the tool' })).toBe('b');
    expect(answerKey({ choice: 'b' })).toBe('b');
  });
  it('a wrong placement is never merged into the right one; the right one counts once whatever the order', () => {
    const { q } = summary(run(1, 'emg+imu', RIGHT, true), run(2, 'emg+imu', WRONG, false), run(3, 'emg+imu', WRONG, false), run(4, 'imu+emg', RIGHT_SWAPPED_ORDER, true), run(5, 'imu+emg', RIGHT_SWAPPED_ORDER, true));
    expect(q.choices.map((c) => [c.choiceText, c.n, c.correct])).toEqual([[RIGHT, 3, true], [WRONG, 2, false]]);
    expect(q.topWrongChoice).toMatchObject({ key: WRONG, n: 2 });
    expect(q.correctPct).toBe(60);
  });
  it('the sessions link finds exactly the people counted; an old link by code still works', () => {
    const { sessions } = summary(run(1, 'emg+imu', RIGHT, true), run(2, 'emg+imu', WRONG, false), run(3, 'imu+emg', RIGHT_SWAPPED_ORDER, true));
    const ids = (choice: string) => applySubset(sessions, { question: 'm2_pre3_x', choice }).map((s) => s.runId).sort();
    expect(ids(RIGHT)).toEqual(['r1', 'r3']);
    expect(ids(WRONG)).toEqual(['r2']);
    expect(ids('emg+imu')).toEqual(['r1', 'r2']);
  });
  it('one answer marked right in some runs and wrong in others is "mixed", never the top wrong answer', () => {
    const { q } = summary(run(1, 'red', 'Red', true), run(2, 'red', 'Red', false), run(3, 'red', 'Red', false), run(4, 'green', 'Green', false));
    expect(q.choices[0]).toEqual({ key: 'red', choice: 'red', choiceText: 'Red', n: 3, correct: null, mixed: true });
    expect(q.topWrongChoice).toMatchObject({ key: 'green', n: 1 });
  });
});

describe('questionSummaries on cases.json', () => {
  const qs = questionSummaries(cases);
  it('graded question: % correct, choices, top wrong choice, attempts', () => {
    const q = qs.find((x) => x.questionId === 'm2_pre1_sensor_types');
    expect(q).toMatchObject({ module: 'M2', phase: 'pre', n: 3, graded: true, pctMultiAttempt: 100 / 3 });
    expect(q?.correctPct).toBeCloseTo(66.667, 2);
    expect(q?.meanAttempts).toBeCloseTo(4 / 3);
    expect(q?.choices).toEqual([
      { key: 'b', choice: 'b', choiceText: 'EMG', n: 2, correct: true },
      { key: 'd', choice: 'd', choiceText: 'Thermometer', n: 1, correct: false },
    ]);
    expect(q?.topWrongChoice).toEqual({ key: 'd', choice: 'd', choiceText: 'Thermometer', n: 1 });
  });
  it('ungraded question: choice counts, no % correct', () => {
    const q = qs.find((x) => x.questionId === 'm1_reba_activity');
    expect(q).toMatchObject({ graded: false, correctPct: null, n: 3 });
    expect(q?.choices.map((c) => c.choice).sort()).toEqual(['carpentry', 'electrician', 'masonry']);
    expect(q?.choices.every((c) => c.correct === null)).toBe(true);
    expect(q?.topWrongChoice).toBeUndefined();
  });
  it('first answer per session: the c003 replay does not double count', () => {
    const q = qs.find((x) => x.questionId === 'pre1_data_privacy');
    expect(q).toMatchObject({ n: 2, correctPct: 0 });
  });
  it('sorted by module, then phase, then id', () => {
    const order = qs.map((q) => `${q.module}:${q.phase}`);
    expect(order.indexOf('M1:post')).toBeGreaterThan(order.lastIndexOf('M1:pre'));
    expect(order.indexOf('M2:pre')).toBeGreaterThan(order.lastIndexOf('M1:post'));
  });
});

describe('question pairs (§5a.8)', () => {
  it('autoPairKey', () => {
    expect(autoPairKey('m2_pre1_sensor_types')).toEqual({ pairKey: 'm2_1', side: 'pre' });
    expect(autoPairKey('post1_data_privacy')).toEqual({ pairKey: '1', side: 'post' });
    expect(autoPairKey('m1_reba_trunk')).toBeNull();
  });
  it('cases.json: 11 auto pairs, the extra M3 post question is left out', () => {
    const pairs = questionPairSummaries(cases, config);
    expect(pairs.map((p) => `${p.module}:${p.pairKey}`)).toEqual([
      'M1:m1_1', 'M1:m1_2', 'M1:m1_3', 'M2:m2_1', 'M2:m2_2', 'M2:m2_3', 'M3:m3_1', 'M3:m3_2', 'M3:m3_3', 'M4:1', 'M4:2',
    ]);
    const m4 = pairs.find((p) => p.module === 'M4' && p.pairKey === '1');
    expect(m4).toMatchObject({ preId: 'pre1_data_privacy', postId: 'post1_data_privacy', prePct: 0, postPct: 100, deltaPts: 100, nPre: 2, nPost: 2 });
  });
  it('explicit config pairs win over auto pairs; ambiguous auto keys stay unpaired', () => {
    const cfg: ModulesConfig = { ...config, questionPairs: [{ module: 'M3', pre: 'm3_pre1_exo_types', post: 'm3_post4_extra_check' }] };
    const { pairs, unpaired } = pairQuestions([
      { questionId: 'm3_pre1_exo_types', module: 'M3', phase: 'pre' },
      { questionId: 'm3_post1_exo_types', module: 'M3', phase: 'post' },
      { questionId: 'm3_post4_extra_check', module: 'M3', phase: 'post' },
      { questionId: 'x_pre2_a', module: 'M1', phase: 'pre' },
      { questionId: 'x_pre2_b', module: 'M1', phase: 'pre' },
      { questionId: 'x_post2_a', module: 'M1', phase: 'post' },
      { questionId: 'm1_reba_trunk', module: 'M1', phase: 'in_module' },
    ], cfg);
    expect(pairs).toEqual([{ module: 'M3', pairKey: 'm3_1', preId: 'm3_pre1_exo_types', postId: 'm3_post4_extra_check' }]);
    expect(unpaired.map((q) => q.questionId)).toEqual(['x_post2_a', 'x_pre2_a', 'x_pre2_b', 'm3_post1_exo_types']);
  });
});

describe('itemStats (§5a.8)', () => {
  // 10 sessions × 3 M2 pre items; matrix rows = sessions, cols = items 1..3
  const M = [[1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 1, 1], [0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], [1, 1, 0], [0, 0, 0]];
  const T0 = Date.UTC(2026, 10, 2, 15);
  const runs: RunIn[] = M.map((row, i) => ({
    runId: `r${i}`, startedAtMs: T0 + i * 1000,
    rows: row.map((c, j) => ({ seq: j + 1, module: 'M2', scene: `M2 - PreQuestion${j + 1}`, startedAtMs: T0 + i * 1000 + j,
      answers: { [`m2_pre${j + 1}_item`]: rawAnswer('pre', c ? 'a' : 'b', c === 1) } })),
  }));
  const sessions = normalize(rawVirle(...runs), config, T0 + 3_600_000).sessions;

  it('difficulty = % correct; discrimination = hand-computed point-biserial ± 0.01', () => {
    const items = itemStats(sessions, config);
    expect(items.map((i) => i.questionId)).toEqual(['m2_pre1_item', 'm2_pre2_item', 'm2_pre3_item']);
    for (let j = 0; j < 3; j++) {
      // r_pb = (M1 − M0) / s · √(p·q), s = population sd of the rest score
      const x = M.map((r) => r[j]);
      const rest = M.map((r) => r.reduce((s, v, k) => (k === j ? s : s + v), 0));
      const m1 = rest.filter((_, i) => x[i] === 1), m0 = rest.filter((_, i) => x[i] === 0);
      const avg = (v: number[]): number => v.reduce((s, a) => s + a, 0) / v.length;
      const mu = avg(rest);
      const s = Math.sqrt(avg(rest.map((r) => (r - mu) ** 2)));
      const p = m1.length / M.length;
      const hand = ((avg(m1) - avg(m0)) / s) * Math.sqrt(p * (1 - p));
      expect(items[j].n).toBe(10);
      expect(items[j].difficultyPct).toBeCloseTo(100 * p);
      expect(Math.abs((items[j].discrimination ?? NaN) - hand)).toBeLessThan(0.01);
    }
    expect(items[0].discrimination).toBeCloseTo(0.4666, 3);   // worked by hand: (7/6 − 1/2)/0.7 · √0.24
  });
  it('discrimination is null when n < itemAnalysisMinN', () => {
    expect(itemStats(sessions, { ...config, itemAnalysisMinN: 11 }).every((i) => i.discrimination === null)).toBe(true);
  });
});

describe('weeklyAccuracy, meanGain, aggregateAll', () => {
  it('weekly cells: one per question × ISO week; ungraded → null', () => {
    const w = weeklyAccuracy(cases);
    const pre1 = w.filter((c) => c.questionId === 'm2_pre1_sensor_types');
    expect(pre1).toEqual([
      { questionId: 'm2_pre1_sensor_types', week: '2026-W46', n: 2, correctPct: 100 },
      { questionId: 'm2_pre1_sensor_types', week: '2026-W47', n: 1, correctPct: 0 },
    ]);
    expect(w.find((c) => c.questionId === 'm1_reba_activity')?.correctPct).toBeNull();
  });
  it('meanGain over module visits with a gain', () => {
    expect(meanGain(cases, 'M2')).toBeCloseTo(0.75);   // c001 g = 1, c009 g = 0.5
  });
  it('aggregateAll returns every aggregate', () => {
    const all = aggregateAll(cases, config);
    expect(all.modules.map((m) => m.module)).toEqual(['M0', 'M1', 'M2', 'M3', 'M4']);
    expect(all.durationPercentile.size).toBe(10);
    expect(all.pairs).toHaveLength(11);
  });
});
