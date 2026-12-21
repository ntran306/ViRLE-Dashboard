// schemaVersion 3 parsing (PLAN §15, §15.2, §15.3; Unity VIRLE_FINAL_DATA_PLAN §2, §7, §10). Synthetic data only; study
// IDs are valid 6-digit Luhn IDs (104521, 100016, …).
import { describe, expect, it } from 'vitest';
import { rawAnswer, rawVirle, type RowIn } from '../test/fixtures.ts';
import { defaultConfig as config, requiredScenes, uncountedScenes } from './config.ts';
import { csvRows } from './csv.ts';
import { endLabel, endReason } from './endReason.ts';
import {
  eventGaps, isValidStudyId, keyedChildren, luhnCheckDigit, parseEvents, parseParticipantIndex, RESEARCHER_CODE, seqRanges, TEST_CODE,
} from './events.ts';
import { m4Branch, normalize } from './normalize.ts';
import { participantView } from './participants.ts';
import { classifySession, reasonLabel, type StudySessionFields } from './studyFilter.ts';
import type { ModuleDef, Session, StudyFilterConfig } from './types.ts';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 21, 10, 0);
const NOW = T0 + 6 * 60 * MIN;
const PID = '104521';
const one = (raw: unknown, now = NOW): Session => {
  const ds = normalize(raw, config, now);
  expect(ds.sessions).toHaveLength(1);
  return ds.sessions[0];
};
const warnings = (raw: unknown) => normalize(raw, config, NOW).warnings;
const row = (seq: number, module: string, scene: string, over: Partial<RowIn> = {}): RowIn =>
  ({ seq, module, scene, startedAtMs: T0 + seq * MIN, endedAtMs: T0 + seq * MIN + 30_000, ...over });

describe('Luhn study IDs (§15.3 #1)', () => {
  it.each(['100016', '100024', '145276', '200014', '200022', '234567', '104521'])('%s is valid', (id) => {
    expect(isValidStudyId(id)).toBe(true);
  });
  it.each(['100017', '900016', '045', '000000', '999999', '10452', '1045210', 'User12', ''])('%s is not', (id) => {
    expect(isValidStudyId(id)).toBe(false);
  });
  it('check digit and the two reserved codes', () => {
    expect(luhnCheckDigit('10001')).toBe(6);
    expect(luhnCheckDigit('10452')).toBe(1);
    expect([TEST_CODE, RESEARCHER_CODE]).toEqual(['999999', '000000']);
  });
});

