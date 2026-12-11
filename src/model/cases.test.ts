// One block per hand-written case in fixtures/cases.json (PLAN.md §8 M0 row).
import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig as config } from './config.ts';
import { applyFilters, DEFAULT_FILTERS } from './filters.ts';
import { normalize } from './normalize.ts';
import { questionPairSummaries, questionSummaries } from './aggregate.ts';
import type { Session } from './types.ts';

const raw = loadFixture('cases');
const ds = normalize(raw, config, CASES_NOW);
const byId = new Map(ds.sessions.map((s) => [s.runId.slice(-4), s]));
const get = (id: string): Session => {
  const s = byId.get(id);
  if (!s) throw new Error(`case ${id} missing`);
  return s;
};

describe('cases.json overall', () => {
  it('has ≥ 8 runs, all ten cases present', () => {
    expect(ds.sessions).toHaveLength(10);
    expect([...byId.keys()].sort()).toEqual(['c001', 'c002', 'c003', 'c004', 'c005', 'c006', 'c007', 'c008', 'c009', 'c010']);
  });
  it('produces exactly the expected warnings', () => {
    expect(ds.warnings.map((w) => `${w.code} ${w.path}`).sort()).toEqual([
      'W_BAD_ROW module3_m3_post_question2/20261122T150000Z_c010_04',
      'W_ORPHAN_ROW runs/20261116T190000Z_c005',
      // B4: the headset says completed, but modules are missing (c003 only did M4, c004 is an editor jump, c009 M2 only).
      'W_STATUS_MISMATCH runs/20261114T170000Z_c003',
      'W_STATUS_MISMATCH runs/20261115T180000Z_c004',
      'W_STATUS_MISMATCH runs/20261120T150000Z_c009',
      'W_UNKNOWN_SCENE module3_m3_bonus_lab:M3 - Bonus Lab',
      'W_UNPAIRED_QUESTION M3/m3_post4_extra_check',
    ]);
    expect(ds.sessions.every((s) => s.missingRows === 0)).toBe(true);   // c010's bad row exists (W_BAD_ROW), so it is not missing
  });
});

