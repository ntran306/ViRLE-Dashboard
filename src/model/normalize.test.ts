import { describe, expect, it } from 'vitest';
import { rawAnswer, rawVirle } from '../test/fixtures.ts';
import { defaultConfig as config } from './config.ts';
import { effectiveStatus, moduleState, normalize, normalizedGain, pickAnswers } from './normalize.ts';
import type { AnswerRec, EffStatus, ModuleDef, SceneVisit } from './types.ts';

const H = 3_600_000;
const T0 = Date.UTC(2026, 10, 1, 15, 0, 0);
const NOW = T0 + 48 * H;

// ---- §4.2 step 5: effective status table, one test per row ------------------------------------------------------

describe('§4.2 effective status table', () => {
  // Scene rows keep this table; the session status follows DEV_TASKS B4 (countingRules.test.ts). 6 h as a sample window.
  const STALE = 6;

  it('row 1: completed → completed (regardless of age)', () => {
    expect(effectiveStatus('completed', NOW - 100 * H, T0, NOW, STALE)).toBe('completed');
  });
  it('row 2: quit_early → quit_early (regardless of age)', () => {
    expect(effectiveStatus('quit_early', NOW - 100 * H, T0, NOW, STALE)).toBe('quit_early');
  });
  it('row 3: in_progress with last activity ≤ staleAfterHours ago → in_progress (boundary inclusive)', () => {
    expect(effectiveStatus('in_progress', NOW - 10 * 60_000, T0, NOW, STALE)).toBe('in_progress');
    expect(effectiveStatus('in_progress', NOW - 6 * H, T0, NOW, STALE)).toBe('in_progress');
    // no lastActivityAtMs → falls back to startedAtMs
    expect(effectiveStatus('in_progress', undefined, NOW - 2 * H, NOW, STALE)).toBe('in_progress');
  });
  it('row 4: in_progress otherwise → stale', () => {
    expect(effectiveStatus('in_progress', NOW - 6 * H - 1, T0, NOW, STALE)).toBe('stale');
    expect(effectiveStatus('in_progress', NOW - 7 * H, T0, NOW, STALE)).toBe('stale');
    expect(effectiveStatus('in_progress', undefined, NOW - 7 * H, NOW, STALE)).toBe('stale');
  });
  it('applies to runs and rows alike (normalize)', () => {
    const ds = normalize(rawVirle(
      { runId: 'r_fresh', status: 'in_progress', startedAtMs: NOW - 2 * H, lastActivityAtMs: NOW - H,
        rows: [{ seq: 1, module: 'M0', scene: 'Introduction', status: 'in_progress', startedAtMs: NOW - 2 * H, lastActivityAtMs: NOW - H }] },
      { runId: 'r_old', status: 'in_progress', startedAtMs: NOW - 9 * H, lastActivityAtMs: NOW - 7 * H,
        rows: [{ seq: 1, module: 'M0', scene: 'Introduction', status: 'in_progress', startedAtMs: NOW - 9 * H, lastActivityAtMs: NOW - 7 * H }] },
    ), { ...config, staleAfterHours: STALE }, NOW);
    const by = new Map(ds.sessions.map((s) => [s.runId, s]));
    expect(by.get('r_fresh')?.status).toBe('in_progress');
    expect(by.get('r_fresh')?.sceneVisits[0].status).toBe('in_progress');
    expect(by.get('r_old')?.status).toBe('stale');
    expect(by.get('r_old')?.sceneVisits[0].status).toBe('stale');
    expect(by.get('r_old')?.sceneVisits[0].rawStatus).toBe('in_progress');
  });
});

// ---- §4.2 step 6: module visit state table, one test per row ----------------------------------------------------

const M1 = config.modules.find((m) => m.id === 'M1') as ModuleDef;
const M2 = config.modules.find((m) => m.id === 'M2') as ModuleDef;
let seqN = 0;
function visit(scene: string, status: EffStatus, module: SceneVisit['module'] = 'M1'): SceneVisit {
  seqN++;
  return {
    sceneVisitId: `r_${seqN}`, groupKey: 'g', runId: 'r', participantId: 'U', environment: 'device', seq: seqN, module, scene,
    sceneAttempt: 1, entry: 'next_scene', rawStatus: status === 'stale' ? 'in_progress' : status, status,
    startedMs: T0 + seqN * 60_000, answers: [], tasks: [], metrics: [],
  };
}
const M1_REQUIRED = ['Masonry Pre-Test', 'M1 - Start', 'M1 - ExoskeletonLearning', 'Drywall Post Test'];
const allM1 = (status: EffStatus = 'completed'): SceneVisit[] => M1_REQUIRED.map((s) => visit(s, status));