describe('array-or-object keys (Firebase val() coercion)', () => {
  const ev = (seq: number, event = 'scene_enter') => ({ event, seq, runId: 'r', schemaVersion: 3, data: { n: seq } });
  it('keyedChildren: an array drops null holes and keeps the index as the key', () => {
    expect(keyedChildren([null, 'a', null, 'c'])).toEqual([['1', 'a'], ['3', 'c']]);
    expect(keyedChildren({ '000002': 'b' })).toEqual([['000002', 'b']]);
    expect(keyedChildren('x')).toEqual([]);
    expect(keyedChildren(null)).toEqual([]);
  });
  it('virleEvents/<runId> as an object or an array reads the same, sorted by seq', () => {
    const asObject = parseEvents({ '000003': ev(3, 'task_error'), '000001': ev(1, 'run_start'), '000002': ev(2) });
    const asArray = parseEvents([null, ev(1, 'run_start'), ev(2), ev(3, 'task_error')]);
    expect(asObject.map((e) => [e.seq, e.event])).toEqual([[1, 'run_start'], [2, 'scene_enter'], [3, 'task_error']]);
    expect(asArray).toEqual(asObject);
    expect(asObject[2].data).toEqual({ n: 3 });
  });
  it('non-object entries are dropped; a missing event name reads "unknown"', () => {
    expect(parseEvents({ '000001': 'x', '000002': { seq: 2 } }).map((e) => [e.seq, e.event])).toEqual([[2, 'unknown']]);
  });
  it('eventGaps: missing seqs up to max(eventCount, highest seen); seqRanges compacts them', () => {
    const events = parseEvents({ '000001': ev(1), '000002': ev(2), '000005': ev(5), '000009': ev(9) });
    expect(eventGaps(events, 11)).toEqual({ expected: 11, have: 4, missing: [3, 4, 6, 7, 8, 10, 11] });
    expect(eventGaps(events).expected).toBe(9);
    expect(eventGaps([], undefined)).toEqual({ expected: 0, have: 0, missing: [] });
    expect(seqRanges([3, 4, 6, 7, 8, 10, 11])).toBe('3–4, 6–8, 10–11');
    expect(seqRanges([5])).toBe('5');
  });
  it('answer tries: array or object, sorted by n; the last try is the pick', () => {
    const triesObj = { 2: { n: 2, choice: 'b', correct: true }, 1: { n: 1, choice: 'a', correct: false } };
    const triesArr = [null, { n: 1, choice: 'a', correct: false }, { n: 2, choice: 'b', correct: true }];
    for (const tries of [triesObj, triesArr]) {
      const s = one(rawVirle({ runId: 'r1', participantId: PID, startedAtMs: T0, rows: [
        row(1, 'M1', 'Masonry Pre-Test', { answers: { q1: rawAnswer('pre', 'b', true, 1, { attempt: 2, tries }) } }),
      ] }));
      const a = s.sceneVisits[0].answers[0];
      expect(a.tries.map((t) => [t.n, t.choice, t.correct])).toEqual([[1, 'a', false], [2, 'b', true]]);
      expect(a.attempt).toBe(2);
    }
  });
});

describe('participant index (virleParticipants/<id>)', () => {
  it('reads the record or its runs child, sorted by start then runId; keeps only known fields', () => {
    const runs = {
      '20261221T100000Z_c3d4': { startedAtMs: T0 + 60 * MIN, resumeOf: '20261221T090000Z_0a1b', site: '1', build: '1.0', headsetId: 'Q3-A' },
      '20261221T090000Z_0a1b': { startedAtMs: T0, devTrial: false },
      bad: 'x',
    };
    const expected = [
      { runId: '20261221T090000Z_0a1b', startedMs: T0, devTrial: false },
      { runId: '20261221T100000Z_c3d4', startedMs: T0 + 60 * MIN, resumeOf: '20261221T090000Z_0a1b', build: '1.0', headsetId: 'Q3-A', site: '1' },
    ];
    expect(parseParticipantIndex({ runs })).toEqual(expected);
    expect(parseParticipantIndex(runs)).toEqual(expected);
    expect(parseParticipantIndex(null)).toEqual([]);
  });
});

describe('run-row v3 fields', () => {
  const v3 = (extra: Record<string, unknown>) => one(rawVirle({ runId: 'r1', participantId: PID, startedAtMs: T0, extra: { schemaVersion: 3, ...extra }, rows: [row(1, 'M0', 'Introduction')] }));
  it('are copied when present and absent when not', () => {
    const s = v3({ participantIdSource: 'typed', devTrial: false, resumeOf: 'r0', devBuild: true, buildCode: 7, deviceModel: 'Quest 3', endRecordedBy: 'live', eventCount: 42, site: '1', course: 'CM 101' });
    expect(s).toMatchObject({ schemaVersion: 3, participantIdSource: 'typed', headsetDevTrial: false, resumeOf: 'r0', devBuild: true, buildCode: 7, deviceModel: 'Quest 3', endRecordedBy: 'live', eventCount: 42, site: '1', course: 'CM 101' });
    const bare = v3({});
    for (const k of ['participantIdSource', 'headsetDevTrial', 'resumeOf', 'devBuild', 'buildCode', 'eventCount', 'm4QuestionsVersion']) expect(bare).not.toHaveProperty(k);
  });
  it('m4QuestionsVersion: absent, 0 or not an integer = built-in questions (field absent)', () => {
    expect(v3({ m4QuestionsVersion: 3 }).m4QuestionsVersion).toBe(3);
    expect(v3({ m4QuestionsVersion: '2' }).m4QuestionsVersion).toBe(2);   // numeric strings read as numbers, as everywhere
    for (const m4QuestionsVersion of [undefined, 0, -1, 1.5, 'v2']) expect(v3({ m4QuestionsVersion })).not.toHaveProperty('m4QuestionsVersion');
  });
  it('activity time = max(lastActivityAtMs, lastHeartbeatAtMs, newest row)', () => {
    const at = (extra: Record<string, unknown>) => one(rawVirle({ runId: 'r1', participantId: PID, startedAtMs: T0, extra, rows: [row(1, 'M0', 'Introduction')] })).lastActivityMs;
    expect(at({ lastActivityAtMs: T0 + 10 * MIN, lastHeartbeatAtMs: T0 + 20 * MIN })).toBe(T0 + 20 * MIN);
    expect(at({ lastActivityAtMs: T0 + 30 * MIN, lastHeartbeatAtMs: T0 + 20 * MIN })).toBe(T0 + 30 * MIN);
    expect(at({})).toBe(T0 + MIN + 30_000);
  });
});

