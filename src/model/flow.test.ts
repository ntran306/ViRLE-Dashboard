// C3 flow chart counts (flow.ts) on synthetic sessions: excluded reasons, moved_on, repeat IDs, surveys, Show dev trials.
import { describe, expect, it } from 'vitest';
import { flowBox, flowCounts, flowRows, normalizeParticipantId, participantKey, type FlowFlag, type FlowInput } from './flow.ts';
import type { StudyDecision } from './studyFilter.ts';
import { normalizeParticipantId as surveyNormalize } from './survey.ts';
import type { ModuleId, ModuleState, ModuleVisit, SceneVisit, Session } from './types.ts';

const DAY = Date.UTC(2026, 11, 1, 15);

function mv(runId: string, module: ModuleId, state: ModuleState, paired = false): ModuleVisit {
  const score = (pct: number) => ({ correct: 1, graded: 1, pct, questionIds: ['q'] });
  return {
    runId, module, state, scenes: [], startedMs: DAY, activeSec: 60, wallSec: 60,
    completed: state === 'completed', completedSource: state === 'completed' ? 'computed' : null,
    requiredMissing: [], optionalDone: [],
    pre: paired ? score(50) : null, post: paired ? score(100) : null, deltaPct: paired ? 50 : null, gain: paired ? 1 : null,
    replays: 0, lastScene: 'x',
  };
}

function session(runId: string, participantId: string, modules: Partial<Record<ModuleId, [ModuleState, boolean?]>> = { M0: ['completed'] }, opts: { visits?: number; env?: 'device' | 'editor'; startedMs?: number } = {}): Session {
  const visits = opts.visits ?? 1;
  const sv = Array.from({ length: visits }, (_, i) => ({ seq: i, scene: `s${i}` }) as SceneVisit);
  return {
    runId, participantId, environment: opts.env ?? 'device', status: 'quit_early', orphan: false, missingRows: 0,
    startedMs: opts.startedMs ?? DAY, pauseCount: 0, pausedTotalSec: 0, build: '1.0',
    modules: Object.fromEntries(Object.entries(modules).map(([m, [state, paired]]) => [m, mv(runId, m as ModuleId, state, paired)])),
    sceneVisits: sv,
  };
}

const STUDY: StudyDecision = { included: true, source: 'auto', reasons: [] };
const AUTO_DEV: StudyDecision = { included: false, source: 'auto', reasons: ['editor', 'before_start'] };
const flagged = (reason?: string): StudyDecision => ({ included: false, source: 'flag', reasons: ['flagged'], flag: { devTrial: true, ...(reason ? { reason } : {}) } as StudyDecision['flag'] });

function input(sessions: Session[], decisions: Record<string, StudyDecision>, dev = false): FlowInput {
  return { allSessions: sessions, filters: { env: 'all', dev }, study: (id) => decisions[id] ?? STUDY };
}

/** A small study: 5 study participants (one with two runs), 4 excluded by every reason, 1 mixed, 1 not started. */
function cohort() {
  const sessions = [
    session('r1', 'User11', { M0: ['completed'], M1: ['moved_on'], M2: ['completed', true] }),
    session('r2', 'User12', { M0: ['completed'], M1: ['completed'], M2: ['left', true] }),
    session('r3', 'User13', { M0: ['completed'], M1: ['left'] }),
    // Repeat ID (after A1): one participant, two study runs.
    session('r4a', 'User14', { M0: ['left'] }),
    session('r4b', 'user14 ', { M0: ['completed'], M2: ['completed', true] }),
    session('r5', 'User15', { M0: ['in_progress'] }),
    // Excluded, one per reason.
    session('d1', 'User1', { M0: ['completed'] }, { env: 'editor' }),
    session('d2', 'User20', { M0: ['completed'] }),
    session('d3', 'User21', { M0: ['completed'] }),
    session('d4', 'User22', { M0: ['completed'] }),
    // Mixed: a dev-trial run and a study run of the same participant → included.
    session('m1', 'User30', { M0: ['left'] }),
    session('m2', 'User30', { M0: ['completed'] }),
    // Two excluded runs of one participant with different reasons → the higher-priority one (withdrew).
    session('w1', 'User40', { M0: ['left'] }),
    session('w2', 'User40', { M0: ['left'] }),
    // Run row with no scene visit.
    session('n1', 'User50', {}, { visits: 0 }),
  ];
  const decisions: Record<string, StudyDecision> = {
    d1: AUTO_DEV, d2: flagged('pilot'), d3: flagged('withdrew'), d4: flagged(),
    m1: AUTO_DEV, w1: flagged('pilot'), w2: flagged('withdrew'),
  };
  const flags = new Map<string, FlowFlag>([
    ['d2', { devTrial: true, reason: 'pilot' }], ['d3', { devTrial: true, reason: 'withdrew' }], ['d4', { devTrial: true }],
    ['w1', { devTrial: true, reason: 'pilot' }], ['w2', { devTrial: true, reason: 'withdrew' }],
  ]);
  return { sessions, decisions, flags };
}

