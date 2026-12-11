// The counting rules of DEV_TASKS B3 (M4 either branch), B4 (session status from modules), B5 (moved on vs quit
// here), B6 (paired scores, gain) and C2 (missing scene rows), on synthetic runs only: the repo is public, so no real
// study rows go in here. Shapes follow the 2026-12-04 export (old M4 layout, M1 Exo lab left without its Proceed).
import { describe, expect, it } from 'vitest';
import { rawAnswer, rawVirle, type RowIn, type RunIn } from '../test/fixtures.ts';
import { moduleSummary } from './aggregate.ts';
import { defaultConfig as config, moduleDef, parseConfig } from './config.ts';
import { m4Branch, normalize } from './normalize.ts';
import { applyOverride, type StatusOverride } from './statusOverride.ts';
import type { Session } from './types.ts';
import { kpis, pairedModuleMeans } from './visuals.ts';

const MIN = 60_000;
const H = 60 * MIN;
const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const NOW = T0 + 48 * H;

/** Rows in order, 5 min apart, from `start`; `[scene, module, status?, answers?]`. */
type Step = [scene: string, module: string, status?: string, answers?: Record<string, unknown>];
function rows(steps: Step[], start = T0): RowIn[] {
  return steps.map(([scene, module, status = 'completed', answers], i) => ({
    seq: i + 1, module, scene, status, startedAtMs: start + i * 5 * MIN, endedAtMs: start + i * 5 * MIN + 4 * MIN,
    lastActivityAtMs: start + i * 5 * MIN + 4 * MIN, ...(answers ? { answers } : {}),
  }));
}
const run = (runId: string, steps: Step[], more: Partial<RunIn> = {}): RunIn => ({
  runId, participantId: `User${runId}`, status: 'completed', startedAtMs: T0, rows: rows(steps, more.startedAtMs ?? T0), ...more,
});
function sessions(...runs: RunIn[]): { list: Session[]; get: (id: string) => Session; warnings: ReturnType<typeof normalize>['warnings'] } {
  const ds = normalize(rawVirle(...runs), config, NOW);
  return { list: ds.sessions, warnings: ds.warnings, get: (id) => ds.sessions.find((s) => s.runId === id) as Session };
}

const pre = (ok = true) => ({ q1: rawAnswer('pre', ok ? 'a' : 'b', ok) });
const post = (ok = true) => ({ p1: rawAnswer('post', ok ? 'a' : 'b', ok) });
const M0: Step[] = [['Introduction', 'M0']];
const M1: Step[] = [['Masonry Pre-Test', 'M1', 'completed', pre()], ['M1 - Start', 'M1'], ['M1 - ExoskeletonLearning', 'M1'], ['Drywall Post Test', 'M1', 'completed', post()]];
const M2: Step[] = ['1', '2', '3'].flatMap((n): Step[] => [[`M2 - PreQuestion${n}`, 'M2']]).concat(['1', '2', '3'].map((n): Step => [`M2 - PostQuestion${n}`, 'M2']));
const M3: Step[] = ['1', '2', '3'].map((n): Step => [`M3 - PreQuestion${n}`, 'M3']).concat(['1', '2', '3'].map((n): Step => [`M3 - PostQuestion${n}`, 'M3']));
/** The old M4 layout as in the 12-04 export: Social cut short (twice), Ethical completed with the post-test. */
const M4_OLD: Step[] = [['SocialIssues', 'M4', 'quit_early'], ['SocialIssues', 'M4', 'quit_early', pre()], ['EthicalIssues', 'M4', 'completed', post()]];
const newM4 = (branch: 'SocialIssues' | 'EthicalIssues' | null): Step[] => [
  ['M4 - PreQuestions', 'M4', 'completed', pre()], ...(branch ? [[branch, 'M4'] as Step] : []), ['M4 - PostQuestions', 'M4', 'completed', post()],
];

// ---- config ---------------------------------------------------------------------------------------------------------

