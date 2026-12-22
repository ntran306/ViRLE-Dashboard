import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture, rawAnswer, rawVirle } from '../test/fixtures.ts';
import { questionSummaries } from './aggregate.ts';
import { defaultConfig as config } from './config.ts';
import { normalize } from './normalize.ts';
import type { QuestionSummary, Session } from './index.ts';
import {
  accuracyRows, answerGrid, boxStats, choiceSegments, deltaClass, gainBins, histogram, kpis, meanCi, pairedModuleMeans,
  pairedSessions, sceneFunnel, sceneTimes, sessionMatrix, sessionsPerDayByStatus, t975, taskRows, timelineBars,
  weeksEnding, weeklyKpis, questionLabel, readableQuestionId,
} from './visuals.ts';

describe('readableQuestionId / questionLabel', () => {
  it('reads a raw question key as words', () => {
    expect(readableQuestionId('m2_pre1_lower_back_sensor')).toBe('Pre 1 · lower back sensor');
    expect(readableQuestionId('M3_post2_exo_fit')).toBe('Post 2 · exo fit');
    expect(readableQuestionId('m1_reba_trunk_score')).toBe('Reba trunk score');
    expect(readableQuestionId('m4_inmodule3')).toBe('In-module 3');
  });
  it("prefers the answers' text, then modules.json questionText, then the readable id", () => {
    const withText = { ...config, questionText: { m2_pre1_x: 'Where does the sensor go?' } };
    expect(questionLabel({ questionId: 'm2_pre1_x', questionText: 'From the data' }, withText)).toBe('From the data');
    expect(questionLabel({ questionId: 'm2_pre1_x' }, withText)).toBe('Where does the sensor go?');
    expect(questionLabel({ questionId: 'm2_pre2_y' }, withText)).toBe('Pre 2 · y');
  });
});

const ds = normalize(loadFixture('cases'), config, CASES_NOW);
const get = (id: string): Session => {
  const s = ds.sessions.find((x) => x.runId.endsWith(id));
  if (!s) throw new Error(id);
  return s;
};
const c001 = get('c001');

describe('kpis (V1)', () => {
  it('counts the cases fixture', () => {
    const k = kpis(ds.sessions);
    expect(k.sessions).toBe(10);
    expect(k.completed).toBe(ds.sessions.filter((s) => s.status === 'completed').length);
    expect(k.completedPct).toBeCloseTo((100 * k.completed) / 10);
    expect(k.medianMin).not.toBeNull();
  });
  it('is empty-safe', () => {
    expect(kpis([])).toMatchObject({ sessions: 0, completedPct: null, medianMin: null, pairedN: 0, meanPrePct: null, meanPostPct: null });
    expect(kpis([])).not.toHaveProperty('meanGain');   // B6: no combined gain across modules
    expect(weeklyKpis([])).toEqual([]);
  });
  it('weeks: 8 consecutive ISO weeks ending at the newest session', () => {
    const w = weeklyKpis(ds.sessions);
    expect(w).toHaveLength(8);
    expect(w[7].week).toBe('2026-W49');      // c006/c007 start 2026-12-02
    expect(w[0].week).toBe('2026-W42');
    expect(w.reduce((s, x) => s + x.kpis.sessions, 0)).toBe(10);
    expect(weeksEnding(Date.UTC(2026, 0, 1), 2)).toEqual(['2025-W52', '2026-W01']);
  });
});

describe('sessionsPerDayByStatus (V3)', () => {
  it('sums to the session count, in stack order', () => {
    const rows = sessionsPerDayByStatus(ds.sessions);
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(10);
    for (const r of rows) expect(r.dayTotal).toBe(rows.filter((x) => x.day === r.day).reduce((s, x) => s + x.n, 0));
    const dec2 = rows.filter((r) => r.day === '2026-12-02').map((r) => r.status);
    expect(dec2).toEqual([...dec2].sort((a, b) => ['completed', 'stale', 'in_progress', 'quit_early', 'unknown'].indexOf(a) - ['completed', 'stale', 'in_progress', 'quit_early', 'unknown'].indexOf(b)));
  });
});

