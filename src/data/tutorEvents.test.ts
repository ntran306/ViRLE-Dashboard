import { describe, expect, it, vi } from 'vitest';
import { tutorFixture } from '../../scripts/make-tutor-fixture.ts';
import { defaultConfig, normalize, parseEvents } from '../model/index.ts';
import { createTutorEvents, TUTOR_CONCURRENCY, type TutorRun } from './tutorEvents.ts';

const NOW = Date.UTC(2026, 11, 22, 15, 0);
const settle = () => new Promise((done) => setTimeout(done, 0));
const run = (runId: string, over: Partial<TutorRun> = {}): TutorRun => ({ runId, schemaVersion: 3, llmAssistant: true, endedMs: NOW - 1000, eventCount: 10, ...over });
const live = (runId: string, over: Partial<TutorRun> = {}) => run(runId, { endedMs: undefined, lastHeartbeatMs: NOW - 1000, ...over });
const question = { 1: { event: 'tutor_question', data: { n: 1, status: 'ok' } } };

function setup(load: (id: string) => Promise<unknown> = () => Promise.resolve(question)) {
  const spy = vi.fn(load);
  return { spy, store: createTutorEvents({ load: spy, now: () => NOW }), reads: () => spy.mock.calls.map(([id]) => id) };
}

describe('tutorEvents', () => {
  it('reads only schemaVersion 3 runs with the assistant on, and an ended run once', async () => {
    const { store, reads } = setup();
    const runs = [run('a'), run('b', { llmAssistant: false }), run('c', { llmAssistant: undefined }), run('d', { schemaVersion: 2 })];
    store.want(runs);
    await settle();
    store.want(runs);
    store.want(runs, true);
    await settle();
    expect(reads()).toEqual(['a']);
    expect(store.get().runs.get('a')?.questions).toHaveLength(1);
  });

  it('notices the flag turning on during a run', async () => {
    const { store, reads } = setup();
    store.want([live('a', { llmAssistant: false })]);
    store.want([live('a')]);
    await settle();
    expect(reads()).toEqual(['a']);
  });

  it('reads a live run again on each refresh, not on every row update, and once more when it ends', async () => {
    const { store, spy } = setup();
    store.want([live('a')]);
    await settle();
    store.want([live('a', { eventCount: 20 })]);
    await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    store.want([live('a', { eventCount: 20 })], true);
    await settle();
    expect(spy).toHaveBeenCalledTimes(2);
    store.want([run('a')]);
    await settle();
    store.want([run('a')], true);
    await settle();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('reads an ended run again when late events arrive (the headset was offline)', async () => {
    const { store, spy } = setup();
    store.want([run('a')]);
    await settle();
    store.want([run('a', { eventCount: 30 })]);
    await settle();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('never has more than 6 reads open, and drops what is no longer wanted', async () => {
    const open: (() => void)[] = [];
    const { store, spy } = setup(() => new Promise((done) => open.push(() => done(question))));
    store.want(Array.from({ length: 20 }, (_, i) => run(`r${i}`)));
    expect(spy).toHaveBeenCalledTimes(TUTOR_CONCURRENCY);
    open.shift()!();
    await settle();
    expect(spy).toHaveBeenCalledTimes(TUTOR_CONCURRENCY + 1);
    store.want([]);
    for (const done of open) done();
    await settle();
    expect(spy).toHaveBeenCalledTimes(TUTOR_CONCURRENCY + 1);
  });

  it('keeps a failed read as an error and tries again on refresh only', async () => {
    let fail = true;
    const { store, spy } = setup(() => (fail ? Promise.reject(new Error('Permission denied')) : Promise.resolve(question)));
    store.want([run('a')]);
    await settle();
    expect(store.get().errors.get('a')).toBe('Permission denied');
    store.want([run('a')]);
    await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    fail = false;
    store.want([run('a')], true);
    await settle();
    expect(store.get().errors.size).toBe(0);
    expect(store.get().runs.has('a')).toBe(true);
  });

  it('keeps tutor events another page read, for the data checks', () => {
    const { store } = setup();
    store.seen('x', parseEvents({ 1: { event: 'heartbeat' } }));
    store.seen('y', parseEvents(question));
    expect([...store.get().runs.keys()]).toEqual(['y']);
  });

  it('reads 100 runs well under 3 s', async () => {
    const f = tutorFixture(NOW, 100);
    const sessions = normalize(f.virle, defaultConfig, NOW).sessions;
    const { store } = setup((id) => Promise.resolve(f.virleEvents[id]));
    const t = performance.now();
    store.want(sessions);
    while (store.get().runs.size < 104) await settle();
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
