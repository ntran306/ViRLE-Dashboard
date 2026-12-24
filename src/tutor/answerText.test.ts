// Answer text (PLAN §16.3): asked for only with the laptop's key and only while the list is open, held in memory only,
// and out of every file the dashboard makes.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tutorFixture } from '../../scripts/make-tutor-fixture.ts';
import { createLabApi, type LabResult } from '../data/labApi.ts';
import { tableCsv } from '../export/tableCsv.ts';
import { parseEvents, parseTutor } from '../model/index.ts';
import { ROOT } from '../test/fixtures.ts';
import { ANSWERS_POLL_MS, createAnswersPoller } from './answersPoller.ts';
import { QUESTION_CSV } from './questionCsv.ts';
import type { KeyState } from './tutorKey.ts';

const KEY = '0123456789abcdef0123456789abcdef';
const ID = 'a'.repeat(32);
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function setup(key: string | null = KEY) {
  const world = { reply: { kind: 'ok', value: new Map([[ID, 'bend your knees']]) } as LabResult<Map<string, string>>, visible: true, asked: [] as string[][] };
  let state: KeyState = { key, refused: false };
  const listeners = new Set<() => void>();
  const setKey = (next: string | null, refused = false) => { state = { key: next, refused }; for (const l of listeners) l(); };
  const poller = createAnswersPoller({
    keys: { get: () => state, subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; }, refuse: () => setKey(null, true) },
    api: () => ({ answers: (ids) => { world.asked.push([...ids]); return Promise.resolve(world.reply); } }),
    visible: () => world.visible,
  });
  return { poller, world, setKey };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('answersPoller', () => {
  it('without a key: no request at all, not even with the real client', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const poller = createAnswersPoller({ keys: { get: () => ({ key: null, refused: false }), subscribe: () => () => {}, refuse: () => {} }, api: (k) => createLabApi(k), visible: () => true });
    poller.start();
    poller.setIds([ID]);
    await tick(60_000);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(poller.get().state).toBe('no_key');
  });

  it('asks at once, then every 5 s while open, and forgets the text when it closes', async () => {
    const { poller, world } = setup();
    poller.start();
    poller.setIds([ID]);
    await tick();
    expect(poller.get()).toEqual({ state: 'ready', text: new Map([[ID, 'bend your knees']]) });
    await tick(ANSWERS_POLL_MS * 2);
    expect(world.asked).toEqual([[ID], [ID], [ID]]);
    poller.stop();
    expect(poller.get().text.size).toBe(0);
    await tick(60_000);
    expect(world.asked).toHaveLength(3);
  });

  it('asks nothing when no question has an id, or while the tab is hidden', async () => {
    const { poller, world } = setup();
    poller.start();
    await tick(20_000);
    expect(world.asked).toHaveLength(0);
    world.visible = false;
    poller.setIds([ID]);
    await tick(20_000);
    expect(world.asked).toHaveLength(0);
    world.visible = true;
    await tick(ANSWERS_POLL_MS);
    expect(world.asked).toHaveLength(1);
  });

  it('a refused key takes the text away; a new key starts again', async () => {
    const { poller, world, setKey } = setup();
    poller.start();
    poller.setIds([ID]);
    await tick();
    world.reply = { kind: 'forbidden' };
    await tick(ANSWERS_POLL_MS);
    expect(poller.get()).toEqual({ state: 'no_key', text: new Map() });
    const asked = world.asked.length;
    await tick(60_000);
    expect(world.asked).toHaveLength(asked);
    world.reply = { kind: 'ok', value: new Map() };
    setKey('f'.repeat(32));
    await tick();
    expect(poller.get().state).toBe('ready');
  });

  it('tells "not answering" from "keeps no answers", and recovers', async () => {
    const { poller, world } = setup();
    world.reply = { kind: 'unreachable' };
    poller.start();
    poller.setIds([ID]);
    await tick();
    expect(poller.get().state).toBe('unreachable');
    world.reply = { kind: 'refused', code: 'not_found' };
    await tick(ANSWERS_POLL_MS);
    expect(poller.get().state).toBe('off');
    world.reply = { kind: 'ok', value: new Map() };
    await tick(ANSWERS_POLL_MS);
    expect(poller.get().state).toBe('ready');
  });
});

describe('answer text stays on the screen', () => {
  const sources = readdirSync(`${ROOT}src`, { recursive: true, encoding: 'utf8' }).map((f) => `src/${f.replaceAll('\\', '/')}`).filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f));
  // Each file is read once, here and not inside a test: on a busy computer three passes took longer than a test may.
  const texts = new Map(sources.map((f) => [f, readFileSync(ROOT + f, 'utf8')]));
  const code = (f: string) => texts.get(f) ?? readFileSync(ROOT + f, 'utf8');

  it('only the question list gets it, and only the laptop download gets the laptop CSV', () => {
    expect(sources.filter((f) => /useAnswers\(|answersPoller/.test(code(f))).sort()).toEqual(['src/tutor/QuestionList.tsx', 'src/tutor/useAnswers.ts']);
    expect(sources.filter((f) => /\.answersCsv\(/.test(code(f)))).toEqual(['src/tutor/AnswersCsv.tsx']);
    expect(sources.filter((f) => /\.answers\(/.test(code(f)))).toEqual(['src/tutor/answersPoller.ts']);
  });

  it('the files that hold it store, log and upload nothing', () => {
    for (const f of ['src/tutor/QuestionList.tsx', 'src/tutor/answersPoller.ts', 'src/tutor/useAnswers.ts', 'src/tutor/AnswersCsv.tsx']) {
      expect(code(f), f).not.toMatch(/localStorage|sessionStorage|indexedDB|console\.|firebase|clipboard/i);
    }
    // The list's CSV is built from the questions alone.
    expect([...code('src/tutor/QuestionList.tsx').matchAll(/csv=\{([^\n]*)\} \/>/g)].map((m) => m[1])).toEqual(['() => tableCsv(QUESTION_CSV, questions)']);
  });

  it('text a headset might send by mistake never reaches the question CSV', () => {
    const run = Object.entries(tutorFixture(Date.UTC(2026, 11, 22)).virleEvents).find(([id]) => id.endsWith('tu0a'))!;
    const raw = structuredClone(run[1]) as Record<string, { data: Record<string, unknown> }>;
    for (const e of Object.values(raw)) Object.assign(e.data, { answer: 'SECRET', question: 'SECRET', text: 'SECRET' });
    const csv = tableCsv(QUESTION_CSV, parseTutor(run[0], parseEvents(raw)).questions, 'v');
    expect(csv.split('\r\n')[0]).toBe('runId,n,endedUtc,module,scene,mode,concept,trigger,reason,answer_kind,shown,status,endedBy,citations,latencyMs,heldMs,voiceWaitMs,spokenMs,helpful,clear,confidence,model,model_calls,tokens_in,tokens_out,tokens_cached,cost_state,cost_usd_est,price_checked,request_id,app_build,dashboard_version');
    expect(csv).toContain('reba_trunk');
    expect(csv).not.toContain('SECRET');
  });
});