describe('crash end reason (from the run row)', () => {
  it('run endReason crash → crash; endRecordedBy next_launch is shown', () => {
    const e = endReason({ status: 'quit_early', endReason: 'crash', endRecordedBy: 'next_launch', lastActivityMs: NOW - MIN }, NOW);
    expect(e).toMatchObject({ kind: 'crash', label: 'crash', recordedBy: 'next_launch' });
    expect(endLabel(e)).toBe('crash (recorded at next launch)');
    const live = endReason({ status: 'quit_early', endReason: 'app_closed', endRecordedBy: 'live' }, NOW);
    expect(live).toMatchObject({ kind: 'app_closed', recordedBy: 'live' });
    expect(endLabel(live)).toBe('app closed');
    expect(endReason({ status: 'quit_early', endReason: 'crash', endRecordedBy: 'bogus' }, NOW)).not.toHaveProperty('recordedBy');
  });
  it('normalize carries the run row end, not the open scene row (stays app_closed)', () => {
    const s = one(rawVirle({ runId: 'r1', participantId: PID, status: 'quit_early', startedAtMs: T0, extra: { schemaVersion: 3, endReason: 'crash', endRecordedBy: 'next_launch' }, rows: [
      row(1, 'M0', 'Introduction', { status: 'quit_early', extra: { endReason: 'app_closed' } }),
    ] }));
    expect(endLabel(endReason(s, NOW))).toBe('crash (recorded at next launch)');
  });
});

describe('recordOnly scenes (§15 #1)', () => {
  const M2 = config.modules.find((m) => m.id === 'M2') as ModuleDef;
  it('M2 SensorLab / Sensor Placing and the M3 trade scenes are record only, never required', () => {
    expect(M2.recordOnly).toEqual(['M2 - SensorLab', 'M2 - Sensor Placing']);
    expect(requiredScenes(M2)).not.toContain('M2 - SensorLab');
    expect(uncountedScenes(M2)).toEqual(['M2 - SensorLab', 'M2 - Sensor Placing']);
    const M3 = config.modules.find((m) => m.id === 'M3') as ModuleDef;
    expect(M3.recordOnly).toEqual(['M3 - Activity Selection', 'M3 - Masonry', 'M3 - Carpentry', 'M3 - Painters']);
  });
  it('a run listing a recordOnly scene with no row gives no missing-row warning; a required one does', () => {
    const scenes = {
      '01': { seq: 1, scene: 'M2 - PreQuestion1', path: 'g_M2_PreQuestion1/r1_01' },
      '02': { seq: 2, scene: 'M2 - SensorLab', path: 'g_M2_SensorLab/r1_02' },
      '03': { seq: 3, scene: 'M2 - PostQuestion1', path: 'g_M2_PostQuestion1/r1_03' },
    };
    const raw = rawVirle({ runId: 'r1', participantId: PID, startedAtMs: T0, extra: { scenes }, rows: [row(1, 'M2', 'M2 - PreQuestion1')] });
    const missing = warnings(raw).filter((w) => w.code === 'W_MISSING_ROW');
    expect(missing.map((w) => w.path)).toEqual(['runs/r1/scenes/03']);
    expect(one(raw).missingRows).toBe(1);
  });
});

