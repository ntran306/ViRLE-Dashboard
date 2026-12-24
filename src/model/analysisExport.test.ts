// B9 analysis export (one row per participant × module) and the stable JSON behind rawSha256 (C5), on synthetic runs.
import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture, rawAnswer, rawVirle, type RowIn, type RunIn } from '../test/fixtures.ts';
import {
  ANALYSIS_COLUMNS, analysisCsv, analysisFileName, analysisRows, endReasonCode, frozenFileName, groupByParticipant, stableJson,
} from './analysisExport.ts';
import { defaultConfig as config } from './config.ts';
import { DEFAULT_BUILD, normalize } from './normalize.ts';
import type { Session } from './types.ts';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const NOW = T0 + 48 * 60 * MIN;
const VERSION = '0.3.0+abc1234 2026-12-11';
const SNAP = Date.UTC(2026, 11, 3, 9, 30, 0);

/** Rows 5 min apart, each 4 min long (durationSec 240), from `start`. */
function rows(steps: [scene: string, module: string, answers?: Record<string, unknown>][], start: number): RowIn[] {
  return steps.map(([scene, module, answers], i) => ({
    seq: i + 1, module, scene, status: 'completed', startedAtMs: start + i * 5 * MIN, endedAtMs: start + i * 5 * MIN + 4 * MIN,
    lastActivityAtMs: start + i * 5 * MIN + 4 * MIN, durationSec: 240, ...(answers ? { answers } : {}),
  }));
}
const M1_FULL: [string, string, Record<string, unknown>?][] = [
  ['Masonry Pre-Test', 'M1', { q1: rawAnswer('pre', 'a', true), q2: rawAnswer('pre', 'b', false, 2) }],
  ['M1 - Start', 'M1'], ['M1 - ExoskeletonLearning', 'M1'],
  ['Drywall Post Test', 'M1', { p1: rawAnswer('post', 'a', true), p2: rawAnswer('post', 'a', true, 2), p3: rawAnswer('post', 'b', false, 3) }],
];

function build(...runs: RunIn[]): Session[] {
  return normalize(rawVirle(...runs), config, NOW).sessions;
}

const sessions = build(
  // User10: A7 fields recorded, app closed in M1 after the pre-test.
  {
    runId: 'r10', participantId: 'User10', status: 'quit_early', startedAtMs: T0, endedAtMs: T0 + 30 * MIN,
    extra: { endReason: 'app_closed', build: '1.2', headsetId: ' Quest-03 ', personalization: true, llmAssistant: false },
    rows: rows([['Introduction', 'M0'], ['Masonry Pre-Test', 'M1', { q1: rawAnswer('pre', 'a', true) }]], T0),
  },
  // User2: M0 + all of M1, no A7 fields, finished.
  { runId: 'r2', participantId: 'User2', status: 'quit_early', startedAtMs: T0, endedAtMs: T0 + 40 * MIN, extra: { endReason: 'finished' }, rows: rows([['Introduction', 'M0'], ...M1_FULL], T0) },
  // "045": two runs (after Unity A1 the typed ID repeats). The first quits in M1 after the pre-test, the second does M1 again.
  { runId: 'r45a', participantId: '045', status: 'quit_early', startedAtMs: T0, endedAtMs: T0 + 20 * MIN, extra: { build: '1.1' }, rows: rows([['Introduction', 'M0'], ['Masonry Pre-Test', 'M1', { q1: rawAnswer('pre', 'b', false) }]], T0) },
  { runId: 'r45b', participantId: '045 ', status: 'in_progress', startedAtMs: NOW - 10 * MIN, rows: rows(M1_FULL, NOW - 10 * MIN) },
);
const rowsOf = (id: string) => analysisRows({ sessions, dashboardVersion: VERSION, snapshotMs: SNAP }).filter((r) => r.participant_id === id);