describe('§4.2 module visit state table', () => {
  it('row 1: no scene visit with this module → not_started', () => {
    expect(moduleState([], M1, false).state).toBe('not_started');
    expect(moduleState([], M1, true).state).toBe('not_started');   // row 1 wins over a stray headset flag
    // and normalize leaves the module out of Session.modules
    const ds = normalize(rawVirle({ runId: 'r', startedAtMs: T0, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: T0 }] }), config, NOW);
    expect(ds.sessions[0].modules.M1).toBeUndefined();
  });
  it('row 2: run.modulesCompleted[M] === true → completed, source headset (even with required scenes missing)', () => {
    const r = moduleState([visit('Masonry Pre-Test', 'quit_early')], M1, true);
    expect(r).toMatchObject({ state: 'completed', completedSource: 'headset' });
    expect(r.requiredMissing).toEqual(M1_REQUIRED);   // the quit_early visit doesn't count as done
  });
  it('row 3: every required scene completed AND ≥1 optional completed → completed, source computed', () => {
    const r = moduleState([...allM1(), visit('Drywall', 'completed')], M1, false);
    expect(r).toMatchObject({ state: 'completed', completedSource: 'computed', requiredMissing: [], optionalDone: ['Drywall'] });
    // module with no optional scenes: required alone is enough (untracked scenes are not required)
    const m2 = ['M2 - PreQuestion1', 'M2 - PreQuestion2', 'M2 - PreQuestion3', 'M2 - PostQuestion1', 'M2 - PostQuestion2', 'M2 - PostQuestion3'];
    expect(moduleState(m2.map((s) => visit(s, 'completed', 'M2')), M2, false)).toMatchObject({ state: 'completed', completedSource: 'computed' });
  });
  it('row 3 not met: all required but fewer optional scenes than optionalMin → falls through', () => {
    const needsTrade: ModuleDef = { ...M1, optionalMin: 1 };
    expect(moduleState(allM1(), needsTrade, false).state).toBe('left');
    expect(moduleState([...allM1(), visit('Carpentry', 'quit_early')], needsTrade, false)).toMatchObject({ state: 'left', requiredMissing: ['one of Masonry / Electrician / Drywall / Carpentry / Laborers'] });
  });
  it('M1 optionalMin 0 (B5): the four required scenes alone complete it; the trades are not needed', () => {
    expect(M1.optionalMin).toBe(0);
    expect(moduleState(allM1(), M1, false)).toMatchObject({ state: 'completed', completedSource: 'computed', requiredMissing: [], optionalDone: [] });
  });
  it('row 4: any visit in_progress → in_progress', () => {
    const r = moduleState([visit('Masonry Pre-Test', 'completed'), visit('M1 - Start', 'in_progress')], M1, false);
    expect(r).toMatchObject({ state: 'in_progress', completedSource: null });
  });
  it('row 5: otherwise → left (a stale visit is not in_progress)', () => {
    expect(moduleState([visit('Masonry Pre-Test', 'completed'), visit('M1 - Start', 'quit_early')], M1, false).state).toBe('left');
    expect(moduleState([visit('Masonry Pre-Test', 'completed'), visit('M1 - Start', 'stale')], M1, false).state).toBe('left');
  });
  it('unlisted (no config) never completes by computation', () => {
    expect(moduleState([visit('Sandbox', 'completed', 'unlisted')], undefined, false).state).toBe('left');
  });
});

// ---- §4.2 steps 1–4, 7, 8 ---------------------------------------------------------------------------------------