describe('resumed run: the Introduction login row (§15.2)', () => {
  const resumed = (introStatus: string, extra: Record<string, unknown> = { resumeOf: 'r0' }) => one(rawVirle({
    runId: 'r1', participantId: PID, status: 'in_progress', startedAtMs: T0, extra: { schemaVersion: 3, ...extra }, rows: [
      row(1, 'M0', 'Introduction', { status: introStatus, durationSec: 25 }),
      row(2, 'M2', 'M2 - PreQuestion1', { status: 'in_progress', endedAtMs: undefined, lastActivityAtMs: NOW - MIN }),
    ] }));
  it('= login time: not an M0 visit, kept as loginVisit and still counted for activity', () => {
    const s = resumed('quit_early');
    expect(s.loginVisit?.scene).toBe('Introduction');
    expect(s.modules.M0).toBeUndefined();
    expect(s.sceneVisits.map((v) => v.scene)).toEqual(['M2 - PreQuestion1']);
    expect(s.missingRows).toBe(0);
  });
  it('not without resumeOf, and not when the Introduction row completed', () => {
    expect(resumed('quit_early', {}).modules.M0?.state).toBeDefined();
    expect(resumed('quit_early', {}).loginVisit).toBeUndefined();
    expect(resumed('completed').loginVisit).toBeUndefined();
    expect(resumed('completed').modules.M0?.completed).toBe(true);
  });
});

describe('m4Branch (v3 fix 2026-12-20)', () => {
  const pick = (choice: string, order = 1, extra: Record<string, unknown> = {}) => ({ m4_branch: { phase: 'in_module', choice, finalChoice: choice, order, ...extra } });
  const session = (rows: RowIn[]) => one(rawVirle({ runId: 'r1', participantId: PID, startedAtMs: T0, rows }));
  it('the LATEST Pre-visit pick before the first completed branch scene wins', () => {
    const s = session([
      row(1, 'M4', 'M4 - PreQuestions', { answers: pick('social') }),
      row(2, 'M4', 'M4 - PreQuestions', { sceneAttempt: 2, answers: pick('ethical') }),
      row(3, 'M4', 'EthicalIssues'),
      row(4, 'M4', 'M4 - PreQuestions', { sceneAttempt: 3, answers: pick('social') }),   // after the branch: ignored
      row(5, 'M4', 'SocialIssues'),
    ]);
    expect(s.m4Branch).toBe('ethical');
  });
  it('within one row: the highest order, and its last try', () => {
    const s = session([
      row(1, 'M4', 'M4 - PreQuestions', { answers: { ...pick('social', 1), m4_branch: { phase: 'in_module', choice: 'social', finalChoice: 'social', order: 2, tries: { 1: { n: 1, choice: 'social' }, 2: { n: 2, choice: 'ethical' } } } } }),
    ]);
    expect(s.m4Branch).toBe('ethical');
  });
  it('m4_branch is never graded, even with a correct key', () => {
    const s = session([row(1, 'M4', 'M4 - PreQuestions', { answers: pick('social', 1, { correct: true, graded: true }) })]);
    const a = s.sceneVisits[0].answers.find((x) => x.questionId === 'm4_branch');
    expect(a).toMatchObject({ graded: false, correct: null });
  });
  it('no pick: completed branch scenes decide (both / one)', () => {
    expect(session([row(1, 'M4', 'SocialIssues'), row(2, 'M4', 'EthicalIssues')]).m4Branch).toBe('both');
    expect(session([row(1, 'M4', 'SocialIssues')]).m4Branch).toBe('social');
  });
  it('a pick or Post results.m4Branch of "unknown" is no branch', () => {
    expect(session([row(1, 'M4', 'M4 - PreQuestions', { answers: pick('unknown') }), row(2, 'M4', 'M4 - PostQuestions', { extra: { results: { m4Branch: 'unknown' } } })]).m4Branch).toBe('none');
    expect(session([row(1, 'M4', 'M4 - PostQuestions', { extra: { results: { m4Branch: 'Ethical' } } })]).m4Branch).toBe('ethical');
    expect(session([row(1, 'M4', 'M4 - PreQuestions', { answers: pick('unknown') }), row(2, 'M4', 'SocialIssues', { status: 'quit_early' }), row(3, 'M4', 'M4 - PostQuestions', { extra: { results: { m4Branch: 'social' } } })]).m4Branch).toBe('social');
  });
  it('is exported pure (no visits → none)', () => {
    expect(m4Branch([])).toBe('none');
  });
});

