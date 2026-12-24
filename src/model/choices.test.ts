// Chosen scenes over many sessions. Made-up rows only; every number counted by hand.
import { describe, expect, it } from 'vitest';
import { rawAnswer, rawVirle, type RowIn, type RunIn } from '../test/fixtures.ts';
import { chosenPaths, findStep, opened, type ChosenPath } from './choices.ts';
import { defaultConfig as config } from './config.ts';
import { normalize } from './normalize.ts';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 21, 10, 0);
type Scene = [module: string, scene: string, over?: Partial<RowIn>];
const left: Partial<RowIn> = { status: 'quit_early', extra: { endReason: 'left_scene' } };
const picks = (choice: string): Partial<RowIn> => ({ answers: { m4_branch: rawAnswer('in_module', choice, null) } });
const run = (runId: string, scenes: Scene[], extra: Record<string, unknown> = { schemaVersion: 3 }): RunIn => ({
  runId, startedAtMs: T0, lastActivityAtMs: T0 + scenes.length * MIN, status: 'quit_early', extra,
  rows: scenes.map(([module, scene, over], i) => ({ seq: i + 1, module, scene, startedAtMs: T0 + i * MIN, endedAtMs: T0 + i * MIN + 30_000, ...over })),
});
const sessions = (...runs: RunIn[]) => normalize(rawVirle(...runs), config, T0 + 6 * 60 * MIN).sessions;
const step = (p: ChosenPath, id: string) => p.steps.find((s) => s.def.id === id)!;
const counts = (p: ChosenPath, id: string) => Object.fromEntries(step(p, id).options.map((o) => [o.label, opened(o).length]));

const M4 = sessions(
  run('social', [['M4', 'M4 - PreQuestions', picks('social')], ['M4', 'SocialIssues'], ['M4', 'M4 - PostQuestions']]),
  run('ethical', [['M4', 'M4 - PreQuestions', picks('ethical')], ['M4', 'EthicalIssues', left]]),
  run('both', [['M4', 'M4 - PreQuestions', picks('social')], ['M4', 'SocialIssues'], ['M4', 'M4 - PreQuestions', { ...picks('ethical'), sceneAttempt: 2 }], ['M4', 'EthicalIssues'], ['M4', 'M4 - PostQuestions']]),
  run('stopped', [['M4', 'M4 - PreQuestions', picks('social')]]),
  run('older', [['M4', 'SocialIssues'], ['M4', 'EthicalIssues']], { schemaVersion: 2 }),
  run('elsewhere', [['M0', 'Introduction']]),
);

describe('chosenPaths', () => {
  it('M4: Pre, then Social or Ethical, then Post; the older version apart', () => {
    const [now, older, ...rest] = chosenPaths(M4, config, 'M4');
    expect(rest).toEqual([]);
    expect(now.runIds.toSorted()).toEqual(['both', 'ethical', 'social', 'stopped']);
    expect(now.steps.map((s) => [s.label, opened(s).length])).toEqual([['Pre-questions', 4], ['Scenario', 3], ['Post-questions', 2]]);
    expect(counts(now, 'scenario')).toEqual({ Social: 2, Ethical: 2 });
    const [social, ethical] = step(now, 'scenario').options;
    expect(social.runs).toMatchObject({ left: [], pickedOnly: ['stopped'] });
    expect([ethical.runs.done, ethical.runs.left]).toEqual([['both'], ['ethical']]);
    expect(step(now, 'scenario').several).toEqual(['both']);
    expect([older.old, older.runIds, older.steps.map((s) => [s.label, opened(s).length, s.options.length])])
      .toEqual([true, ['older'], [['Social', 1, 0], ['Ethical', 1, 0]]]);
  });

  it('M1: every trade is listed, also the ones nobody played', () => {
    const list = sessions(run('a', [['M1', 'Drywall']]), run('b', [['M1', 'Drywall', left], ['M1', 'Laborers']]), run('c', [['M1', 'Masonry Pre-Test']]));
    const [p] = chosenPaths(list, config, 'M1');
    expect(counts(p, 'trade')).toEqual({ Masonry: 0, Electrician: 0, Drywall: 2, Carpentry: 0, Laborers: 1 });
    expect(p.runIds).toHaveLength(3);
    expect(opened(step(p, 'trade'))).toHaveLength(2);
  });

  it('M2 has steps but nothing to choose, and older runs say "not recorded"', () => {
    const list = sessions(run('a', [['M2', 'M2 - PreQuestion1'], ['M2', 'M2 - PreQuestion2'], ['M2', 'M2 - PreQuestion3'], ['M2', 'M2 - PostQuestion1']], { schemaVersion: 2 }));
    const [p] = chosenPaths(list, config, 'M2');
    expect(p.steps.every((s) => s.options.length === 0)).toBe(true);
    expect(step(p, 'lab').runs).toMatchObject({ done: [], notRecorded: ['a'] });
    expect([step(p, 'pre').runs.done, step(p, 'post').runs.left]).toEqual([['a'], ['a']]);
  });

  it('M3 lists the task on offer, and another one only once somebody opened it', () => {
    expect(counts(chosenPaths(sessions(run('a', [['M3', 'M3 - Masonry']])), config, 'M3')[0], 'task')).toEqual({ Masonry: 1 });
    expect(counts(chosenPaths(sessions(run('a', [['M3', 'M3 - Painters']])), config, 'M3')[0], 'task')).toEqual({ Masonry: 0, Painters: 1 });
  });

  it('no sessions: the steps are still there, with nothing in them', () => {
    const [p, ...rest] = chosenPaths([], config, 'M4');
    expect([p.runIds, rest]).toEqual([[], []]);
    expect(counts(p, 'scenario')).toEqual({ Social: 0, Ethical: 0 });
  });
});

describe('findStep', () => {
  it('names every box and returns the sessions it counts', () => {
    for (const m of ['M1', 'M2', 'M3', 'M4'] as const) for (const p of chosenPaths(M4, config, m)) {
      for (const b of p.steps.flatMap((s) => [s, ...s.options])) expect(findStep(M4, config, b.key)?.runIds, b.key).toEqual(opened(b));
    }
    expect(findStep(M4, config, 'M4/scenario/SocialIssues')?.label).toBe('M4 · Scenario: Social');
    expect(findStep(M4, config, 'M4-older/social')).toEqual({ label: 'M4 (older version) · Social', runIds: ['older'] });
  });
  it.each(['', 'M9/pre', 'M4', 'M4/scenario/Nope', '../x'])('an unknown key %j finds nothing', (key) => {
    expect(findStep(M4, config, key)).toBeUndefined();
  });
});