describe('V4 paired means', () => {
  it('t975 table', () => {
    expect(t975(1)).toBeCloseTo(12.706);
    expect(t975(9)).toBeCloseTo(2.262);
    expect(t975(500)).toBe(1.96);
  });
  it('CI only from n ≥ 10', () => {
    expect(meanCi([50, 100])).toEqual({ mean: 75, lo: null, hi: null });
    const ten = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90];
    const ci = meanCi(ten);
    const sd = Math.sqrt(ten.reduce((s, x) => s + (x - 45) ** 2, 0) / 9);
    expect(ci?.lo).toBeCloseTo(45 - (2.262 * sd) / Math.sqrt(10));
  });
  it('uses paired sessions only', () => {
    const rows = pairedModuleMeans(ds.sessions);
    const m2 = rows.find((r) => r.module === 'M2');
    const paired = ds.sessions.filter((s) => s.modules.M2?.deltaPct != null);
    expect(m2?.pairedN).toBe(paired.length);
    const preMean = paired.reduce((s, x) => s + (x.modules.M2?.pre?.pct ?? 0), 0) / paired.length;
    expect(m2?.pre.mean).toBeCloseTo(preMean);
    expect(m2?.deltaPts).toBeCloseTo((m2?.post.mean ?? 0) - preMean);
  });
});

describe('sessionMatrix (V6)', () => {
  it('5 cells per session, newest first', () => {
    const cells = sessionMatrix(ds.sessions);
    expect(cells).toHaveLength(50);
    expect(cells[0].startedMs).toBe(Math.max(...ds.sessions.map((s) => s.startedMs)));
    expect(cells.filter((c) => c.runId === c001.runId).map((c) => c.state)).toEqual(['completed', 'completed', 'completed', 'completed', 'completed']);
  });
});

describe('questions (V8, V9, V10)', () => {
  const qs = questionSummaries(ds.sessions);
  it('accuracy rows: graded only, small n last, ascending inside a module', () => {
    const rows = accuracyRows(qs, 3);
    expect(rows.every((r) => qs.find((q) => q.questionId === r.questionId)?.graded)).toBe(true);
    expect(rows.find((r) => r.questionId === 'm1_reba_activity')).toBeUndefined();
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      if (a.module === b.module && a.smallN === b.smallN) expect(a.correctPct).toBeLessThanOrEqual(b.correctPct);
      if (a.module === b.module) expect(Number(a.smallN)).toBeLessThanOrEqual(Number(b.smallN));
    }
  });
  it('choice segments add to 100 %, top distractor is the biggest wrong choice', () => {
    const q: QuestionSummary = {
      questionId: 'q', module: 'M2', phase: 'pre', n: 10, graded: true, correctPct: 50, meanAttempts: 1, pctMultiAttempt: 0,
      choices: [{ key: 'a', choice: 'a', n: 5, correct: true }, { key: 'b', choice: 'b', choiceText: 'Bee', n: 3, correct: false }, { key: 'c', choice: 'c', n: 2, correct: false }],
    };
    const segs = choiceSegments(q, 3);
    expect(segs.map((s) => [s.choice, s.x1, s.x2])).toEqual([['a', 0, 50], ['b', 50, 80], ['c', 80, 100]]);
    expect(segs.filter((s) => s.topDistractor).map((s) => s.label)).toEqual(['Bee']);
    expect(segs.find((s) => s.choice === 'c')?.smallN).toBe(true);
  });
  it('delta classes', () => {
    expect([deltaClass(5), deltaClass(4.9), deltaClass(-5), deltaClass(null)]).toEqual(['up', 'flat', 'down', 'flat']);
  });
});

