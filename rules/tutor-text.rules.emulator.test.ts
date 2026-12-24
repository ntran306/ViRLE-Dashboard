// Emulator tests for virleTutor/<runId>/<rowKey>/<nKey>: one write-once record per tutor question, with its text.
// Field list: Unity VIRLE_FINAL_DATA_PLAN.md §11. Headset writes are raw unauthenticated REST PUTs. Made-up data only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT = 'demo-virle';
const read = (f: string) => readFileSync(resolve(import.meta.dirname, f), 'utf8').replace(/\r\n/g, '\n');
const RULES = read('../database.rules.json');
const RUN = '20261223T080000Z_77aa';
const ROW = `${RUN}_04`;
const REQ = '0123456789abcdef0123456789abcdef';
const x = (n: number) => 'x'.repeat(n);

type Obj = Record<string, unknown>;
/** An answered question with every field. */
const full = (over: Obj = {}): Obj => ({
  n: 1, runId: RUN, requestId: REQ, group: 'module2_m2_sensor_lab', module: 'M2', scene: 'M2 - SensorLab', activityId: 'sensor_lab', sceneAttempt: 1,
  headsetMs: 1798000000000, serverMs: { '.sv': 'timestamp' }, build: '1.0.0+20261223.abc1234', mode: 'voice', concept: 'imu', trigger: 'question',
  status: 'ok', endedBy: 'finished', latencyMs: 4200, citations: 1, questionText: 'Where does the sensor go?', answerText: 'On the lower back.',
  followUpText: 'Why there?', sources: { c1: { label: 'C1', sourceId: 'M2-001', title: 'Guide', location: 'p. 3', url: 'https://example.org/a' } },
  provider: 'example', model: 'example-1', schemaVersion: 3, ...over,
});
const without = (o: Obj, ...keys: string[]): Obj => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
/** The same record without anything learners or the tutor said: what a study run writes for now. */
const noText = (over: Obj = {}): Obj => ({ ...without(full(), 'questionText', 'answerText', 'followUpText'), ...over });
/** A question that got no answer. Its text is left out: the laptop may never have screened it. */
const failed = (over: Obj = {}): Obj => ({ ...without(full(), 'questionText', 'answerText', 'followUpText', 'sources', 'provider', 'model'), status: 'error', endedBy: 'error', citations: 0, errorCode: 'network', ...over });

let env: RulesTestEnvironment, rest: string;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, database: { rules: RULES } });
  const host = env.emulators.database;
  if (!host) throw new Error('database emulator not running (use npm run test:rules)');
  rest = `http://${host.host}:${host.port}`;
});
afterAll(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref().set({ dashboardReaders: { 'jane@example,com': true }, dashboardViewers: { 'ada@example,com': true }, dashboardAdmins: { 'ops@example,com': true } });
  });
});