describe('analysisRows (B9)', () => {
  const all = analysisRows({ sessions, dashboardVersion: VERSION, snapshotMs: SNAP });

  it('one row per participant × module M0–M4, participants in natural ID order', () => {
    expect(all).toHaveLength(3 * 5);
    expect(all.map((r) => `${r.participant_id}/${r.module}`).slice(0, 6)).toEqual(['045/M0', '045/M1', '045/M2', '045/M3', '045/M4', 'User2/M0']);
    expect([...new Set(all.map((r) => r.participant_id))]).toEqual(['045', 'User2', 'User10']);
    for (const r of all) expect(Object.keys(r).sort()).toEqual([...ANALYSIS_COLUMNS].sort());
  });

  it('completion, active minutes and first-attempt scores per module', () => {
    const [m0, m1, m2] = rowsOf('User2');
    expect(m0).toMatchObject({ completed: 'yes', active_minutes: 4, pre_first_pct: null, post_first_pct: null });
    expect(m1).toMatchObject({ completed: 'yes', active_minutes: 16, pre_first_pct: 50, post_first_pct: 66.7 });
    expect(m2).toMatchObject({ completed: 'no', active_minutes: null, pre_first_pct: null, m4_branch: null, m4_version: null });
  });

  it('a participant with several runs: run ids joined, minutes summed, first pre from the earliest run, distinct builds', () => {
    const [m0, m1] = rowsOf('045');
    expect(m1).toMatchObject({
      run_ids: 'r45a;r45b', completed: 'yes', active_minutes: 4 + 16, pre_first_pct: 0, post_first_pct: 66.7,
      build: '1.1;1.0', end_reason: 'still_running',
    });
    expect(m0).toMatchObject({ run_ids: 'r45a;r45b', completed: 'yes', active_minutes: 4 });
  });

  it('build falls back to 1.0; headset, personalization and LLM stay empty unless recorded', () => {
    expect(rowsOf('User2')[0]).toMatchObject({ build: DEFAULT_BUILD, headset_id: null, personalization: null, llm_assistant: null, end_reason: 'finished' });
    expect(rowsOf('User10')[0]).toMatchObject({ build: '1.2', headset_id: 'Quest-03', personalization: 'yes', llm_assistant: 'no', end_reason: 'app_closed' });
    expect(all.every((r) => r.dashboard_version === VERSION && r.data_snapshot_utc === '2026-12-03T09:30:00.000Z')).toBe(true);
  });

  it('M4 rows carry the branch and layout; other modules never do', () => {
    const [s] = build({
      runId: 'm4', participantId: 'User30', startedAtMs: T0,
      rows: rows([['SocialIssues', 'M4'], ['EthicalIssues', 'M4', { p1: rawAnswer('post', 'a', true) }]], T0),
    });
    const r = analysisRows({ sessions: [s], dashboardVersion: VERSION, snapshotMs: SNAP });
    expect(r[4]).toMatchObject({ module: 'M4', completed: 'yes', m4_version: 'old', m4_branch: 'both', post_first_pct: 100 });
    expect(r.slice(0, 4).every((x) => x.m4_branch === null && x.m4_version === null)).toBe(true);
  });
});

describe('endReasonCode (B7)', () => {
  const s = (over: Partial<Session>): Session => ({ ...sessions[0], endReason: undefined, override: undefined, ...over });
  it.each<[string, Partial<Session>, string]>([
    ['a recorded reason', { endReason: 'new_participant', status: 'in_progress' }, 'new_participant'],
    ['in progress, no reason', { status: 'in_progress' }, 'still_running'],
    ['stale, no reason', { status: 'stale' }, 'no_end_recorded'],
    ['an override to completed of a running session', { status: 'completed', override: { by: 'a', atMs: 1, statusOriginal: 'in_progress' } }, 'still_running'],
    ['heartbeat stopped > 2 min, no reason', { status: 'stale', lastHeartbeatMs: SNAP - 5 * 60_000 }, 'crash'],
    ['heartbeat 30 s ago, no reason', { status: 'in_progress', lastHeartbeatMs: SNAP - 30_000 }, 'still_running'],
  ])('%s', (_, over, code) => expect(endReasonCode(s(over), SNAP)).toBe(code));
});

describe('what they played', () => {
  it('trade and task on their own module row, over every run of the person, with repeats and retries', () => {
    const at = (h: number) => T0 + h * 3_600_000;
    const row = (seq: number, module: string, scene: string, h: number, over: Partial<RowIn> = {}): RowIn =>
      ({ seq, module, scene, startedAtMs: at(h) + seq * 60_000, endedAtMs: at(h) + seq * 60_000 + 30_000, ...over });
    const twice = { pre_q1: { ...rawAnswer('pre', 'a', false), attempts: 2, finalChoice: 'b' } };
    const list = build(
      { runId: 'r1', participantId: '104521', startedAtMs: at(0), rows: [row(1, 'M1', 'Masonry Pre-Test', 0, { answers: twice }), row(2, 'M1', 'Drywall', 0), row(3, 'M1', 'Drywall', 0, { sceneAttempt: 2, entry: 'replay' })] },
      { runId: 'r2', participantId: '104521', startedAtMs: at(1), rows: [row(1, 'M1', 'Laborers', 1), row(2, 'M3', 'M3 - Masonry', 1)] },
    );
    const got = analysisRows({ sessions: list, dashboardVersion: VERSION, snapshotMs: SNAP });
    expect(got.map((r) => [r.module, r.m1_trade, r.m3_task, r.scene_repeats, r.question_retries])).toEqual([
      ['M0', null, null, null, null], ['M1', 'Drywall;Laborers', null, 1, 1], ['M2', null, null, null, null], ['M3', null, 'Masonry', 0, 0], ['M4', null, null, null, null],
    ]);
  });
});

