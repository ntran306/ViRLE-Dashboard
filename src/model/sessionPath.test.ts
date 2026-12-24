// Session path and retries. Made-up rows only.
import { describe, expect, it } from 'vitest';
import { rawAnswer, rawVirle, type RowIn, type RunIn } from '../test/fixtures.ts';
import { defaultConfig as config, parseConfig } from './config.ts';
import { normalize } from './normalize.ts';
import { choicesOf, choicesText, pathOf, personRuns, repeatsOf, sessionPath, type SceneTry, type SessionPath } from './sessionPath.ts';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 21, 10, 0);
const row = (seq: number, module: string, scene: string, over: Partial<RowIn> = {}): RowIn =>
  ({ seq, module, scene, startedAtMs: T0 + seq * MIN, endedAtMs: T0 + seq * MIN + 30_000, ...over });
const sessions = (runs: RunIn[], now = T0 + 6 * 60 * MIN) => normalize(rawVirle(...runs), config, now).sessions;
const path = (rows: RowIn[], extra: Record<string, unknown> = { schemaVersion: 3 }, now?: number): SessionPath =>
  sessionPath(sessions([{ runId: 'r1', startedAtMs: T0, lastActivityAtMs: T0 + rows.length * MIN, status: 'in_progress', extra, rows }], now)[0], config);
const step = (p: SessionPath, module: string, id: string) => p.steps.find((s) => s.module === module && s.def.id === id)!;
const triesOf = (p: SessionPath): SceneTry[] => p.steps.flatMap((s) => s.options.flatMap((o) => o.tries)).sort((a, b) => a.seq - b.seq);
const quit = (endReason: string) => ({ status: 'quit_early', extra: { endReason } });

describe('steps in modules.json', () => {
  it('cover every scene of every module exactly once', () => {
    for (const m of config.modules) expect(m.steps?.flatMap((s) => s.scenes), m.id).toEqual(m.scenes);
    expect(config.modules.at(-1)?.legacy?.steps?.flatMap((s) => s.scenes)).toEqual(['SocialIssues', 'EthicalIssues']);
  });
  it('a module without steps gets one per scene; malformed steps are dropped', () => {
    const c = parseConfig({ modules: [{ id: 'M0', scenes: ['Introduction'], steps: [{ id: 'x', label: 'X', kind: 'nope', scenes: ['Introduction'] }] }] });
    expect(c.modules[0].steps).toBeUndefined();
    const s = sessions([{ runId: 'r1', startedAtMs: T0, rows: [row(1, 'M0', 'Introduction')] }])[0];
    expect(sessionPath(s, c).steps.map((x) => [x.def.label, x.state])).toEqual([['Introduction', 'done']]);
  });
});