describe('c001 — full completed M0→M4', () => {
  const s = get('c001');
  it('is a completed device session with 20 scene visits', () => {
    expect(s).toMatchObject({ participantId: 'User1', environment: 'device', status: 'completed', endReason: 'finished', orphan: false, pauseCount: 1, pausedTotalSec: 95 });
    expect(s.sceneVisits).toHaveLength(20);
    expect(s.sceneVisits.map((v) => v.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(s.lastScene).toBe('EthicalIssues');
    expect(s.durationSec).toBeGreaterThan(0);
  });
  it('M0–M3 completed by the headset flag, M4 by computation', () => {
    for (const m of ['M0', 'M1', 'M2', 'M3'] as const) expect(s.modules[m]).toMatchObject({ state: 'completed', completedSource: 'headset' });
    expect(s.modules.M4).toMatchObject({ state: 'completed', completedSource: 'computed', requiredMissing: [] });
    expect(s.modules.M1?.optionalDone).toEqual(['Masonry']);
  });
  it('pre/post scores, Δ and gain per module', () => {
    expect(s.modules.M1?.pre?.pct).toBeCloseTo(66.667, 2);
    expect(s.modules.M1?.post?.pct).toBe(100);
    expect(s.modules.M1?.deltaPct).toBeCloseTo(33.333, 2);
    expect(s.modules.M1?.gain).toBeCloseTo(1);
    expect(s.modules.M4?.pre).toMatchObject({ correct: 1, graded: 2, pct: 50 });
    expect(s.modules.M4?.post).toMatchObject({ correct: 2, graded: 2, pct: 100 });
    expect(s.modules.M0?.pre).toBeNull();
  });
  it('ungraded answers (REBA, opinion) are kept but not scored', () => {
    const reba = s.sceneVisits.find((v) => v.scene === 'Masonry')?.answers ?? [];
    expect(reba.map((a) => a.questionId)).toEqual(['m1_reba_trunk', 'm1_reba_neck', 'm1_reba_legs']);
    expect(reba.every((a) => !a.graded && a.correct === null)).toBe(true);
  });
  it('tasks and metrics are parsed', () => {
    const intro = s.sceneVisits[0];
    expect(intro.tasks.map((t) => t.taskId)).toEqual(['intro_grab_tool', 'intro_teleport', 'intro_menu']);
    expect(s.sceneVisits.find((v) => v.scene === 'SocialIssues')?.tasks.find((t) => t.taskId === 'fit_step_3')?.success).toBeNull();
    expect(s.sceneVisits.find((v) => v.scene === 'Masonry')?.metrics).toEqual([
      { key: 'reba_risk_level', sceneVisitId: '20261110T150000Z_c001_04', module: 'M1', scene: 'Masonry', value: 'medium' },
      { key: 'reba_score_total', sceneVisitId: '20261110T150000Z_c001_04', module: 'M1', scene: 'Masonry', value: 7 },
    ]);
  });
});

describe('c002 — quit in M2 with new_participant', () => {
  const s = get('c002');
  it('session quit early', () => {
    expect(s).toMatchObject({ status: 'quit_early', endReason: 'new_participant', lastScene: 'M2 - PreQuestion2' });
  });
  it('M2 left at the scene where they quit; M3/M4 not started', () => {
    expect(s.modules.M2).toMatchObject({ state: 'left', lastScene: 'M2 - PreQuestion2', completed: false });
    expect(s.modules.M2?.requiredMissing).toEqual(['M2 - PreQuestion2', 'M2 - PreQuestion3', 'M2 - PostQuestion1', 'M2 - PostQuestion2', 'M2 - PostQuestion3']);
    expect(s.sceneVisits.at(-1)).toMatchObject({ status: 'quit_early', endReason: 'new_participant' });
    expect(s.modules.M3).toBeUndefined();
    expect(s.modules.M4).toBeUndefined();
    expect(s.modules.M2?.pre).toMatchObject({ correct: 1, graded: 1, pct: 100 });
    expect(s.modules.M2?.post).toBeNull();
  });
});

describe('c003 — SocialIssues replayed', () => {
  const s = get('c003');
  const mv = s.modules.M4;
  it('attempt 2 links back to attempt 1', () => {
    const replay = s.sceneVisits[2];
    expect(replay).toMatchObject({ scene: 'SocialIssues', sceneAttempt: 2, entry: 'replay', previousAttempt: 'module4_social_issues/20261114T170000Z_c003_01' });
    expect(s.sceneVisits[3]).toMatchObject({ scene: 'EthicalIssues', sceneAttempt: 2, previousAttempt: 'module4_ethical_issues/20261114T170000Z_c003_02' });
    expect(mv?.replays).toBe(2);
    expect(mv?.scenes).toHaveLength(4);
  });
  it('scores use the first visit per question (ANSWER_PICK = first)', () => {
    expect(mv?.pre).toMatchObject({ correct: 0, graded: 2, pct: 0 });
    expect(mv?.post).toMatchObject({ correct: 1, graded: 2, pct: 50 });
    expect(mv?.gain).toBeCloseTo(0.5);
    const last = normalize(raw, config, CASES_NOW, { answerPick: 'last' }).sessions.find((x) => x.runId === s.runId)?.modules.M4;
    expect(last?.pre?.pct).toBe(100);
    expect(last?.post?.pct).toBe(100);
  });
  it('completed by headset flag', () => {
    expect(mv).toMatchObject({ state: 'completed', completedSource: 'headset' });
  });
});

describe('c004 — editor run', () => {
  const s = get('c004');
  it('is an editor session, hidden by the default env=device filter', () => {
    // B4: recorded completed, but only M0 was visited → quit_early (+ W_STATUS_MISMATCH).
    expect(s).toMatchObject({ environment: 'editor', participantId: 'Editor', status: 'quit_early', recordedStatus: 'completed' });
    expect(s.sceneVisits[0].entry).toBe('debug_jump');
    expect(applyFilters(ds.sessions, DEFAULT_FILTERS).some((x) => x.runId === s.runId)).toBe(false);
    expect(applyFilters(ds.sessions, { env: 'all' }).some((x) => x.runId === s.runId)).toBe(true);
  });
});

describe('c005 — orphan scene row', () => {
  const s = get('c005');
  it('synthetic session: orphan, status unknown, participant from the row', () => {
    expect(s).toMatchObject({ orphan: true, status: 'unknown', participantId: 'User5', pauseCount: 0 });
    expect(s.endReason).toBeUndefined();
    expect(s.sceneVisits).toHaveLength(1);
    expect(s.sceneVisits[0].seq).toBe(13);
    expect(s.modules.M3?.state).toBe('left');
  });
});

describe('c006 — stale in_progress (last activity 7 h ago)', () => {
  const s = get('c006');
  it('run and its open row are stale', () => {
    expect(s.status).toBe('stale');
    expect(s.sceneVisits[1]).toMatchObject({ rawStatus: 'in_progress', status: 'stale' });
    expect(s.durationSec).toBe(3600);
  });
  it('M0 completed by computation; M1 left (stale ≠ in_progress)', () => {
    expect(s.modules.M0).toMatchObject({ state: 'completed', completedSource: 'computed' });
    expect(s.modules.M1?.state).toBe('left');
    expect(s.modules.M1?.wallSec).toBeNull();
  });
});

describe('c007 — participantId "pending", fresh in_progress', () => {
  const s = get('c007');
  it('keeps the placeholder participant and is in progress', () => {
    expect(s).toMatchObject({ participantId: 'pending', status: 'in_progress' });
    expect(s.modules.M0?.state).toBe('in_progress');
    expect(s.endedMs).toBeUndefined();
    expect(s.durationSec).toBe(1200);
  });
});

describe('c008 — M1 with exactly one optional trade', () => {
  const s = get('c008');
  it('M1 completed by computation with Carpentry as the trade', () => {
    expect(s.modules.M1).toMatchObject({ state: 'completed', completedSource: 'computed', requiredMissing: [], optionalDone: ['Carpentry'] });
    expect(s.modules.M0?.completedSource).toBe('computed');
  });
  it('then the app closed in M2', () => {
    expect(s).toMatchObject({ status: 'quit_early', endReason: 'app_closed' });
    expect(s.modules.M2?.state).toBe('left');
  });
});

describe('c009 — M2 retries and pre1/post1 pair wrong → right', () => {
  const s = get('c009');
  it('two _attempt<N> metrics fold into the answer, sorted; unrelated _attempt metric stays', () => {
    const v = s.sceneVisits[0];
    const a = v.answers[0];
    expect(a).toMatchObject({ questionId: 'm2_pre1_sensor_types', correct: false, attempts: 2, choice: 'd', finalChoice: 'b' });
    expect(a.retries).toEqual([
      { attempt: 1, value: { choice: 'd', correct: false, tSec: 25 } },
      { attempt: 2, value: { choice: 'b', correct: true, tSec: 33 } },
    ]);
    expect(v.metrics.map((m) => m.key)).toEqual(['m2_hint_attempt1']);
  });
  it('pre 33 % → post 67 %, Δ 33 pts, g = 0.5', () => {
    const mv = s.modules.M2;
    expect(mv?.pre?.pct).toBeCloseTo(33.333, 2);
    expect(mv?.post?.pct).toBeCloseTo(66.667, 2);
    expect(mv?.deltaPct).toBeCloseTo(33.333, 2);
    expect(mv?.gain).toBeCloseTo(0.5);
    expect(mv).toMatchObject({ state: 'completed', completedSource: 'headset' });
  });
  it('pre1/post1 pair: wrong then right for this session', () => {
    const pairs = questionPairSummaries([s], config);
    expect(pairs.find((p) => p.pairKey === 'm2_1')).toMatchObject({ preId: 'm2_pre1_sensor_types', postId: 'm2_post1_sensor_types', prePct: 0, postPct: 100, deltaPts: 100, nPre: 1, nPost: 1 });
  });
});

describe('c010 — unpaired post question, unknown scene, bad row', () => {
  const s = get('c010');
  it('the bad row is dropped, the unknown scene kept at the end of M3', () => {
    expect(s.sceneVisits.map((v) => v.scene)).toEqual(['M3 - PreQuestion1', 'M3 - PostQuestion1', 'M3 - Bonus Lab']);
    expect(s.modules.M3).toMatchObject({ state: 'left', lastScene: 'M3 - Bonus Lab' });
  });
  it('m3_post4_extra_check has no partner but still counts in the post score', () => {
    expect(s.modules.M3?.post).toMatchObject({ correct: 1, graded: 2, pct: 50 });
    const qs = questionSummaries(ds.sessions, 'M3');
    expect(qs.find((q) => q.questionId === 'm3_post4_extra_check')).toMatchObject({ phase: 'post', n: 1, correctPct: 0 });
    expect(questionPairSummaries(ds.sessions, config).some((p) => p.postId === 'm3_post4_extra_check')).toBe(false);
  });
});