describe('playing on after the last questions', () => {
  it('both M4 paths of the person are listed, and the first run gives the scores', () => {
    const m4 = (runId: string, h: number, scene: string, right: boolean, extra: Record<string, unknown>): RunIn => {
      const start = T0 + h * 60 * MIN;
      return { runId, participantId: '104521', startedAtMs: start, extra: { schemaVersion: 3, participantIdSource: 'typed', ...extra }, rows: rows([
        ['M4 - PreQuestions', 'M4', { a: rawAnswer('pre', 'x', right) }], [scene, 'M4'], ['M4 - PostQuestions', 'M4', { b: rawAnswer('post', 'x', right) }],
      ], start) };
    };
    const list = build(m4('r1', 0, 'SocialIssues', true, {}), m4('r2', 1, 'EthicalIssues', false, { resumeOf: 'r1' }));
    expect(list.map((s) => s.sceneVisits.length)).toEqual([3, 3]);   // no login row to drop: the second run opens in M4
    const row = analysisRows({ sessions: list, dashboardVersion: VERSION, snapshotMs: SNAP }).find((r) => r.module === 'M4');
    expect(row).toMatchObject({ run_ids: 'r1;r2', m4_scenario: 'Social;Ethical', pre_first_pct: 100, post_first_pct: 100 });
  });
});

describe('analysisCsv', () => {
  it('header is exactly the §4.6 columns; RFC 4180, CRLF, no BOM; Excel-safe IDs', () => {
    const text = analysisCsv({ sessions, dashboardVersion: VERSION, snapshotMs: SNAP });
    const lines = text.split('\r\n');
    expect(lines[0]).toBe('participant_id,run_ids,module,completed,active_minutes,pre_first_pct,post_first_pct,m4_branch,m4_version,end_reason,build,headset_id,personalization,llm_assistant,dashboard_version,data_snapshot_utc,m1_trade,m3_task,m4_scenario,scene_repeats,question_retries');
    expect(lines).toHaveLength(1 + 15 + 1);
    expect(lines.at(-1)).toBe('');
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(lines).toContain('User2,r2,M1,yes,16,50,66.7,,,finished,1.0,,,,0.3.0+abc1234 2026-12-11,2026-12-03T09:30:00.000Z,,,,0,0');
    const [s] = build({ runId: 'x', participantId: '=HYPERLINK("x")', startedAtMs: T0, rows: rows([['Introduction', 'M0']], T0) });
    expect(analysisCsv({ sessions: [s], dashboardVersion: VERSION, snapshotMs: SNAP }).split('\r\n')[1]).toMatch(/^"'=HYPERLINK\(""x""\)",/);
  });

  it('cases.json: participants × 5 rows, and the same input gives the same bytes', () => {
    const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
    const input = { sessions: cases, dashboardVersion: VERSION, snapshotMs: SNAP };
    expect(analysisRows(input)).toHaveLength(groupByParticipant(cases).length * 5);
    expect(analysisCsv(input)).toBe(analysisCsv({ ...input, sessions: [...cases].reverse() }));
    expect(cases.every((c) => c.build === '1.0')).toBe(true);
  });

  it('file names', () => {
    expect(analysisFileName(Date.UTC(2026, 11, 11, 10), false)).toBe('virle_analysis_2026-12-11_study.csv');
    expect(analysisFileName(Date.UTC(2026, 11, 11, 10), true)).toBe('virle_analysis_2026-12-11_all.csv');
    expect(frozenFileName('2026-12-11_-Oabc_123')).toBe('virle_analysis_frozen_2026-12-11_-Oabc_123.csv');
  });
});

describe('stableJson', () => {
  it('sorts keys at every depth, keeps array order', () => {
    expect(stableJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}');
    expect(stableJson({ b: 1, a: 2 })).toBe(stableJson({ a: 2, b: 1 }));
    expect(stableJson(undefined)).toBe('null');
  });
});