describe('tries', () => {
  it('how each visit was opened', () => {
    const p = path([
      row(1, 'M0', 'Introduction', { entry: 'first_scene' }),
      row(2, 'M1', 'Masonry Pre-Test', { entry: 'resume' }),
      row(3, 'M1', 'Masonry Pre-Test', { sceneAttempt: 2 }),
      row(4, 'M1', 'Masonry Pre-Test', { sceneAttempt: 3, entry: 'replay' }),
      row(5, 'M1', 'M1 - Start', { entry: 'menu_play' }),
      row(6, 'M1', 'Masonry', { entry: 'debug_jump' }),
    ]);
    expect(triesOf(p).map((t) => t.opened)).toEqual(['next_step', 'continued', 'reload', 'replay', 'module_menu', 'scenes_list']);
    expect([p.repeats, p.jumps]).toEqual([2, 1]);
  });

  it('how each visit ended', () => {
    const p = path([
      row(1, 'M0', 'Introduction'),
      row(2, 'M1', 'Masonry Pre-Test', quit('left_scene')),
      row(3, 'M1', 'M1 - Start', { ...quit('left_scene'), entry: 'debug_jump' }),
      row(4, 'M1', 'Masonry', { status: 'in_progress', endedAtMs: undefined }),
      row(5, 'M1', 'Drywall', quit('new_participant')),
      row(6, 'M1', 'Carpentry', quit('app_closed')),
    ]);
    expect(triesOf(p).map((t) => t.outcome)).toEqual(['finished', 'left_menu', 'left', 'crash', 'session_ended', 'app_closed']);
  });

  it.each(['headset_off', 'crash'])('an app_closed scene in a run that ended with %s says so', (endReason) => {
    const p = path([row(1, 'M0', 'Introduction', quit('app_closed'))], { schemaVersion: 3, endReason });
    expect(triesOf(p)[0].outcome).toBe(endReason);
  });

  it('only the last open visit of a live session is running', () => {
    const open = { status: 'in_progress', endedAtMs: undefined };
    const rows = [row(1, 'M0', 'Introduction', open), row(2, 'M1', 'Masonry Pre-Test', { ...open, lastActivityAtMs: T0 + 3 * MIN })];
    const live = path(rows, { schemaVersion: 3 }, T0 + 4 * MIN);
    expect(triesOf(live).map((t) => t.outcome)).toEqual(['crash', 'running']);
    expect(step(live, 'M1', 'pre').state).toBe('running');
    expect(triesOf(path(rows)).map((t) => t.outcome)).toEqual(['crash', 'crash']);
  });

  it('a repeat is "played again" after a finished try, else "went back"', () => {
    const p = path([
      row(1, 'M4', 'SocialIssues', quit('left_scene')),
      row(2, 'M4', 'SocialIssues', { sceneAttempt: 2, entry: 'replay' }),
      row(3, 'M4', 'SocialIssues', { sceneAttempt: 3, entry: 'replay' }),
    ]);
    expect(triesOf(p).map((t) => t.repeat)).toEqual(['first', 'went_back', 'played_again']);
    expect(triesOf(p)[0]).toMatchObject({ empty: true, outcome: 'left_menu', durationSec: 30, taskErrors: null });
  });

  it('tasks: done, and mistakes only where the scene counts them', () => {
    const task = (order: number, success: boolean, extra = {}) => ({ durationSec: 5, success, attempts: 1, order, tSec: order, ...extra });
    const p = path([
      row(1, 'M2', 'M2 - SensorLab', { tasks: { a: task(1, true), b: task(2, false) } }),
      row(2, 'M2', 'M2 - Sensor Placing', { tasks: { a: task(1, true, { errors: 2 }), b: task(2, true, { errors: 1 }) } }),
    ]);
    expect(triesOf(p).map((t) => [t.tasksDone, t.taskErrors])).toEqual([[1, null], [2, 3]]);
  });
});

describe('answers', () => {
  const pre = (answers: Record<string, unknown>, metrics?: Record<string, unknown>, over: Partial<RowIn> = {}) =>
    row(1, 'M1', 'Masonry Pre-Test', { answers, ...(metrics ? { metrics } : {}), ...over });

  it('reads tries/<n> even when the numbers start at 3 or come as an array', () => {
    for (const tries of [{ 3: { choice: 'a', correct: false }, 4: { choice: 'b', correct: true } }, [null, null, null, { choice: 'a', correct: false }, { choice: 'b', correct: true }]]) {
      const p = path([pre({ q1: rawAnswer('pre', 'a', false, 1, { attempts: 2, finalChoice: 'b', attempt: 3, tries }) })]);
      expect(triesOf(p)[0]).toMatchObject({ right: 0, graded: 1, questionsRetried: 1, wrongTries: 1 });
      expect(triesOf(p)[0].answers[0].picks.map((x) => x.choice)).toEqual(['a', 'b']);
      expect(step(p, 'M1', 'pre').marks.map((m) => m.result)).toEqual(['later']);
    }
  });

  it('falls back to the older _attempt<N> copies, with their text', () => {
    const p = path([pre(
      { q1: rawAnswer('pre', 'a', false, 1, { attempts: 2, finalChoice: 'b', choiceText: 'Shoulder' }) },
      { q1_attempt1: { choice: 'a', choiceText: 'Shoulder', correct: false }, q1_attempt2: { choice: 'b', choiceText: 'Back', correct: true } },
    )], {});
    expect(triesOf(p)[0].answers[0]).toMatchObject({ complete: true, picks: [{ text: 'Shoulder', correct: false }, { text: 'Back', correct: true }] });
  });

  it('a retried answer without either says the detail is missing and never guesses', () => {
    const p = path([pre({ q1: rawAnswer('pre', 'a', false, 1, { attempts: 3, finalChoice: 'b' }), q2: rawAnswer('pre', 'c', true, 2) })], {});
    expect(triesOf(p)[0]).toMatchObject({ right: 1, graded: 2, questionsRetried: 1, wrongTries: null });
    expect(triesOf(p)[0].answers[0]).toMatchObject({ complete: false, picks: [{ choice: 'a', correct: false }, { choice: 'b', correct: null }] });
    expect(step(p, 'M1', 'pre').marks.map((m) => m.result)).toEqual(['wrong', 'first']);
  });

  it('marks join the tries of a scene: wrong at first, right on the second visit', () => {
    const p = path([pre({ q1: rawAnswer('pre', 'a', false) }), row(2, 'M1', 'Masonry Pre-Test', { sceneAttempt: 2, answers: { q1: rawAnswer('pre', 'b', true) } })]);
    expect(step(p, 'M1', 'pre').marks.map((m) => m.result)).toEqual(['later']);
  });
});