describe('study filter v3 (§15.3 #2)', () => {
  const START = Date.UTC(2026, 10, 30);
  const RULE: StudyFilterConfig = { environments: ['device'], startedOnOrAfter: '2026-11-30', minParticipantNumber: 11, excludeRunIds: [], includeRunIds: [] };
  const s = (over: Partial<StudySessionFields> = {}): StudySessionFields =>
    ({ runId: 'r1', participantId: PID, environment: 'device', startedMs: START + 3_600_000, participantIdSource: 'typed', ...over });
  it('typed → study, with no User<N> rule', () => {
    expect(classifySession(s(), RULE)).toEqual({ included: true, source: 'auto', reasons: [] });
  });
  it('test_code / none / editor → dev trial', () => {
    expect(classifySession(s({ participantIdSource: 'test_code', participantId: TEST_CODE }), RULE).reasons).toEqual(['test_code']);
    expect(classifySession(s({ participantIdSource: 'none', participantId: 'nologin' }), RULE).reasons).toEqual(['no_login']);
    expect(classifySession(s({ participantIdSource: 'editor', participantId: 'Editor' }), RULE).reasons).toEqual(['editor']);
    expect(classifySession(s({ participantIdSource: 'editor', environment: 'editor' }), RULE).reasons).toEqual(['editor']);
  });
  it('run-row devTrial true → dev trial; false or absent → no effect', () => {
    expect(classifySession(s({ headsetDevTrial: true }), RULE).reasons).toEqual(['headset_dev_trial']);
    expect(classifySession(s({ headsetDevTrial: false }), RULE).included).toBe(true);
    // Not doubled up when a source reason already says so.
    expect(classifySession(s({ participantIdSource: 'test_code', headsetDevTrial: true }), RULE).reasons).toEqual(['test_code']);
  });
  it('devBuild never decides on its own', () => {
    expect(classifySession(s({ devBuild: true }), RULE).included).toBe(true);
  });
  it('User<N> (no source, old runs) keeps the ≥ 11 rule', () => {
    const old = { participantIdSource: undefined };
    expect(classifySession(s({ ...old, participantId: 'User12' }), RULE).included).toBe(true);
    expect(classifySession(s({ ...old, participantId: 'User10' }), RULE).reasons).toEqual(['low_participant_number']);
    expect(classifySession(s({ ...old, participantId: PID }), RULE).reasons).toEqual(['low_participant_number']);
  });
  it('manual flags override either way', () => {
    expect(classifySession(s({ participantIdSource: 'test_code' }), RULE, { devTrial: false })).toMatchObject({ included: true, source: 'flag' });
    expect(classifySession(s(), RULE, { devTrial: true })).toMatchObject({ included: false, reasons: ['flagged'] });
  });
  it('labels', () => {
    expect(['test_code', 'no_login', 'headset_dev_trial'].map((r) => reasonLabel(r as never, RULE))).toEqual(['test code', 'no login', 'dev trial on the headset']);
  });
});