describe('modules.json for B3 / B5', () => {
  it('M4 = PreQuestions, Social, Ethical, PostQuestions; Social and Ethical optional; legacy block', () => {
    const m4 = moduleDef(config, 'M4');
    expect(m4).toMatchObject({
      scenes: ['M4 - PreQuestions', 'SocialIssues', 'EthicalIssues', 'M4 - PostQuestions'], optional: ['SocialIssues', 'EthicalIssues'], optionalMin: 1,
      legacy: { detectAbsent: ['M4 - PreQuestions', 'M4 - PostQuestions'], optional: ['SocialIssues', 'EthicalIssues'], optionalMin: 1, requirePhase: 'post' },
    });
  });
  it('optionalMin: M1 0, default 1; the activity window is 30 min', () => {
    expect(config.modules.map((m) => [m.id, m.optionalMin])).toEqual([['M0', 1], ['M1', 0], ['M2', 1], ['M3', 1], ['M4', 1]]);
    expect(config.staleAfterHours * 60).toBe(30);
  });
  it('parseConfig: bad optionalMin and a legacy block without detectAbsent fall back', () => {
    const c = parseConfig({ modules: [{ id: 'M4', scenes: ['A'], optional: [], untracked: [], optionalMin: -1, legacy: { optional: ['A'] } }] });
    expect(c.modules[0].optionalMin).toBe(1);
    expect(c.modules[0].legacy).toBeUndefined();
  });
});

// ---- B3 ------------------------------------------------------------------------------------------------------------

describe('B3: M4 complete with either branch', () => {
  it('old layout (Social cut short, Ethical + post answer): complete, branch ethical', () => {
    const s = sessions(run('old', [...M0, ...M1, ...M4_OLD])).get('old');
    expect(s.modules.M4).toMatchObject({ state: 'completed', completedSource: 'computed', version: 'old', requiredMissing: [] });
    expect(s).toMatchObject({ m4Version: 'old', m4Branch: 'ethical' });
  });
  it('old layout without a post answer: not complete', () => {
    const s = sessions(run('nopost', [['SocialIssues', 'M4', 'quit_early'], ['EthicalIssues', 'M4']], { status: 'quit_early' })).get('nopost');
    expect(s.modules.M4).toMatchObject({ completed: false, version: 'old', requiredMissing: ['a post-test answer'] });
  });
  it('new layout, Social branch → complete', () => {
    const s = sessions(run('soc', newM4('SocialIssues'))).get('soc');
    expect(s.modules.M4).toMatchObject({ state: 'completed', completedSource: 'computed', version: 'new' });
    expect(s).toMatchObject({ m4Version: 'new', m4Branch: 'social' });
  });
  it('new layout, Ethical branch → complete', () => {
    const s = sessions(run('eth', newM4('EthicalIssues'))).get('eth');
    expect(s.modules.M4).toMatchObject({ state: 'completed', version: 'new' });
    expect(s.m4Branch).toBe('ethical');
  });
  it('new layout, pre + post but no branch → not complete', () => {
    const s = sessions(run('none', newM4(null), { status: 'quit_early' })).get('none');
    expect(s.modules.M4).toMatchObject({ completed: false, version: 'new', requiredMissing: ['one of SocialIssues / EthicalIssues'] });
    expect(s.m4Branch).toBe('none');
  });
  it('new layout without the post-questions scene → not complete', () => {
    const s = sessions(run('nopq', [['M4 - PreQuestions', 'M4'], ['SocialIssues', 'M4']], { status: 'quit_early' })).get('nopq');
    expect(s.modules.M4).toMatchObject({ completed: false, requiredMissing: ['M4 - PostQuestions'] });
  });
  it('a run-row m4Version wins over the scenes', () => {
    const s = sessions(run('forced', M4_OLD, { status: 'quit_early', extra: { m4Version: 'new' } })).get('forced');
    expect(s.modules.M4).toMatchObject({ completed: false, version: 'new' });
    expect(s.m4Version).toBe('new');
  });
  it('m4Branch: the m4_branch answer first, else the completed branch scene(s)', () => {
    const withChoice = sessions(run('pick', [
      ['M4 - PreQuestions', 'M4', 'completed', { ...pre(), m4_branch: { phase: 'in_module', choice: 'ethical', correct: null, graded: false, order: 2 } }],
      ['SocialIssues', 'M4'], ['M4 - PostQuestions', 'M4', 'completed', post()],
    ])).get('pick');
    expect(withChoice.m4Branch).toBe('ethical');
    const both = sessions(run('both', [['M4 - PreQuestions', 'M4'], ['SocialIssues', 'M4'], ['EthicalIssues', 'M4'], ['M4 - PostQuestions', 'M4']])).get('both');
    expect(both.m4Branch).toBe('both');
    expect(m4Branch([])).toBe('none');
    expect(sessions(run('nom4', M0)).get('nom4').m4Branch).toBeUndefined();
  });
  it('the M4 completion rate is above 0 % with old runs, and the branch bar counts them', () => {
    const { list } = sessions(run('a', M4_OLD), run('b', newM4('SocialIssues')), run('c', newM4(null), { status: 'quit_early' }));
    const m = moduleSummary(list, 'M4', config);
    expect(m).toMatchObject({ started: 3, completed: 2 });
    expect(m.completionPct).toBeGreaterThan(0);
    expect(m.branches).toEqual([{ branch: 'social', n: 1 }, { branch: 'ethical', n: 1 }, { branch: 'both', n: 0 }, { branch: 'none', n: 1 }]);
  });
});