describe('step states', () => {
  it('a question step is done only when all its questions are', () => {
    const q = (n: number) => row(n, 'M2', `M2 - PreQuestion${n}`);
    expect(step(path([q(1), q(2)]), 'M2', 'pre').state).toBe('left');
    expect(step(path([q(1), q(2), q(3)]), 'M2', 'pre').state).toBe('done');
  });

  it('older runs: scenes that wrote no rows are "not recorded" only where the session got that far', () => {
    const states = (rows: RowIn[], extra = {}) => path(rows, extra).steps.filter((s) => s.module === 'M2').map((s) => s.state);
    const pre = [1, 2, 3].map((n) => row(n, 'M2', `M2 - PreQuestion${n}`));
    expect(states([row(1, 'M0', 'Introduction')])).toEqual(['not_visited', 'not_visited', 'not_visited', 'not_visited']);
    expect(states(pre.slice(0, 1))).toEqual(['left', 'not_visited', 'not_visited', 'not_visited']);
    expect(states(pre)).toEqual(['done', 'not_recorded', 'not_recorded', 'not_visited']);
    expect(states([row(1, 'M2', 'M2 - PostQuestion1')])).toEqual(['not_visited', 'not_recorded', 'not_recorded', 'left']);
    expect(states(pre, { schemaVersion: 3 })).toEqual(['done', 'not_visited', 'not_visited', 'not_visited']);
  });
});