describe('V14 paired sessions + gain bins', () => {
  it('lists sessions with pre and post', () => {
    const rows = pairedSessions(ds.sessions, 'M2');
    expect(rows.length).toBe(ds.sessions.filter((s) => s.modules.M2?.deltaPct != null).length);
  });
  it('bins of 0.1 from −1 to 1, clamping outside values', () => {
    const b = gainBins([-3, -1, -0.95, 0, 0.05, 0.1, 0.99, 1]);
    expect(b).toHaveLength(20);
    expect(b[0].n).toBe(3);          // -3 (clamped), -1, -0.95
    expect(b[10].n).toBe(2);         // 0, 0.05
    expect(b[11].n).toBe(1);         // 0.1
    expect(b[19].n).toBe(2);         // 0.99, 1
    expect(b.reduce((s, x) => s + x.n, 0)).toBe(8);
  });
  it('histogram: 10 bins, max in the last', () => {
    const h = histogram([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(h).toHaveLength(10);
    expect(h[9].n).toBe(2);
    expect(histogram([4, 4])).toEqual([{ x0: 4, x1: 4, n: 2, label: '4' }]);
  });
});

describe('V15 scene funnel', () => {
  it('M1 merges the optional trades into one "any trade" row in config position', () => {
    const rows = sceneFunnel(ds.sessions, 'M1', config);
    expect(rows.map((r) => r.label)).toEqual(['Masonry Pre-Test', 'M1 - Start', 'any trade', 'M1 - ExoskeletonLearning', 'Drywall Post Test']);
    const started = ds.sessions.filter((s) => s.modules.M1).length;
    expect(rows.every((r) => r.started === started && r.completedSessions <= started)).toBe(true);
  });
  it('M2 has only required tracked scenes', () => {
    expect(sceneFunnel(ds.sessions, 'M2', config).map((r) => r.label)).toEqual([
      'M2 - PreQuestion1', 'M2 - PreQuestion2', 'M2 - PreQuestion3', 'M2 - PostQuestion1', 'M2 - PostQuestion2', 'M2 - PostQuestion3',
    ]);
  });
});

describe('V16 scene times + box stats', () => {
  it('Tukey whiskers', () => {
    const b = boxStats([1, 2, 3, 4, 100]);
    expect(b?.median).toBe(3);
    expect(b?.whiskerHi).toBe(4);
  });
  it('c001 M0: one completed Introduction visit of 290 s', () => {
    const rows = sceneTimes([c001], 'M0', config);
    expect(rows).toHaveLength(1);
    expect(rows[0].dots[0].min).toBeCloseTo(290 / 60);
  });
});

describe('V18 tasks', () => {
  it('counts success over tasks with a known result', () => {
    const base = Date.UTC(2026, 10, 1);
    const raw = rawVirle({ runId: 'r1', startedAtMs: base, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: base, durationSec: 60,
      tasks: { t1: { durationSec: 30, success: true, attempts: 1, order: 1, tSec: 1 }, t2: { durationSec: 90, success: null, attempts: 1, order: 2, tSec: 2 } } }] },
    { runId: 'r2', startedAtMs: base + 1000, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: base + 1000, durationSec: 60,
      tasks: { t1: { durationSec: 60, success: false, attempts: 2, order: 1, tSec: 1 } } }] });
    const d = normalize(raw, config, base + 60_000);
    const rows = taskRows(d.sessions, 'M0');
    expect(rows.map((r) => [r.taskId, r.n, r.successN, r.knownN, r.successPct])).toEqual([['t1', 2, 1, 2, 50], ['t2', 1, 0, 0, null]]);
    expect(rows[0].minutes?.median).toBeCloseTo(0.75);
  });
});

describe('V21 timeline', () => {
  it('one bar per scene visit, open when there is no end', () => {
    const bars = timelineBars(c001);
    expect(bars).toHaveLength(20);
    expect(bars[0]).toMatchObject({ scene: 'Introduction', module: 'M0', attempt: 1, open: false });
    expect(bars[0].minutes).toBeCloseTo(290 / 60);
    for (const b of bars) expect(b.endMs).toBeGreaterThanOrEqual(b.startMs);
  });
});

describe('V22 answer grid', () => {
  it('c001 answered every graded cohort question but the extra one', () => {
    const rows = answerGrid(c001, questionSummaries(ds.sessions));
    expect(rows.filter((r) => r.result === 'unanswered').map((r) => r.questionId)).toEqual(['m3_post4_extra_check']);   // a question only another case answered
    expect(rows.find((r) => r.questionId === 'm1_reba_activity')?.result).toBe('ungraded');
    expect(rows.map((r) => r.module)).toEqual([...rows.map((r) => r.module)].sort());
  });
  it('a graded question the session never answered is "unanswered"', () => {
    const base = Date.UTC(2026, 10, 1);
    const raw = rawVirle(
      { runId: 'a', startedAtMs: base, rows: [{ seq: 1, module: 'M4', scene: 'SocialIssues', startedAtMs: base, answers: { pre1_x: rawAnswer('pre', 'A', true) } }] },
      { runId: 'b', startedAtMs: base, rows: [{ seq: 1, module: 'M4', scene: 'SocialIssues', startedAtMs: base, answers: { pre2_y: rawAnswer('pre', 'B', false) } }] },
    );
    const d = normalize(raw, config, base);
    const a = d.sessions.find((s) => s.runId === 'a');
    if (!a) throw new Error('a');
    const rows = answerGrid(a, questionSummaries(d.sessions));
    expect(rows.map((r) => [r.questionId, r.result])).toEqual([['pre1_x', 'correct'], ['pre2_y', 'unanswered']]);
    expect(rows[0].correctLabel).toBe('A');
  });
});