const byReason = (f: ReturnType<typeof flowCounts>) => Object.fromEntries(f.excluded.map((b) => [b.reason, [b.participants, b.runs]]));

describe('flowCounts', () => {
  it('counts every box per §5.3', () => {
    const { sessions, decisions, flags } = cohort();
    const f = flowCounts(input(sessions, decisions), flags);
    // Enrolled: 15 runs, 12 distinct IDs (User14 twice, User30 twice, User40 twice).
    expect([f.enrolled.participants, f.enrolled.runs]).toEqual([12, 15]);
    expect([f.notStarted.participants, f.notStarted.runs]).toEqual([1, 1]);
    expect([f.started.participants, f.started.runs]).toEqual([11, 14]);
    expect(byReason(f)).toEqual({ dev_trial: [2, 3], pilot: [1, 2], withdrew: [2, 2], duplicate: [0, 0] });
    // dev_trial participants: User1 (auto) + User22 (flag without reason); User30 is mixed → included.
    expect(f.excluded[0].ruleReasons).toEqual([{ reason: 'editor', runs: 2 }, { reason: 'before_start', runs: 2 }]);
    expect(f.excludedTotal).toEqual({ participants: 5, runs: 7 });
    expect([f.included.participants, f.included.runs]).toEqual([6, 7]);
  });

  it('started = included + excluded, for participants and runs', () => {
    const { sessions, decisions, flags } = cohort();
    const f = flowCounts(input(sessions, decisions), flags);
    expect(f.started.participants).toBe(f.included.participants + f.excludedTotal.participants);
    expect(f.started.runs).toBe(f.included.runs + f.excludedTotal.runs);
    expect(f.enrolled.participants).toBe(f.started.participants + f.notStarted.participants);
  });

  it('completed and analyzed per module count included participants only; moved_on and left are not completed', () => {
    const { sessions, decisions, flags } = cohort();
    const f = flowCounts(input(sessions, decisions), flags);
    const c = Object.fromEntries(f.completed.map((b) => [b.key, [b.participants, b.runs]]));
    // M0 completed: User11, User12, User13, User14 (r4b), User30 (m2); not User15 (in progress) nor the excluded.
    expect(c.completed_M0).toEqual([5, 5]);
    // M1: User11 moved on, User13 left → only User12.
    expect(c.completed_M1).toEqual([1, 1]);
    // M2: User11 completed; User12 left; User14 completed.
    expect(c.completed_M2).toEqual([2, 2]);
    const a = Object.fromEntries(f.analyzed.map((b) => [b.key, b.participants]));
    // Paired set: User11, User12 (left but paired), User14.
    expect(a).toEqual({ analyzed_M0: 0, analyzed_M1: 0, analyzed_M2: 3, analyzed_M3: 0, analyzed_M4: 0 });
  });

  it('a participant with two completing runs counts once, both runs listed', () => {
    const f = flowCounts(input([session('a', 'User60'), session('b', 'USER60')], {}));
    expect([f.included.participants, f.included.runs]).toEqual([1, 2]);
    expect(f.completed[0].runIds).toEqual(['a', 'b']);
  });

  it('placeholder IDs ("pending", "unknown", blank) are one participant per run', () => {
    const f = flowCounts(input([session('a', 'pending'), session('b', 'pending'), session('c', ''), session('d', 'unknown')], {}));
    expect(f.enrolled.participants).toBe(4);
    expect(participantKey({ participantId: 'pending', runId: 'a' })).toBe('run:a');
  });

  it('Show dev trials keeps the excluded runs in Included (boxes still counted, not subtracted)', () => {
    const { sessions, decisions, flags } = cohort();
    const f = flowCounts(input(sessions, decisions, true), flags);
    expect(f.kept).toBe(true);
    expect(byReason(f)).toEqual({ dev_trial: [2, 3], pilot: [1, 2], withdrew: [2, 2], duplicate: [0, 0] });
    expect(f.excludedTotal).toEqual({ participants: 0, runs: 0 });
    expect([f.included.participants, f.included.runs]).toEqual([f.started.participants, f.started.runs]);
  });

  it('follows the global filters', () => {
    const { sessions, decisions, flags } = cohort();
    const late = session('late', 'User70', { M0: ['completed'] }, { startedMs: Date.UTC(2026, 11, 20, 15) });
    const f = flowCounts({ ...input([...sessions, late], decisions), filters: { env: 'device', dev: false, from: '2026-12-15' } }, flags);
    expect([f.enrolled.runs, f.included.runs]).toEqual([1, 1]);
    expect(f.excluded.every((b) => b.runs === 0)).toBe(true);
  });

  it('a flag reason on the decision is used when the flags map is not given', () => {
    const f = flowCounts(input([session('x', 'User80')], { x: flagged('duplicate') }));
    expect(byReason(f).duplicate).toEqual([1, 1]);
  });

  it('surveys: enrolled = runs ∪ survey IDs; surveys-only lists IDs with no run', () => {
    const { sessions, decisions, flags } = cohort();
    const f = flowCounts(input(sessions, decisions), flags, { ids: ['user11', ' USER99 ', 'user98', 'pending', 'user99'] });
    expect(f.surveysOnly?.ids).toEqual(['user98', 'user99']);
    expect(f.enrolled.participants).toBe(14);
    expect(f.enrolled.runs).toBe(15);
    expect(flowCounts(input(sessions, decisions), flags).surveysOnly).toBeNull();
  });

  it('is memoized on the input, flags and surveys identity', () => {
    const { sessions, decisions, flags } = cohort();
    const inp = input(sessions, decisions);
    expect(flowCounts(inp, flags)).toBe(flowCounts(inp, flags));
    expect(flowCounts(inp, flags)).not.toBe(flowCounts(inp, new Map(flags)));
  });

  it('flowBox finds every box by key; flowRows has one row per box', () => {
    const { sessions, decisions, flags } = cohort();
    const f = flowCounts(input(sessions, decisions), flags);
    expect(flowBox(f, 'excluded_withdrew')?.runIds.sort()).toEqual(['d3', 'w2']);
    expect(flowBox(f, 'analyzed_M2')?.participants).toBe(3);
    expect(flowBox(f, 'nope')).toBeUndefined();
    expect(flowRows(f)).toHaveLength(3 + 4 + 1 + 5 + 5);
  });

  it('normalizes IDs exactly like the survey join', () => {
    for (const id of [' User12 ', '0013', 'ＵＳＥＲ７', 'Pending']) expect(normalizeParticipantId(id)).toBe(surveyNormalize(id));
  });

  it('takes about a millisecond for 200 sessions', () => {
    const many = Array.from({ length: 200 }, (_, i) => session(`r${i}`, `User${i}`, { M0: ['completed', true], M1: ['moved_on'], M2: ['completed', true] }));
    const t0 = performance.now();
    for (let k = 0; k < 20; k++) flowCounts(input(many, {}));
    expect((performance.now() - t0) / 20).toBeLessThan(10);
  });
});