// ---- B4 ------------------------------------------------------------------------------------------------------------

const ALL: Step[] = [...M0, ...M1, ...M2, ...M3, ...M4_OLD];

describe('B4: session status from modules', () => {
  it('rule 2: every module M0–M4 complete → completed, even when the headset says quit_early (+ W_STATUS_MISMATCH)', () => {
    const { get, warnings } = sessions(run('full', ALL, { status: 'quit_early', extra: { endReason: 'app_closed' } }));
    expect(get('full')).toMatchObject({ status: 'completed', recordedStatus: 'quit_early', activityStatus: 'quit_early' });
    expect(warnings.filter((w) => w.code === 'W_STATUS_MISMATCH').map((w) => w.path)).toEqual(['runs/full']);
  });
  it('User13 shape: recorded completed, only M0, M3 post and M4 → quit_early + W_STATUS_MISMATCH', () => {
    const steps: Step[] = [...M0, ['M3 - PostQuestion1', 'M3'], ['M3 - PostQuestion2', 'M3'], ['M3 - PostQuestion3', 'M3'], ...M4_OLD.slice(1)];
    const { get, warnings } = sessions(run('u13', steps, { extra: { endReason: 'finished' } }));
    expect(get('u13')).toMatchObject({ status: 'quit_early', recordedStatus: 'completed' });
    expect(warnings.find((w) => w.code === 'W_STATUS_MISMATCH')?.detail).toBe('the headset says completed, but M1, M2, M3 are not complete');
  });
  it('rule 3: no recorded end and activity ≤ 30 min ago → in_progress (boundary inclusive)', () => {
    const live = (id: string, ago: number): RunIn => ({
      runId: id, status: 'in_progress', startedAtMs: NOW - 2 * H, lastActivityAtMs: NOW - ago,
      rows: [{ seq: 1, module: 'M0', scene: 'Introduction', status: 'in_progress', startedAtMs: NOW - 2 * H, lastActivityAtMs: NOW - ago }],
    });
    const { get } = sessions(live('fresh', 10 * MIN), live('edge', 30 * MIN), live('old', 30 * MIN + 1));
    expect(get('fresh').status).toBe('in_progress');
    expect(get('edge').status).toBe('in_progress');
    expect(get('old').status).toBe('stale');   // rule 4: the headset says in_progress
  });
  it('rule 3 needs no recorded end: a run that ended 5 min ago with modules missing is quit_early', () => {
    const s = sessions(run('ended', M0, { startedAtMs: NOW - 10 * MIN, status: 'quit_early', endedAtMs: NOW - 5 * MIN, extra: { endReason: 'new_participant' } })).get('ended');
    expect(s.status).toBe('quit_early');
  });
  it('lastActivityMs = max(run lastHeartbeatAtMs, run lastActivityAtMs, newest scene activity)', () => {
    const s = sessions({
      runId: 'hb', status: 'in_progress', startedAtMs: NOW - 3 * H, lastActivityAtMs: NOW - 2 * H, extra: { lastHeartbeatAtMs: NOW - 5 * MIN },
      rows: [{ seq: 1, module: 'M0', scene: 'Introduction', status: 'in_progress', startedAtMs: NOW - 3 * H, lastActivityAtMs: NOW - 2 * H }],
    }).get('hb');
    expect(s).toMatchObject({ lastActivityMs: NOW - 5 * MIN, status: 'in_progress' });
  });
  it('rule 5: no activity, headset not in_progress → quit_early; an orphan stays unknown', () => {
    const { get } = sessions(run('q', M0, { status: 'quit_early' }), run('o', [['M1 - Start', 'M1']], { noRunRow: true }));
    expect(get('q').status).toBe('quit_early');
    expect(get('o')).toMatchObject({ status: 'unknown', activityStatus: 'unknown' });
    expect(get('o').recordedStatus).toBeUndefined();
  });
  it('rule 1: a status override wins; module states stay as computed', () => {
    const s = sessions(run('m4cut', [...M0, ...M1, ...M2, ...M3, ['SocialIssues', 'M4', 'quit_early']], { status: 'quit_early' })).get('m4cut');
    expect(s.status).toBe('quit_early');
    const o = (x: Partial<StatusOverride>): StatusOverride => ({ by: 'jane@x.org', atMs: 1, ...x });
    const e = applyOverride(s, o({ status: 'completed' }));
    expect(e).toMatchObject({ status: 'completed', override: { statusOriginal: 'quit_early' } });
    expect(e.modules.M4?.state).toBe('left');
  });
});