describe('choices', () => {
  it('both M4 scenarios in one run, in the order taken', () => {
    const p = path([row(1, 'M4', 'M4 - PreQuestions'), row(2, 'M4', 'EthicalIssues'), row(3, 'M4', 'SocialIssues'), row(4, 'M4', 'M4 - PostQuestions')]);
    expect(p.steps.filter((s) => s.module === 'M4').map((s) => s.def.id)).toEqual(['pre', 'scenario', 'post']);
    expect(choicesOf(p)).toEqual({ m4: 'Ethical + Social' });
  });
  it('the older M4 has two fixed steps and no choice', () => {
    const p = path([row(1, 'M4', 'SocialIssues'), row(2, 'M4', 'EthicalIssues')], {});
    expect(p.steps.filter((s) => s.module === 'M4').map((s) => s.def.label)).toEqual(['Social', 'Ethical']);
    expect(choicesOf(p)).toEqual({});
  });
  it('finished options win; without one the visited ones read "not finished"', () => {
    const left = quit('left_scene');
    expect(choicesOf(path([row(1, 'M1', 'Drywall', left), row(2, 'M1', 'Laborers')])).m1).toBe('Laborers');
    expect(choicesOf(path([row(1, 'M1', 'Drywall', left), row(2, 'M1', 'Laborers', left)])).m1).toBe('Drywall + Laborers (not finished)');
  });
  it('shows the recorded pick only when that option was never visited', () => {
    const picked = { answers: { m4_branch: rawAnswer('in_module', 'social', null) } };
    const trade = (p: SessionPath) => step(p, 'M4', 'scenario').recordedPick;
    expect(trade(path([row(1, 'M4', 'M4 - PreQuestions', picked), row(2, 'M4', 'SocialIssues')]))).toBeUndefined();
    expect(trade(path([row(1, 'M4', 'M4 - PreQuestions', picked), row(2, 'M4', 'EthicalIssues', { entry: 'debug_jump' })]))).toBe('Social');
  });
  it('an M3 task left for the post-test counts as done, though the app only says it was left', () => {
    const left = quit('left_scene');
    const went = path([row(1, 'M3', 'M3 - Masonry', left), row(2, 'M3', 'M3 - PostQuestion1')]);
    expect(triesOf(went)[0].outcome).toBe('went_on');
    expect([step(went, 'M3', 'task').state, choicesOf(went).m3]).toEqual(['done', 'Masonry']);
    const notDone: RowIn[][] = [
      [row(1, 'M3', 'M3 - Masonry', left)],
      [row(1, 'M3', 'M3 - Masonry', left), row(2, 'M3', 'M3 - Activity Selection')],
      [row(1, 'M3', 'M3 - Masonry', left), row(2, 'M3', 'M3 - PostQuestion1', { entry: 'debug_jump' })],
      [row(1, 'M3', 'M3 - Masonry', quit('app_closed')), row(2, 'M3', 'M3 - PostQuestion1')],
      [row(1, 'M3', 'M3 - Masonry', left), row(2, 'M4', 'M4 - PreQuestions')],
    ];
    for (const rows of notDone) expect(choicesOf(path(rows)).m3).toBe('Masonry (not finished)');
    // Only record-only scenes: a trade left for the exoskeleton lab stays "left".
    expect(choicesOf(path([row(1, 'M1', 'Drywall', left), row(2, 'M1', 'M1 - ExoskeletonLearning')])).m1).toBe('Drywall (not finished)');
  });
  it('choices on one line, and repeats per module', () => {
    const p = path([
      row(1, 'M1', 'Drywall'), row(2, 'M1', 'Drywall', { sceneAttempt: 2, entry: 'replay' }), row(3, 'M3', 'M3 - Masonry'), row(4, 'M4', 'EthicalIssues'),
    ]);
    expect(choicesText(p)).toBe('M1 Drywall · M3 Masonry · M4 Ethical');
    expect(repeatsOf(p)).toEqual({ M1: { scenes: 1, questions: 0 }, M3: { scenes: 0, questions: 0 }, M4: { scenes: 0, questions: 0 } });
    expect(choicesText(path([row(1, 'M0', 'Introduction')]))).toBe('');
  });
  it('pathOf works a session out once', () => {
    const s = sessions([{ runId: 'r1', startedAtMs: T0, rows: [row(1, 'M1', 'Drywall')] }])[0];
    expect(pathOf(s, config)).toBe(pathOf(s, config));
    expect(pathOf(s, config)).toEqual(sessionPath(s, config));
  });
  it('M3 shows only the task on offer, and any other one that was visited', () => {
    const labels = (rows: RowIn[]) => step(path(rows), 'M3', 'task').options.map((o) => o.label);
    expect(labels([])).toEqual(['Masonry']);
    expect(labels([row(1, 'M3', 'M3 - Carpentry')])).toEqual(['Masonry', 'Carpentry']);
  });
});

describe('runs of one person', () => {
  const run = (runId: string, participantId: string, at: number, source?: string): RunIn => ({
    runId, participantId, startedAtMs: T0 + at, rows: [row(1, 'M0', 'Introduction', { startedAtMs: T0 + at })],
    extra: source ? { participantIdSource: source, schemaVersion: 3 } : {},
  });
  it('typed IDs join, oldest first; counted User numbers do not', () => {
    const all = sessions([run('b', '104521', MIN, 'typed'), run('a', '104521', 0, 'typed'), run('c', 'User12', 0), run('d', 'User12', MIN)]);
    expect(personRuns(all, '104521').map((s) => s.runId)).toEqual(['a', 'b']);
    expect(personRuns(all, 'User12')).toEqual([]);
  });
});