async function send(method: string, path: string, body?: unknown): Promise<boolean> {
  const res = await fetch(`${rest}/${path}.json?ns=${PROJECT}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  await res.text();
  return res.status === 200;
}
const put = (body: Obj, nKey = String(body.n).padStart(3, '0'), row = ROW, run = RUN) => send('PUT', `virleTutor/${run}/${row}/${nKey}`, body);
const as = (email: string, verified = true) => env.authenticatedContext(email, { email, email_verified: verified }).database();

describe('T1. records the headset writes', () => {
  it.each<[string, Obj]>([
    ['answered, every field', full()],
    ['answered, without text (a study run)', noText()],
    ['skipped by the learner: saved as "other" here, as "skipped" in the event', full({ endedBy: 'other' })],
    ['declined, with the question', failed({ status: 'insufficient_evidence', endedBy: 'finished', errorCode: 'insufficient_evidence', questionText: 'Why?' })],
    ['private input', failed({ status: 'private_input', endedBy: 'finished', errorCode: 'private_input' })],
    ['error', failed()],
    ['busy', failed({ status: 'busy', errorCode: 'busy' })],
    ['cancelled after sending', without(failed({ status: 'other', endedBy: 'cancelled' }), 'errorCode', 'latencyMs')],
    ['timeout', failed({ status: 'timeout', endedBy: 'timeout', errorCode: 'client_timeout' })],
    ['help button', without(full({ mode: 'help', trigger: 'help' }), 'questionText')],
    ['"show me where": answered on the laptop, so no model and no sources', { ...without(full({ provider: 'local', answerText: "Look for the gold marker. That's the EEG headset.", citations: 0 }), 'model', 'sources', 'followUpText') }],
    ['"show me where" without text (a study run)', { ...without(noText({ provider: 'local', citations: 0 }), 'model', 'sources') }],
    ['never sent: no request id and no text', without(failed({ status: 'other', endedBy: 'cancelled' }), 'requestId', 'errorCode', 'latencyMs')],
    ['the longest text and 8 sources', full({
      questionText: x(600), answerText: x(1600), followUpText: x(240), citations: 8,
      sources: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`c${i}`, { label: x(20), sourceId: x(80), title: x(300), location: x(300), url: x(1000) }])),
    })],
  ])('%s', async (_name, body) => { expect(await put(body)).toBe(true); });

  it('n up to 999, and the same n in another scene visit', async () => {
    expect(await put(full({ n: 42 }))).toBe(true);
    expect(await put(full({ n: 999 }))).toBe(true);
    expect(await put(full({ n: 42, sceneAttempt: 0 }), '042', `${RUN}_05`)).toBe(true);
  });
});

describe('T2. write-once, and only at its own path', () => {
  it('a resend, a change, a delete and a partial write are all refused', async () => {
    expect(await put(full())).toBe(true);
    expect(await put(full())).toBe(false);
    expect(await put(full({ answerText: 'changed' }))).toBe(false);
    for (const path of ['001', '001/answerText', '']) expect(await send('DELETE', `virleTutor/${RUN}/${ROW}/${path}`.replace(/\/$/, ''))).toBe(false);
    expect(await send('PATCH', `virleTutor/${RUN}/${ROW}/001`, { answerText: 'changed' })).toBe(false);
  });
  it('a whole scene, run or node cannot be written at once', async () => {
    expect(await send('PUT', `virleTutor/${RUN}/${ROW}`, { '001': full() })).toBe(false);
    expect(await send('PUT', 'virleTutor', { [RUN]: { [ROW]: { '001': full() } } })).toBe(false);
  });
  it('the keys must match the record', async () => {
    expect(await put(full(), '002')).toBe(false);
    expect(await put(full(), '1')).toBe(false);
    expect(await put(full(), '001', '20261223T080000Z_9999_04')).toBe(false);
    expect(await put(full(), '001', `${RUN}_04`.replace('77aa', '0000'), RUN)).toBe(false);
    expect(await put(full({ runId: 'other' }))).toBe(false);
  });
});

describe('T3. text only where it is allowed', () => {
  it.each<[string, Obj]>([
    ['question text of the help button', full({ mode: 'help' })],
    ['question text with an unknown mode', full({ mode: 'other' })],
    ...['private_input', 'busy', 'error', 'timeout', 'other'].map((status): [string, Obj] => [`question text with status ${status}`, failed({ status, questionText: 'Why?' })]),
    ['question text that was never sent', without(full(), 'requestId')],
    ['an answer without status ok', failed({ answerText: 'no' })],
    ['a follow-up without status ok', failed({ followUpText: 'no' })],
    ['sources without status ok', failed({ sources: { c1: { label: 'C1' } } })],
    ['question of 601 characters', full({ questionText: x(601) })],
    ['answer of 1601 characters', full({ answerText: x(1601) })],
    ['follow-up of 241 characters', full({ followUpText: x(241) })],
  ])('refuses %s', async (_name, body) => { expect(await put(body)).toBe(false); });
});

describe('T3b. text length is counted in UTF-16 units, as the headset counts it', () => {
  // [name, one character, its UTF-16 units]. UTF-8 bytes and code points would give other limits.
  const CHARS: [string, string, number][] = [['é (one unit, two bytes)', '\u00e9', 1], ['e + combining accent', 'e\u0301', 2], ['漢 (three bytes)', '\u6f22', 1], ['emoji', '\u{1F600}', 2]];
  it.each(CHARS)('%s', async (_name, ch, units) => {
    let n = 0;
    for (const [key, max] of [['questionText', 600], ['answerText', 1600], ['followUpText', 240]] as const) {
      const atLimit = ch.repeat(max / units);
      expect(atLimit.length).toBe(max);
      expect([key, max, await put(full({ n: ++n, [key]: atLimit }))]).toEqual([key, max, true]);
      expect([key, max + 1, await put(full({ n: ++n, [key]: `${atLimit}x` }))]).toEqual([key, max + 1, false]);
    }
  });
  it('source fields too', async () => {
    for (const [i, [key, max]] of ([['label', 20], ['sourceId', 80], ['title', 300], ['location', 300], ['url', 1000]] as const).entries()) {
      const at = '\u{1F600}'.repeat(max / 2);
      expect([key, await put(full({ n: 2 * i + 1, sources: { c1: { [key]: at } } }))]).toEqual([key, true]);
      expect([key, await put(full({ n: 2 * i + 2, sources: { c1: { [key]: `${at}x` } } }))]).toEqual([key, false]);
    }
  });
});

describe('T4. malformed records are refused', () => {
  it.each<[string, Obj]>([
    ['a participant ID', full({ participantId: '104521' })],
    ['a rating', full({ helpful: 'yes' })],
    ['an unknown status', full({ status: 'great' })],
    ['an unknown ending', full({ endedBy: 'bored' })],
    ['a wrong request id', full({ requestId: 'ABC' })],
    ['an error code beside ok', full({ errorCode: 'network' })],
    ['a sentence as error code', failed({ errorCode: 'could not connect' })],
    ['schemaVersion 2', full({ schemaVersion: 2 })],
    ['n = 0', full({ n: 0 })],
    ['n = 1000', full({ n: 1000 })],
    ['a headset clock as server time', full({ serverMs: 1798000000000 })],
    ['a ninth source', full({ sources: { c9: { label: 'C9' } } })],
    ['sources as a list', full({ sources: [{ label: 'C1' }] })],
    ['an extra source field', full({ sources: { c1: { label: 'C1', quote: 'text' } } })],
    ...['n', 'runId', 'group', 'module', 'scene', 'headsetMs', 'serverMs', 'build', 'mode', 'status', 'endedBy', 'schemaVersion'].map((k): [string, Obj] => [`no ${k}`, without(full(), k)]),
  ])('refuses %s', async (_name, body) => { expect(await put(body, '001')).toBe(false); });
});

describe('T5. only dashboard readers can read it', () => {
  const at = `virleTutor/${RUN}`;
  it('a reader can; a viewer, an admin who is not a reader, an unverified reader, a stranger and the headset cannot', async () => {
    expect(await put(full())).toBe(true);
    await assertSucceeds(as('jane@example.com').ref(at).once('value'));
    for (const d of [as('ada@example.com'), as('ops@example.com'), as('mallory@example.com'), as('jane@example.com', false), env.unauthenticatedContext().database()]) {
      await assertFails(d.ref(at).once('value'));
      await assertFails(d.ref(`${at}/${ROW}/001/answerText`).once('value'));
    }
  });
});

describe('T6. tutor events of the next builds pass the event rules as they are', () => {
  const putEvent = (seq: number, event: string, data: Obj) => send('PUT', `virleEvents/${RUN}/${String(seq).padStart(6, '0')}`, {
    event, seq, runId: RUN, schemaVersion: 3, module: 'M2', scene: 'M2 - SensorLab', headsetMs: 1798000000000, serverMs: { '.sv': 'timestamp' }, data,
  });
  const question: Obj = { n: 1, mode: 'voice', concept: 'imu', trigger: 'question', status: 'ok', citations: 1, heldMs: 900, voiceWaitMs: 0, spokenMs: 800, endedBy: 'finished', latencyMs: 4200, requestId: REQ };
  const usage: Obj = { model: 'gemini-3.5-flash-lite', calls: 2, tokIn: 4600, tokOut: 300, tokCached: 0 };
  it('token counts and the model, up to the headset limits', async () => {
    expect(await putEvent(1, 'tutor_question', { ...question, ...usage })).toBe(true);
    expect(await putEvent(2, 'tutor_question', { ...question, ...usage, model: x(64), tokIn: 1_000_000, tokOut: 1_000_000, tokCached: 1_000_000 })).toBe(true);
    expect(await putEvent(3, 'tutor_question', question)).toBe(true);
  });
  it('a skipped answer and a 1 to 7 confidence rating', async () => {
    expect(await putEvent(1, 'tutor_question', { ...question, endedBy: 'skipped' })).toBe(true);
    for (const value of [1, 7]) expect(await putEvent(1 + value, 'tutor_rating', { n: 1, item: 'confidence', value })).toBe(true);
  });
  it('the text record refuses the token counts and "skipped": they go in the event only', async () => {
    for (const key of Object.keys(usage).filter((k) => k !== 'model')) expect([key, await put(full({ [key]: 1 }))]).toEqual([key, false]);
    expect(await put(full({ endedBy: 'skipped' }))).toBe(false);
  });
});

describe('T7. the events of "explain it more simply" and "show me where"', () => {
  const event = (name: string, data: Obj) => send('PUT', `virleEvents/${RUN}/000001`, { event: name, seq: 1, runId: RUN, schemaVersion: 3, headsetMs: 1798000000000, build: '1.0.0+20261224.def5678', data });
  it('tutor_question with answerKind and shown is accepted', async () => {
    expect(await event('tutor_question', { n: 1, mode: 'voice', trigger: 'question', status: 'ok', endedBy: 'finished', citations: 0, answerKind: 'locate', shown: 'a'.repeat(40) })).toBe(true);
  });
  it.each(['elia', 'card'])('the introduction, as tutor_link with intro "%s", is accepted', async (intro) => {
    expect(await event('tutor_link', { available: true, intro })).toBe(true);
  });
  it('a new event name is refused: that is why the introduction is part of tutor_link', async () => {
    expect(await event('tutor_intro', { via: 'elia' })).toBe(false);
  });
  it('the record itself refuses the two fields: they belong in the event only', async () => {
    expect(await put(full({ answerKind: 'simpler' }))).toBe(false);
    expect(await put(full({ shown: 'eeg_headset' }))).toBe(false);
  });
});