// ---- B5 ------------------------------------------------------------------------------------------------------------

/** M1 with the Exo lab left without its Proceed (quit_early), as for User14/16/18. */
const M1_EXO_LEFT: Step[] = [['Masonry Pre-Test', 'M1', 'completed', pre()], ['M1 - Start', 'M1'], ['Electrician', 'M1'], ['M1 - ExoskeletonLearning', 'M1', 'quit_early']];

describe('B5: moved on vs quit here', () => {
  it('User14/18 shape: Exo lab quit_early, then the post-test and M2 → M1 moved_on, not in the M1 drop-off', () => {
    const { get, list } = sessions(run('u14', [...M0, ...M1_EXO_LEFT, ['Drywall Post Test', 'M1', 'completed', post()], ...M2, ...M3, ...M4_OLD]));
    expect(get('u14').modules.M1).toMatchObject({ state: 'moved_on', completed: false, requiredMissing: ['M1 - ExoskeletonLearning'] });
    const m1 = moduleSummary(list, 'M1', config);
    expect(m1).toMatchObject({ dropOff: [], movedOn: 1 });
  });
  it('User16 shape: Exo lab quit_early, straight to M2, session ends in EthicalIssues → M1 moved_on, M4 holds the stop', () => {
    const steps: Step[] = [...M0, ...M1_EXO_LEFT, ...M2, ['M3 - PreQuestion1', 'M3'], ['EthicalIssues', 'M4', 'quit_early']];
    const s = sessions(run('u16', steps, { status: 'quit_early', extra: { endReason: 'app_closed' } })).get('u16');
    expect(s.modules.M1?.state).toBe('moved_on');
    expect(s.modules.M3?.state).toBe('moved_on');
    expect(s.modules.M4?.state).toBe('left');
    expect(Object.values(s.modules).filter((mv) => mv?.state === 'left')).toHaveLength(1);   // a session stops once
  });
  it('the session ends inside M1 unfinished → left ("quit here"), counted in the drop-off', () => {
    const { get, list } = sessions(run('stop', [...M0, ...M1_EXO_LEFT], { status: 'quit_early' }));
    expect(get('stop').modules.M1?.state).toBe('left');
    expect(moduleSummary(list, 'M1', config).dropOff).toEqual([{ lastScene: 'M1 - ExoskeletonLearning', n: 1 }]);
  });
  it('in_progress only while the session is in progress (B4) and a visit is open', () => {
    const open = (id: string, ago: number): RunIn => ({
      runId: id, status: 'in_progress', startedAtMs: NOW - 3 * H, lastActivityAtMs: NOW - ago,
      rows: [{ seq: 1, module: 'M1', scene: 'M1 - Start', status: 'in_progress', startedAtMs: NOW - 3 * H, lastActivityAtMs: NOW - ago }],
    });
    const { get } = sessions(open('live', 5 * MIN), open('gone', 2 * H));
    expect(get('live').modules.M1?.state).toBe('in_progress');
    expect(get('gone')).toMatchObject({ status: 'stale' });
    expect(get('gone').modules.M1?.state).toBe('left');
  });
  it('M1 without any trade is complete (optionalMin 0)', () => {
    expect(sessions(run('notrade', [...M0, ...M1], { status: 'quit_early' })).get('notrade').modules.M1?.state).toBe('completed');
  });
});

// ---- B6 ------------------------------------------------------------------------------------------------------------