describe('§4.2 steps', () => {
  it('step 1: skips userCounter, reads runs and every group', () => {
    const raw = rawVirle({ runId: 'r1', status: 'quit_early', startedAtMs: T0, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: T0 }] });
    const ds = normalize(raw, config, NOW);
    expect(ds.sessions).toHaveLength(1);
    expect(ds.sessions[0].sceneVisits[0].sceneVisitId).toBe('r1_01');
    expect(ds.sessions[0].sceneVisits[0].groupKey).toBe('g_Introduction');
    expect(ds.warnings).toEqual([]);
  });
  it('null / non-object root', () => {
    expect(normalize(null, config, NOW).sessions).toEqual([]);
    expect(normalize(42, config, NOW).warnings[0].code).toBe('W_BAD_ROOT');
  });
  it('step 2: a row missing runId, module, scene or startedAtMs is dropped with W_BAD_ROW', () => {
    const raw = rawVirle({ runId: 'r1', startedAtMs: T0, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: T0 }] });
    raw.g_bad = {
      a: { runId: 'r1', module: 'M0', scene: 'Introduction' },
      b: { module: 'M0', scene: 'Introduction', startedAtMs: T0 },
      c: { runId: 'r1', scene: 'Introduction', startedAtMs: T0 },
      d: { runId: 'r1', module: 'M0', startedAtMs: T0 },
      e: 'not a row',
    };
    const ds = normalize(raw, config, NOW);
    expect(ds.sessions[0].sceneVisits).toHaveLength(1);
    expect(ds.warnings.filter((w) => w.code === 'W_BAD_ROW').map((w) => w.path)).toEqual(['g_bad/a', 'g_bad/b', 'g_bad/c', 'g_bad/d', 'g_bad/e']);
  });
  it('step 2: coerces numeric strings and odd values defensively', () => {
    const raw = rawVirle({ runId: 'r1', startedAtMs: T0, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: T0,
      extra: { startedAtMs: String(T0), seq: '1', durationSec: '12.5', status: 'weird' } }] });
    const v = normalize(raw, config, NOW).sessions[0].sceneVisits[0];
    expect(v.startedMs).toBe(T0);
    expect(v.durationSec).toBe(12.5);
    expect(v.rawStatus).toBe('in_progress');
  });
  it('step 2: unknown module value → unlisted + W_UNKNOWN_MODULE; unknown scene → W_UNKNOWN_SCENE once per group+scene', () => {
    const raw = rawVirle({ runId: 'r1', status: 'quit_early', startedAtMs: T0, rows: [
      { seq: 1, module: 'M9', scene: 'Introduction', startedAtMs: T0 },
      { seq: 2, module: 'M1', scene: 'Bonus', startedAtMs: T0 + 1 },
      { seq: 3, module: 'M1', scene: 'Bonus', startedAtMs: T0 + 2, sceneAttempt: 2 },
    ] });
    const ds = normalize(raw, config, NOW);
    expect(ds.sessions[0].sceneVisits[0].module).toBe('unlisted');
    expect(ds.warnings.map((w) => w.code).sort()).toEqual(['W_UNKNOWN_MODULE', 'W_UNKNOWN_SCENE', 'W_UNKNOWN_SCENE']);
    expect(ds.warnings.filter((w) => w.code === 'W_UNKNOWN_SCENE').map((w) => w.path)).toEqual(['g_Introduction:Introduction', 'g_Bonus:Bonus']);
  });
  it('step 3: rows grouped by runId; a runId with rows but no run row → orphan session + W_ORPHAN_ROW', () => {
    const raw = rawVirle(
      { runId: 'r1', startedAtMs: T0, rows: [{ seq: 1, module: 'M0', scene: 'Introduction', startedAtMs: T0 }] },
      { runId: 'r2', participantId: 'User7', noRunRow: true, startedAtMs: 0, rows: [
        { seq: 2, module: 'M1', scene: 'M1 - Start', startedAtMs: T0 + 5000, endedAtMs: T0 + 9000 },
        { seq: 1, module: 'M1', scene: 'Masonry Pre-Test', startedAtMs: T0 + 1000, endedAtMs: T0 + 4000 },
      ] },
    );
    const ds = normalize(raw, config, NOW);
    const orphan = ds.sessions.find((s) => s.runId === 'r2');
    expect(orphan).toMatchObject({ orphan: true, status: 'unknown', participantId: 'User7', startedMs: T0 + 1000, durationSec: 8 });
    expect(orphan?.sceneVisits.map((v) => v.seq)).toEqual([1, 2]);
    expect(ds.warnings.filter((w) => w.code === 'W_ORPHAN_ROW')).toEqual([{ code: 'W_ORPHAN_ROW', path: 'runs/r2', detail: expect.stringContaining('2 scene row') }]);
    expect(ds.sessions.find((s) => s.runId === 'r1')?.orphan).toBe(false);
  });
  it('step 4: <questionId>_attempt<N> metrics fold into that answer (same row only), sorted by N', () => {
    const raw = rawVirle({ runId: 'r1', startedAtMs: T0, rows: [
      { seq: 1, module: 'M2', scene: 'M2 - PreQuestion1', startedAtMs: T0,
        answers: { q1: rawAnswer('pre', 'a', false) },
        metrics: { q1_attempt10: { c: 'x' }, q1_attempt2: { c: 'b' }, q1_attempt1: { c: 'a' }, other_attempt1: 5, plain: 'v' } },
      { seq: 2, module: 'M2', scene: 'M2 - PreQuestion2', startedAtMs: T0 + 1,
        answers: { q2: rawAnswer('pre', 'a', true) }, metrics: { q1_attempt3: { c: 'other row' } } },
    ] });
    const [v1, v2] = normalize(raw, config, NOW).sessions[0].sceneVisits;
    expect(v1.answers[0].retries).toEqual([{ attempt: 1, value: { c: 'a' } }, { attempt: 2, value: { c: 'b' } }, { attempt: 10, value: { c: 'x' } }]);
    expect(v1.metrics.map((m) => m.key)).toEqual(['other_attempt1', 'plain']);
    expect(v2.metrics.map((m) => m.key)).toEqual(['q1_attempt3']);
    expect(v2.answers[0].retries).toEqual([]);
  });
  it('step 7: scores use graded answers of the phase, first visit (lowest seq) per question; pct null when none graded', () => {
    const raw = rawVirle({ runId: 'r1', startedAtMs: T0, rows: [
      { seq: 1, module: 'M4', scene: 'SocialIssues', startedAtMs: T0, answers: {
        pre1_x: rawAnswer('pre', 'a', false, 1), pre2_y: rawAnswer('pre', 'b', true, 2), note: rawAnswer('pre', 'n', null, 3) } },
      { seq: 2, module: 'M4', scene: 'SocialIssues', startedAtMs: T0 + 1, sceneAttempt: 2, answers: {
        pre1_x: rawAnswer('pre', 'b', true, 1), pre2_y: rawAnswer('pre', 'b', true, 2) } },
      { seq: 3, module: 'M4', scene: 'EthicalIssues', startedAtMs: T0 + 2, answers: { only: rawAnswer('post', 'z', null) } },
    ] });
    const mv = normalize(raw, config, NOW).sessions[0].modules.M4;
    expect(mv?.pre).toEqual({ correct: 1, graded: 2, pct: 50, questionIds: ['pre1_x', 'pre2_y'] });
    expect(mv?.post).toEqual({ correct: 0, graded: 0, pct: null, questionIds: [] });
    expect(mv?.deltaPct).toBeNull();
    expect(mv?.gain).toBeNull();
    const last = normalize(raw, config, NOW, { answerPick: 'last' }).sessions[0].modules.M4;
    expect(last?.pre?.pct).toBe(100);
  });
  it('step 7: deltaPct and normalized gain g', () => {
    expect(normalizedGain(40, 70)).toBeCloseTo(0.5);
    expect(normalizedGain(100, 100)).toBeNull();
    expect(normalizedGain(null, 50)).toBeNull();
    expect(normalizedGain(50, 25)).toBeCloseTo(-0.5);
  });
  it('step 7: pickAnswers keeps lowest seq (first) or highest (last)', () => {
    const a = (seq: number, choice: string): AnswerRec => ({
      questionId: 'q', sceneVisitId: `r_${seq}`, module: 'M1', scene: 's', seq, phase: 'pre', choice, correct: null, graded: false,
      attempts: 1, finalChoice: choice, order: 1, tSec: 0, utcMs: 0, retries: [], tries: [],
    });
    expect(pickAnswers([a(3, 'c'), a(1, 'a'), a(2, 'b')], 'first').get('q')?.choice).toBe('a');
    expect(pickAnswers([a(3, 'c'), a(1, 'a'), a(2, 'b')], 'last').get('q')?.choice).toBe('c');
  });
  it('step 8: Session.durationSec = run durationSec, else (lastActivityAtMs − startedAtMs)/1000', () => {
    const ds = normalize(rawVirle(
      { runId: 'a', startedAtMs: T0, durationSec: 999, lastActivityAtMs: T0 + 10_000, rows: [] },
      { runId: 'b', startedAtMs: T0, lastActivityAtMs: T0 + 10_000, rows: [] },
    ), config, NOW);
    const by = new Map(ds.sessions.map((s) => [s.runId, s]));
    expect(by.get('a')?.durationSec).toBe(999);
    expect(by.get('b')?.durationSec).toBe(10);
  });
  it('module visit times: activeSec = Σ durationSec, wallSec = endedMs(last) − startedMs(first), replays', () => {
    const ds = normalize(rawVirle({ runId: 'r', startedAtMs: T0, rows: [
      { seq: 1, module: 'M4', scene: 'SocialIssues', startedAtMs: T0, endedAtMs: T0 + 100_000, durationSec: 100 },
      { seq: 2, module: 'M4', scene: 'EthicalIssues', startedAtMs: T0 + 110_000, endedAtMs: T0 + 160_000, durationSec: 50, answers: { post1_x: rawAnswer('post', 'a', true) } },
      { seq: 3, module: 'M4', scene: 'SocialIssues', sceneAttempt: 2, startedAtMs: T0 + 170_000, endedAtMs: T0 + 200_000, durationSec: 30 },
    ] }), config, NOW);
    const mv = ds.sessions[0].modules.M4;
    expect(mv).toMatchObject({ activeSec: 180, wallSec: 200, replays: 1, lastScene: 'SocialIssues', state: 'completed', completedSource: 'computed' });
  });
  it('sessions are sorted newest first', () => {
    const ds = normalize(rawVirle(
      { runId: 'old', startedAtMs: T0, rows: [] }, { runId: 'new', startedAtMs: T0 + H, rows: [] },
    ), config, NOW);
    expect(ds.sessions.map((s) => s.runId)).toEqual(['new', 'old']);
  });
});
