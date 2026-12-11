import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { sessionAnswers } from './aggregate.ts';
import { defaultConfig as config } from './config.ts';
import { normalize } from './normalize.ts';
import { applySubset, describeSubset, isEmptySubset, parseSubset, withSubset } from './subset.ts';

const ds = normalize(loadFixture('cases'), config, CASES_NOW);

describe('subset parse / serialize', () => {
  it('round-trips and drops bad values', () => {
    const sub = parseSubset('module=M2&state=left&lastScene=M2%20-%20PreQuestion2&env=all&state2=x');
    expect(sub).toEqual({ module: 'M2', state: 'left', lastScene: 'M2 - PreQuestion2' });
    expect(parseSubset('module=M9&state=gone')).toEqual({});
    const p = withSubset(new URLSearchParams('env=all&scene=old'), { question: 'q1', choice: 'b' });
    expect(p.toString()).toBe('env=all&question=q1&choice=b');
    expect(isEmptySubset({})).toBe(true);
    expect(describeSubset({ module: 'M2', state: 'left', lastScene: 'X' })).toBe('M2 quit here · last scene “X”');
    expect(describeSubset({ module: 'M1', state: 'moved_on' })).toBe('M1 moved on');
  });
});

describe('applySubset on cases.json', () => {
  it('empty subset keeps everything', () => {
    expect(applySubset(ds.sessions, {})).toHaveLength(ds.sessions.length);
  });
  it('module + state', () => {
    const left = applySubset(ds.sessions, { module: 'M2', state: 'left' });
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((s) => s.modules.M2?.state === 'left')).toBe(true);
    const notStarted = applySubset(ds.sessions, { module: 'M4', state: 'not_started' });
    expect(notStarted.every((s) => !s.modules.M4)).toBe(true);
  });
  it('module alone = started it', () => {
    expect(applySubset(ds.sessions, { module: 'M4' }).length).toBe(ds.sessions.filter((s) => s.modules.M4).length);
  });
  it('drop-off subset matches ModuleSummary.dropOff semantics', () => {
    for (const s of ds.sessions) {
      const mv = s.modules.M2;
      if (mv?.state !== 'left') continue;
      expect(applySubset(ds.sessions, { module: 'M2', state: 'left', lastScene: mv.lastScene })).toContain(s);
    }
  });
  it('question + choice uses the first answer per session', () => {
    const q = 'm2_pre1_sensor_types';
    const answered = applySubset(ds.sessions, { question: q });
    expect(answered.length).toBe(ds.sessions.filter((s) => sessionAnswers(s).some((a) => a.questionId === q)).length);
    const first = sessionAnswers(answered[0]).find((a) => a.questionId === q);
    const withChoice = applySubset(ds.sessions, { question: q, choice: first?.choice });
    expect(withChoice).toContain(answered[0]);
  });
  it('scene and task', () => {
    expect(applySubset(ds.sessions, { scene: 'SocialIssues' }).every((s) => s.sceneVisits.some((v) => v.scene === 'SocialIssues'))).toBe(true);
    expect(applySubset(ds.sessions, { module: 'M0', task: 'intro_menu' }).length).toBeGreaterThan(0);
  });
});