describe('B6: paired scores and gain', () => {
  const m2 = (id: string, preOk: boolean[], postOk: boolean[] | null): RunIn => run(id, [
    ['M2 - PreQuestion1', 'M2', 'completed', Object.fromEntries(preOk.map((ok, i) => [`m2_pre${i + 1}`, rawAnswer('pre', ok ? 'a' : 'b', ok, i + 1)]))],
    ...(postOk ? [['M2 - PostQuestion1', 'M2', 'completed', Object.fromEntries(postOk.map((ok, i) => [`m2_post${i + 1}`, rawAnswer('post', ok ? 'a' : 'b', ok, i + 1)]))] as Step] : []),
  ], { status: 'quit_early' });
  // a: 50 → 100 (g 1); b: 0 → 50 (g 0.5); c: 100 → 100 (no gain, left out); d: pre only (not paired)
  const { list } = sessions(m2('a', [true, false], [true, true]), m2('b', [false, false], [true, false]), m2('c', [true, true], [true, true]), m2('d', [false, false], null));

  it('mean pre, mean post and Δ use only the paired set P, and all show n = |P|', () => {
    const s = moduleSummary(list, 'M2', config);
    expect(s.pairedN).toBe(3);
    expect(s.prePct).toMatchObject({ n: 3, mean: 50 });     // (50 + 0 + 100) / 3; d's 0 % pre is left out
    expect(s.postPct).toMatchObject({ n: 3 });
    expect(s.postPct?.mean).toBeCloseTo(250 / 3);
    expect(s.meanDeltaPct).toBeCloseTo(100 / 3);
  });
  it('gain: pre = 100 % is left out of g only, and counted', () => {
    const s = moduleSummary(list, 'M2', config);
    expect(s).toMatchObject({ gainN: 2, gainLeftOut: 1 });
    expect(s.meanGain).toBeCloseTo(0.75);
    const v4 = pairedModuleMeans(list).find((r) => r.module === 'M2');
    expect(v4).toMatchObject({ pairedN: 3, gainN: 2, gainLeftOut: 1 });
    expect(v4?.meanGain).toBeCloseTo(0.75);
  });
  it('V1 KPIs: pre and post over paired module visits, one n, no combined gain', () => {
    const k = kpis(list);
    expect(k.pairedN).toBe(3);
    expect(k.meanPrePct).toBeCloseTo(50);
    expect(k).not.toHaveProperty('meanGain');
  });
  it('first attempt: the answer from the lowest-seq visit counts', () => {
    const s = sessions(run('retry', [
      ['M2 - PreQuestion1', 'M2', 'completed', { m2_pre1: rawAnswer('pre', 'b', false) }],
      ['M2 - PreQuestion1', 'M2', 'completed', { m2_pre1: rawAnswer('pre', 'a', true) }],
      ['M2 - PostQuestion1', 'M2', 'completed', { m2_post1: rawAnswer('post', 'a', true) }],
    ], { status: 'quit_early' })).get('retry');
    expect(s.modules.M2?.pre?.pct).toBe(0);
  });
});

// ---- C2 ------------------------------------------------------------------------------------------------------------

describe('C2: missing scene rows', () => {
  const scenes = (entries: [key: string, scene: string, path: string][]) =>
    Object.fromEntries(entries.map(([key, scene, path]) => [key, { scene, path, module: 'M2', seq: Number(key.slice(0, 2)) }]));

  it('a runs/<id>/scenes entry with no row at its path → W_MISSING_ROW; untracked scenes are skipped', () => {
    const r = run('r', [['M2 - PreQuestion1', 'M2']], {
      status: 'quit_early',
      extra: { scenes: scenes([
        ['01_M2_PreQuestion1', 'M2 - PreQuestion1', 'g_M2_PreQuestion1/r_01'],
        ['02_M2_SensorLab', 'M2 - SensorLab', 'module2_m2_sensor_lab/r_02'],
        ['03_M2_PostQuestion1', 'M2 - PostQuestion1', 'module2_m2_post_question1/r_03'],
      ]) },
    });
    const { get, warnings } = sessions(r);
    expect(get('r').missingRows).toBe(1);
    expect(warnings.filter((w) => w.code === 'W_MISSING_ROW').map((w) => w.path)).toEqual(['runs/r/scenes/03_M2_PostQuestion1']);
  });
  it('a jump in seq → one W_MISSING_ROW per missing seq; a seq the run lists for an untracked scene is no jump', () => {
    const r: RunIn = { runId: 'j', status: 'quit_early', startedAtMs: T0, rows: [
      { seq: 1, module: 'M2', scene: 'M2 - PreQuestion1', startedAtMs: T0 },
      { seq: 2, module: 'M2', scene: 'M2 - PreQuestion2', startedAtMs: T0 + MIN },
      { seq: 5, module: 'M2', scene: 'M2 - PostQuestion1', startedAtMs: T0 + 2 * MIN },
    ], extra: { scenes: scenes([['03_M2_SensorLab', 'M2 - SensorLab', 'module2_m2_sensor_lab/j_03']]) } };
    const { get, warnings } = sessions(r);
    expect(get('j').missingRows).toBe(1);
    expect(warnings.filter((w) => w.code === 'W_MISSING_ROW').map((w) => w.detail)).toEqual(['no scene row with seq 4 (seq numbers jump)']);
  });
  it('a clean run has none', () => {
    expect(sessions(run('clean', [...M0, ...M1], { status: 'quit_early' })).get('clean').missingRows).toBe(0);
  });
});
