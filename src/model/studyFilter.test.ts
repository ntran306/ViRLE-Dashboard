import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig, parseConfig, parseStudyFilter } from './config.ts';
import { normalize } from './normalize.ts';
import { classifySession, classifySessions, decisionLabel, labelFor, reasonLabel, type StudySessionFields } from './studyFilter.ts';
import type { StudyFilterConfig } from './types.ts';

// Vitest runs with TZ=UTC, so "local midnight" of 2026-11-30 is 2026-11-30T00:00Z.
const START = Date.UTC(2026, 10, 30);
const RULE: StudyFilterConfig = { environments: ['device'], startedOnOrAfter: '2026-11-30', minParticipantNumber: 11, excludeRunIds: [], includeRunIds: [] };
const s = (over: Partial<StudySessionFields> = {}): StudySessionFields =>
  ({ runId: 'r1', participantId: 'User12', environment: 'device', startedMs: START + 3_600_000, ...over });

describe('classifySession', () => {
  it('a device run by User11+ on/after the start date is study data', () => {
    expect(classifySession(s(), RULE)).toEqual({ included: true, source: 'auto', reasons: [] });
    expect(classifySession(s({ participantId: 'User11' }), RULE).included).toBe(true);
  });
  it('date boundary: local midnight is included, one millisecond earlier is not', () => {
    expect(classifySession(s({ startedMs: START }), RULE).included).toBe(true);
    expect(classifySession(s({ startedMs: START - 1 }), RULE)).toEqual({ included: false, source: 'auto', reasons: ['before_start'] });
  });
  it('participant number: User10, Editor, pending and odd spellings fail', () => {
    for (const participantId of ['User10', 'User1', 'Editor', 'pending', 'user12', 'User12b', '']) {
      expect(classifySession(s({ participantId }), RULE).reasons).toEqual(['low_participant_number']);
    }
  });
  it('lists every failed rule, in a fixed order', () => {
    expect(classifySession(s({ environment: 'editor', participantId: 'Editor', startedMs: START - 86_400_000, runId: 'x' }),
      { ...RULE, excludeRunIds: ['x'] }).reasons).toEqual(['editor', 'before_start', 'low_participant_number', 'excluded_id']);
  });
  it('excludeRunIds removes a run; includeRunIds overrides every rule', () => {
    expect(classifySession(s(), { ...RULE, excludeRunIds: ['r1'] }).reasons).toEqual(['excluded_id']);
    expect(classifySession(s({ environment: 'editor', participantId: 'Editor' }), { ...RULE, includeRunIds: ['r1'], excludeRunIds: ['r1'] }))
      .toEqual({ included: true, source: 'include_id', reasons: [] });
  });
  it('a manual flag overrides the rule both ways', () => {
    expect(classifySession(s(), RULE, { devTrial: true })).toEqual({ included: false, source: 'flag', reasons: ['flagged'], flag: { devTrial: true } });
    expect(classifySession(s({ participantId: 'User3' }), RULE, { devTrial: false })).toEqual({ included: true, source: 'flag', reasons: [], flag: { devTrial: false } });
    expect(classifySession(s({ participantId: 'User3' }), RULE, null)).toMatchObject({ included: false, source: 'auto' });
  });
  it('no config: everything is study data; empty rules are skipped', () => {
    expect(classifySession(s({ environment: 'editor' }), null).included).toBe(true);
    expect(classifySession(s({ environment: 'editor', participantId: 'x' }), { environments: [], startedOnOrAfter: null, minParticipantNumber: null, excludeRunIds: [], includeRunIds: [] }).included).toBe(true);
  });
  it('labels', () => {
    expect(reasonLabel('before_start', RULE)).toBe('before 2026-11-30');
    expect(reasonLabel('low_participant_number', RULE)).toBe('below User11');
    expect(decisionLabel(classifySession(s({ environment: 'editor' }), RULE))).toBe('Dev trial (auto)');
    expect(decisionLabel(classifySession(s(), RULE, { devTrial: true }))).toBe('Dev trial (flag)');
    expect(decisionLabel(classifySession(s(), RULE))).toBe('Study');
  });
  it('§12.3 label table: a flag overrides the rule both ways and names who set it', () => {
    const dev = s({ environment: 'editor' });
    const by = 'jane@example.com';
    expect(labelFor(s(), RULE)).toBe('Study');
    expect(labelFor(dev, RULE)).toBe('Dev trial (auto)');
    expect(labelFor(s(), RULE, { devTrial: true, by, atMs: 1 })).toBe('Dev trial · flagged by jane@example.com');
    expect(labelFor(dev, RULE, { devTrial: true, by, atMs: 1 })).toBe('Dev trial · flagged by jane@example.com');
    expect(labelFor(s(), RULE, { devTrial: false, by, atMs: 1 })).toBe('Study · confirmed by jane@example.com');
    expect(labelFor(dev, RULE, { devTrial: false, by, atMs: 1 })).toBe('Study · confirmed by jane@example.com');
    expect(decisionLabel(classifySession(dev, RULE, { devTrial: false, by }), false)).toBe('Study (confirmed)');
  });
});

describe('studyFilter config', () => {
  it('modules.json carries the rule', () => {
    expect(defaultConfig.studyFilter).toEqual(RULE);
    expect(defaultConfig.pairRequiresSameTopic).toBe(true);
  });
  it('absent or malformed → no rule / safe defaults', () => {
    expect(parseStudyFilter(undefined)).toBeNull();
    expect(parseStudyFilter({ environments: 'device', startedOnOrAfter: '30/11/2026', minParticipantNumber: '11' }))
      .toEqual({ environments: [], startedOnOrAfter: null, minParticipantNumber: null, excludeRunIds: [], includeRunIds: [] });
    const cfg = parseConfig({ modules: [] });
    expect(cfg.studyFilter).toBeNull();
    expect(cfg.pairRequiresSameTopic).toBe(false);
  });
});

describe('classifySessions on cases.json', () => {
  it('every case run is below User11, so none is study data under the committed rule', () => {
    const ds = normalize(loadFixture('cases'), defaultConfig, CASES_NOW);
    const d = classifySessions(ds.sessions, defaultConfig.studyFilter);
    expect(d.size).toBe(ds.sessions.length);
    expect([...d.values()].every((x) => !x.included && x.reasons.includes('low_participant_number'))).toBe(true);
    const editor = ds.sessions.find((x) => x.environment === 'editor');
    expect(editor && d.get(editor.runId)?.reasons).toContain('editor');
    const flags = new Map([[ds.sessions[0].runId, { devTrial: false }]]);
    expect(classifySessions(ds.sessions, defaultConfig.studyFilter, flags).get(ds.sessions[0].runId)?.included).toBe(true);
  });
});