describe('participantView (B8)', () => {
  const PREV = '20261221T090000Z_0a1b', CUR = '20261221T100000Z_c3d4', DEV = '20261221T110000Z_dd00', OLD = 'old_user_run';
  const raw = rawVirle(
    { runId: PREV, participantId: PID, status: 'quit_early', startedAtMs: T0, extra: { schemaVersion: 3, participantIdSource: 'typed' }, rows: [
      row(1, 'M0', 'Introduction'),
      row(2, 'M1', 'Masonry Pre-Test', { status: 'quit_early' }),
    ] },
    { runId: CUR, participantId: PID, status: 'quit_early', startedAtMs: T0 + 60 * MIN, extra: { schemaVersion: 3, resumeOf: PREV }, rows: [
      row(61, 'M0', 'Introduction', { status: 'quit_early' }),
    ] },
    { runId: DEV, participantId: PID, startedAtMs: T0 + 120 * MIN, extra: { schemaVersion: 3, devTrial: true }, rows: [row(121, 'M0', 'Introduction')] },
    { runId: OLD, participantId: 'User12', startedAtMs: T0, rows: [row(1, 'M0', 'Introduction')] },
  );
  const sessions = normalize(raw, config, NOW).sessions;
  const index = parseParticipantIndex({ runs: {
    [PREV]: { startedAtMs: T0 }, [CUR]: { startedAtMs: T0 + 60 * MIN, resumeOf: PREV },
    [DEV]: { startedAtMs: T0 + 120 * MIN, devTrial: true }, '20261222T080000Z_ee11': { startedAtMs: T0 + 24 * 60 * MIN, site: '1' },
  } });
  it('index + loaded runs, oldest first; dev trials hidden by default', () => {
    const v = participantView(PID, sessions, index);
    expect(v.runs.map((r) => [r.runId, r.source, r.status])).toEqual([
      [PREV, 'index+data', 'quit_early'], [CUR, 'index+data', 'quit_early'], ['20261222T080000Z_ee11', 'index', 'not_loaded'],
    ]);
    expect(v.runs[1].resumeOf).toBe(PREV);
    expect(v.hiddenDevTrials).toBe(1);
    expect(v.completedIn).toEqual({ M0: [PREV] });
    expect(v.allComplete).toBe(false);
    const all = participantView(PID, sessions, index, true);
    expect(all.runs.map((r) => r.runId)).toContain(DEV);
    expect(all.completedIn.M0).toEqual([PREV, DEV]);
  });
  it('without an index (old User<N> runs): runs found by participantId only', () => {
    const v = participantView('User12', sessions, []);
    expect(v.runs.map((r) => [r.runId, r.source])).toEqual([[OLD, 'data']]);
  });
});

describe('CSV v3 columns', () => {
  it('sessions.csv carries the run-row v3 fields; answers.csv the tries; tasks.csv errors and firstCorrectSec', () => {
    const s = one(rawVirle({ runId: 'r1', participantId: PID, startedAtMs: T0,
      extra: { schemaVersion: 3, participantIdSource: 'typed', devTrial: false, site: '1', eventCount: 12, endReason: 'crash', endRecordedBy: 'next_launch' },
      rows: [row(1, 'M1', 'Masonry Pre-Test', {
        answers: { q1: rawAnswer('pre', 'c', true, 1, { attempt: 2, tries: { 1: { n: 1, choice: 'b', correct: false }, 2: { n: 2, choice: 'c', correct: true } } }) },
        tasks: { t1: { durationSec: 40, success: true, attempts: 2, order: 1, errors: 1, firstCorrectSec: 31.5 } },
      })] }));
    const rows = csvRows([s]);
    expect(rows['sessions.csv'][0]).toMatchObject({ schemaVersion: 3, participantIdSource: 'typed', headsetDevTrial: false, site: '1', eventCount: 12, endRecordedBy: 'next_launch' });
    expect(rows['answers.csv'][0]).toMatchObject({ attempt: 2, tries: '#1 b ✗; #2 c ✓' });
    expect(rows['tasks.csv'][0]).toMatchObject({ errors: 1, firstCorrectSec: 31.5 });
  });
});
