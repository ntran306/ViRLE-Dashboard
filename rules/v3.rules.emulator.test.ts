// Emulator tests for the schemaVersion 3 rules (PLAN.md §15, §15.3; Unity VIRLE_FINAL_DATA_PLAN.md §2, §7, §10):
// the headset event log virleEvents/<runId>/<seq> (E), the participant index virleParticipants/<id>/runs/<runId> (P),
// the M4 question override publicConfig/m4Questions (Q), the console-managed admin list dashboardAdmins (A), and the
// two admin-only Settings-tool nodes dashboard/idBatches (B) and dashboard/m4QuestionsHistory (H). Headset writes are
// raw unauthenticated REST PUT / PATCH, as ViRLEDataService sends them. Run with `npm run test:rules`.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestContext, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  EVENT_KINDS, OLD_RUN, RUN_V3, STUDY_ID, TASK_ERROR_CODES, TS, eventBody, indexBody, seqKey, syntheticV3Writes,
} from './v3-headset-fixture';

const PROJECT = 'demo-virle';
const RULES = readFileSync(process.env.RULES_FILE ?? resolve(import.meta.dirname, '../database.rules.json'), 'utf8');

const READER = { uid: 'reader', email: 'jane.q.doe@example.com' };
const STRANGER = { uid: 'stranger', email: 'mallory@example.com' };
const VIEWER = { uid: 'viewer', email: 'Ada.Lovelace@Uni.edu' };
// On dashboardReaders AND dashboardAdmins (key nat,admin@uni,edu: lower-cased, every "." replaced).
const ADMIN = { uid: 'admin', email: 'Nat.Admin@Uni.edu' };
const ADMIN_KEY = 'nat,admin@uni,edu';
// On dashboardAdmins only (not a reader): may write the admin nodes, cannot read dashboard/.
const ADMIN_ONLY = { uid: 'admin2', email: 'ops@uni.edu' };
const ADMIN_ONLY_KEY = 'ops@uni,edu';

const RUN = '20261201T101500Z_ab12';
const SEEDED_EVENT_RUN = '20261220T120000Z_ee01';
const SEEDED_EVENT = eventBody(SEEDED_EVENT_RUN, 1, 'run_start', { entry: 'first_scene', devTrial: false }, null);
const SEEDED_INDEX = indexBody(SEEDED_EVENT_RUN, 1797000000000);
const pid = (tag: string) => `-O${tag}`.padEnd(20, '0');

let env: RulesTestEnvironment;
let rest: string;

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
    await ctx.database().ref().set({
      dashboardReaders: { 'jane,q,doe@example,com': true, [ADMIN_KEY]: true },
      dashboardViewers: { 'ada,lovelace@uni,edu': true },
      dashboardAdmins: { [ADMIN_KEY]: true, [ADMIN_ONLY_KEY]: true, 'revoked@uni,edu': false },
      virle: { runs: { [RUN]: { runId: RUN, participantId: '104521', status: 'in_progress', schemaVersion: 3 } } },
      virleEvents: { [SEEDED_EVENT_RUN]: { '000001': { ...SEEDED_EVENT, serverMs: 1797000000000 } } },
      virleParticipants: { [STUDY_ID]: { runs: { [SEEDED_EVENT_RUN]: SEEDED_INDEX } } },
    });
  });
});

const as = (u: { uid: string; email: string }, verified = true): RulesTestContext =>
  env.authenticatedContext(u.uid, { email: u.email, email_verified: verified });
const anon = (): RulesTestContext => env.unauthenticatedContext();
const db = (ctx: RulesTestContext) => ctx.database();

async function headset(method: 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<number> {
  const res = await fetch(`${rest}/${path}.json?ns=${PROJECT}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  await res.text();
  return res.status;
}

async function serverValue(path: string): Promise<unknown> {
  let v: unknown;
  await env.withSecurityRulesDisabled(async (ctx) => { v = (await ctx.database().ref(path).once('value')).val(); });
  return v;
}

const NEW_RUN = '20261222T080000Z_77aa';
const ev = (seq: number, event: string, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({ ...eventBody(NEW_RUN, seq, event, data, { module: 'M2', scene: 'M2 - SensorLab', row: `module2_m2_sensor_lab/${NEW_RUN}_02`, attempt: 1 }), ...extra });
const putEvent = (seq: number | string, body: unknown, runId = NEW_RUN) =>
  headset('PUT', `virleEvents/${runId}/${typeof seq === 'number' ? seqKey(seq) : seq}`, body);

// ---- E. virleEvents ------------------------------------------------------------------------------------------------

describe('E1. the headset PUTs every one of the 22 event kinds, unauthenticated', () => {
  it.each(EVENT_KINDS.map((e, i) => [e, i + 1] as const))('%s', async (event, seq) => {
    const data = event === 'task_error' ? { taskId: 'm3_masonry', code: 'dropped' } : { note: 'x' };
    expect(await putEvent(seq, ev(seq, event, data))).toBe(200);
    const stored = await serverValue(`virleEvents/${NEW_RUN}/${seqKey(seq)}`) as Record<string, unknown>;
    expect(stored.event).toBe(event);
    expect(typeof stored.serverMs).toBe('number'); // {".sv":"timestamp"} filled in
  });

  it('every task_error code is accepted', async () => {
    for (const [i, code] of TASK_ERROR_CODES.entries()) {
      expect(await putEvent(i + 1, ev(i + 1, 'task_error', { taskId: 't', code }))).toBe(200);
    }
  });

  it('a run-level event without module / scene / data (run_start before the first scene) is accepted', async () => {
    const body = eventBody(NEW_RUN, 1, 'app_quit', {}, null);
    expect(body).not.toHaveProperty('data');
    expect(await putEvent(1, body)).toBe(200);
  });

  it('the largest keys: seq 999999, seq 100000', async () => {
    expect(await putEvent(999999, ev(999999, 'heartbeat'))).toBe(200);
    expect(await putEvent(100000, ev(100000, 'heartbeat'))).toBe(200);
  });

  it('through the SDK, unauthenticated, and as a multi-path PATCH of new keys', async () => {
    await assertSucceeds(db(anon()).ref(`virleEvents/${NEW_RUN}/000001`).set(ev(1, 'run_start')));
    expect(await headset('PATCH', `virleEvents/${NEW_RUN}`, { '000002': ev(2, 'login'), '000003': ev(3, 'heartbeat') })).toBe(200);
  });

  it('a nested data child (tutor citations list) and an unknown scalar top-level field are accepted', async () => {
    expect(await putEvent(1, ev(1, 'tutor_question', { n: 1, citations: ['a', 'b'] }, { offline: true, queuedAtMs: 5 }))).toBe(200);
  });
});

describe('E2. events are write-once: a resend can never overwrite, delete or double-count', () => {
  const seeded = `virleEvents/${SEEDED_EVENT_RUN}/000001`;
  it('a second PUT of the same key (identical or changed body) is refused; the stored event is unchanged', async () => {
    const before = await serverValue(seeded);
    expect(await headset('PUT', seeded, SEEDED_EVENT)).toBe(401);
    expect(await headset('PUT', seeded, { ...SEEDED_EVENT, event: 'login' })).toBe(401);
    expect(await serverValue(seeded)).toEqual(before);
  });
  it('a PATCH of a child, a PATCH that adds a child, and DELETE are refused', async () => {
    expect(await headset('PATCH', seeded, { event: 'login' })).toBe(401);
    expect(await headset('PATCH', seeded, { extra: 1 })).toBe(401);
    expect(await headset('DELETE', seeded)).toBe(401);
    expect(await headset('DELETE', `virleEvents/${SEEDED_EVENT_RUN}`)).toBe(401);
    expect(await headset('PUT', `virleEvents/${SEEDED_EVENT_RUN}/000001/event`, 'login')).toBe(401);
  });
  it('a multi-path PATCH that includes an existing key is refused as a whole', async () => {
    expect(await headset('PATCH', `virleEvents/${SEEDED_EVENT_RUN}`, { '000001': SEEDED_EVENT, '000002': eventBody(SEEDED_EVENT_RUN, 2, 'login', { source: 'typed', resumed: false }, null) })).toBe(401);
    expect(await serverValue(`virleEvents/${SEEDED_EVENT_RUN}/000002`)).toBeNull();
  });
  it('a reader or admin cannot rewrite or delete an event either', async () => {
    await assertFails(db(as(READER)).ref(seeded).set(SEEDED_EVENT));
    await assertFails(db(as(ADMIN)).ref(seeded).remove());
    await assertFails(db(as(ADMIN)).ref('virleEvents').remove());
  });
  it('a whole run written in one PUT at virleEvents/<runId> is refused (no rule grants it)', async () => {
    expect(await headset('PUT', `virleEvents/${NEW_RUN}`, { '000001': ev(1, 'run_start') })).toBe(401);
  });
});

describe('E3. bad keys and key / body mismatches are refused', () => {
  it.each([
    ['5-digit key', '00001', ev(1, 'run_start')],
    ['7-digit key', '0000001', ev(1, 'run_start')],
    ['non-digit key', '00000a', ev(1, 'run_start')],
    ['push-id key', pid('evt'), ev(1, 'run_start')],
    ['seq does not match the key', '000002', ev(1, 'run_start')],
    ['seq 10 in key 000001', '000001', ev(10, 'run_start')],
    ['seq 0', '000000', ev(0, 'run_start')],
    ['seq as a string', '000001', { ...ev(1, 'run_start'), seq: '1' }],
    ['seq 1.5', '000001', { ...ev(1, 'run_start'), seq: 1.5 }],
    ['runId of another run', '000001', { ...ev(1, 'run_start'), runId: RUN }],
    ['runId missing', '000001', (({ runId: _r, ...b }) => b)(ev(1, 'run_start'))],
    ['seq missing', '000001', (({ seq: _s, ...b }) => b)(ev(1, 'run_start'))],
  ])('%s', async (_, key, body) => {
    expect(await putEvent(key, body)).toBe(401);
  });
});

describe('E4. the event name is a closed list of 22; schemaVersion must be 3', () => {
  it.each([
    ['unknown event', ev(1, 'teleport')],
    ['upper case', ev(1, 'RUN_START')],
    ['event missing', (({ event: _e, ...b }) => b)(ev(1, 'run_start'))],
    ['event not a string', { ...ev(1, 'run_start'), event: 7 }],
    ['schemaVersion 2', { ...ev(1, 'run_start'), schemaVersion: 2 }],
    ['schemaVersion "3"', { ...ev(1, 'run_start'), schemaVersion: '3' }],
    ['schemaVersion missing', (({ schemaVersion: _v, ...b }) => b)(ev(1, 'run_start'))],
  ])('%s', async (_, body) => {
    expect(await putEvent(1, body)).toBe(401);
  });
});

describe('E5. task_error needs data.code from the 5-code list', () => {
  it.each([
    ['unknown code', { taskId: 't', code: 'oops' }],
    ['code missing', { taskId: 't' }],
    ['code not a string', { taskId: 't', code: 1 }],
  ])('%s', async (_, data) => {
    expect(await putEvent(1, ev(1, 'task_error', data))).toBe(401);
  });
  it('data with no children at all (no code) is refused for task_error', async () => {
    expect(await putEvent(1, eventBody(NEW_RUN, 1, 'task_error', {}, null))).toBe(401);
  });
  it('another event may carry a free code string (≤ 40 characters)', async () => {
    expect(await putEvent(1, ev(1, 'tutor_hint', { code: 'anything' }))).toBe(200);
    expect(await putEvent(2, ev(2, 'tutor_hint', { code: 'x'.repeat(41) }))).toBe(401);
  });
});

describe('E6. size limits stand in for the ~2 kB cap', () => {
  it.each([
    ['scene of 101 characters', { scene: 'x'.repeat(101) }],
    ['sceneRow of 201 characters', { sceneRow: 'x'.repeat(201) }],
    ['module of 17 characters', { module: 'x'.repeat(17) }],
    ['build of 101 characters', { build: 'x'.repeat(101) }],
    ['headsetId of 41 characters', { headsetId: 'x'.repeat(41) }],
    ['participantId of 41 characters', { participantId: 'x'.repeat(41) }],
    ['headsetUtc of 41 characters', { headsetUtc: 'x'.repeat(41) }],
    ['data string of 201 characters', { data: { note: 'x'.repeat(201) } }],
    ['data that is a string', { data: 'x' }],
    ['unknown top-level string of 201 characters', { junk: 'x'.repeat(201) }],
    ['unknown top-level object', { junk: { a: 1 } }],
    ['sceneAttempt as a string', { sceneAttempt: '1' }],
    ['headsetMs as a string', { headsetMs: '1' }],
  ])('%s', async (_, extra) => {
    expect(await putEvent(1, { ...ev(1, 'heartbeat', { uptimeSec: 30 }), ...extra })).toBe(401);
  });
  it('at the limits is accepted', async () => {
    expect(await putEvent(1, { ...ev(1, 'heartbeat', { note: 'x'.repeat(200) }), scene: 'x'.repeat(100), sceneRow: 'x'.repeat(200), junk: 'x'.repeat(200) })).toBe(200);
  });
});

describe('E7. reads: dashboardReaders only', () => {
  it.each(['virleEvents', `virleEvents/${SEEDED_EVENT_RUN}`, `virleEvents/${SEEDED_EVENT_RUN}/000001`])('%s', async (path) => {
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(as(READER, false)).ref(path).once('value'));
    await assertFails(db(as(VIEWER)).ref(path).once('value'));
    await assertFails(db(as(ADMIN_ONLY)).ref(path).once('value'));
  });
  it('REST GET without auth is refused', async () => {
    const res = await fetch(`${rest}/virleEvents.json?ns=${PROJECT}`);
    await res.text();
    expect(res.status).toBe(401);
  });
});

// ---- P. virleParticipants ------------------------------------------------------------------------------------------

const putIndex = (id: string, runId: string, body: unknown) => headset('PUT', `virleParticipants/${id}/runs/${runId}`, body);

describe('P1. the headset PUTs the index entry at login, unauthenticated', () => {
  it.each([
    ['typed study ID', '200014', indexBody(NEW_RUN, 1797100000000)],
    ['test code 999999', '999999', { ...indexBody(NEW_RUN, 1797100000000), devTrial: true, site: 'unset' }],
    ['a resumed run (resumeOf)', STUDY_ID, indexBody(NEW_RUN, 1797100000000, SEEDED_EVENT_RUN)],
    ['a second run of the same person next to the first', STUDY_ID, indexBody(NEW_RUN, 1797100000000)],
  ])('%s', async (_, id, body) => {
    expect(await putIndex(id, NEW_RUN, body)).toBe(200);
    expect(await serverValue(`virleParticipants/${id}/runs/${NEW_RUN}`)).toEqual(body);
  });
});

describe('P2. index entries are write-once', () => {
  const seeded = `virleParticipants/${STUDY_ID}/runs/${SEEDED_EVENT_RUN}`;
  it('a second PUT, a PATCH, a child PUT and DELETE are refused; the entry is unchanged', async () => {
    expect(await headset('PUT', seeded, SEEDED_INDEX)).toBe(401);
    expect(await headset('PATCH', seeded, { site: 'tamu' })).toBe(401);
    expect(await headset('PUT', `${seeded}/site`, 'tamu')).toBe(401);
    expect(await headset('DELETE', seeded)).toBe(401);
    expect(await headset('DELETE', `virleParticipants/${STUDY_ID}`)).toBe(401);
    expect(await serverValue(seeded)).toEqual(SEEDED_INDEX);
  });
  it('a reader or admin cannot rewrite it either', async () => {
    await assertFails(db(as(READER)).ref(seeded).set(SEEDED_INDEX));
    await assertFails(db(as(ADMIN)).ref(`virleParticipants/${STUDY_ID}`).remove());
  });
});

describe('P3. bad participant keys are refused', () => {
  it.each(['12345', '1234567', 'User12', 'Editor', 'nologin', '10452a', ' 104521'])('%s', async (id) => {
    expect(await putIndex(id, NEW_RUN, indexBody(NEW_RUN, 1797100000000))).toBe(401);
  });
});

describe('P4. bad index bodies are refused', () => {
  const ok = indexBody(NEW_RUN, 1797100000000);
  const without = (k: string) => Object.fromEntries(Object.entries(ok).filter(([x]) => x !== k));
  it.each([
    ['runId of another run', { ...ok, runId: RUN }],
    ...['runId', 'startedAtMs', 'startedUtc', 'devTrial', 'build', 'headsetId', 'site', 'schemaVersion'].map((k) => [`${k} missing`, without(k)] as [string, unknown]),
    ['an extra field', { ...ok, participantId: STUDY_ID }],
    ['schemaVersion 2', { ...ok, schemaVersion: 2 }],
    ['devTrial as a string', { ...ok, devTrial: 'false' }],
    ['startedAtMs as a string', { ...ok, startedAtMs: '1' }],
    ['empty resumeOf', { ...ok, resumeOf: '' }],
    ['site of 21 characters', { ...ok, site: 'x'.repeat(21) }],
  ])('%s', async (_, body) => {
    expect(await putIndex(STUDY_ID, NEW_RUN, body)).toBe(401);
  });
  it('a write at virleParticipants/<id> (no runs/ level) is refused', async () => {
    expect(await headset('PUT', `virleParticipants/200014`, { runs: { [NEW_RUN]: ok } })).toBe(401);
  });
});

describe('P5. reads: dashboardReaders only', () => {
  it.each(['virleParticipants', `virleParticipants/${STUDY_ID}`, `virleParticipants/${STUDY_ID}/runs/${SEEDED_EVENT_RUN}`])('%s', async (path) => {
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(as(VIEWER)).ref(path).once('value'));
    await assertFails(db(as(READER, false)).ref(path).once('value'));
  });
});

// ---- Q. publicConfig/m4Questions -----------------------------------------------------------------------------------

const QIDS = ['pre1', 'pre2', 'pre3', 'post1', 'post2', 'post3'] as const;
const question = (q: string) => ({
  stem: `Question ${q}?`,
  options: [{ id: `${q}_a`, text: 'Option A' }, { id: `${q}_b`, text: 'Option B' }, { id: `${q}_c`, text: 'Option C' }],
  correctSlot: 1,
});
const questions = () => Object.fromEntries(QIDS.map((q) => [q, question(q)]));
const m4 = (version: number, extra: Record<string, unknown> = {}) => ({ version, updatedAtMs: TS, questions: questions(), ...extra });
const CFG = 'publicConfig/m4Questions';
const seedConfig = (value: unknown) => env.withSecurityRulesDisabled(async (ctx) => { await ctx.database().ref(CFG).set(value); });

describe('Q1. anyone (the headset, unauthenticated) reads publicConfig/m4Questions; nothing else of publicConfig', () => {
  it('REST GET and SDK reads', async () => {
    await seedConfig({ ...m4(1), updatedAtMs: 1 });
    const res = await fetch(`${rest}/${CFG}.json?ns=${PROJECT}`);
    expect(res.status).toBe(200);
    expect((await res.json() as { version: number }).version).toBe(1);
    await assertSucceeds(db(anon()).ref(CFG).once('value'));
    await assertSucceeds(db(as(STRANGER)).ref(CFG).once('value'));
    await assertFails(db(anon()).ref('publicConfig').once('value'));
    await assertFails(db(anon()).ref('publicConfig/other').once('value'));
  });
});

describe('Q2. an admin uploads: version 1, then old + 1 each time, then locks', () => {
  it('create v1, replace with v2, v3 with locked: true; then every write is refused', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(CFG).set(m4(1)));
    await assertSucceeds(db(as(ADMIN)).ref(CFG).set(m4(2)));
    await assertSucceeds(db(as(ADMIN_ONLY)).ref(CFG).set(m4(3, { locked: false })));
    await assertSucceeds(db(as(ADMIN)).ref(CFG).set(m4(4, { locked: true })));
    await assertFails(db(as(ADMIN)).ref(CFG).set(m4(5)));
    await assertFails(db(as(ADMIN)).ref(CFG).set(m4(5, { locked: false })));
    await assertFails(db(as(ADMIN)).ref(`${CFG}/locked`).set(false));
    await assertFails(db(as(ADMIN)).ref(`${CFG}/locked`).remove());
    await assertFails(db(as(ADMIN)).ref(CFG).remove());
    expect(await serverValue(`${CFG}/version`)).toBe(4);
    expect(await serverValue(`${CFG}/locked`)).toBe(true);
  });
  it('only the console unlocks: after a console edit to locked: false the admin may upload again', async () => {
    await seedConfig({ ...m4(4, { locked: true }), updatedAtMs: 1 });
    await assertFails(db(as(ADMIN)).ref(CFG).set(m4(5)));
    await env.withSecurityRulesDisabled(async (ctx) => { await ctx.database().ref(`${CFG}/locked`).set(false); });
    await assertSucceeds(db(as(ADMIN)).ref(CFG).set(m4(5)));
  });
  it('upload + history entry in one multi-path update', async () => {
    const h = pid('m4h1');
    await assertSucceeds(db(as(ADMIN)).ref().update({
      [CFG]: m4(1), [`dashboard/m4QuestionsHistory/${h}`]: { ...m4(1), by: ADMIN.email, atMs: TS },
    }));
  });
});

describe('Q3. the version must be exactly old + 1 (1 when new)', () => {
  it('first upload as version 2 or 0 is refused', async () => {
    await assertFails(db(as(ADMIN)).ref(CFG).set(m4(2)));
    await assertFails(db(as(ADMIN)).ref(CFG).set(m4(0)));
  });
  it('same version, a skip, a step back, a fraction are refused', async () => {
    await seedConfig({ ...m4(3), updatedAtMs: 1 });
    for (const v of [3, 5, 2, 3.5]) await assertFails(db(as(ADMIN)).ref(CFG).set(m4(v)));
    await assertSucceeds(db(as(ADMIN)).ref(CFG).set(m4(4)));
  });
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['one stem', (c) => db(c).ref(`${CFG}/questions/pre1/stem`).set('Changed?')],
    ['the version alone (old + 1, keeps the old updatedAtMs)', (c) => db(c).ref(`${CFG}/version`).set(4)],
    ['locked alone', (c) => db(c).ref(CFG).update({ locked: true })],
    ['locked + version (keeps the old updatedAtMs)', (c) => db(c).ref(CFG).update({ locked: true, version: 4 })],
    ['a stem + updatedAtMs without the version', (c) => db(c).ref(CFG).update({ 'questions/pre1/stem': 'Changed?', updatedAtMs: TS })],
  ])('a partial edit is refused: %s', async (_, write) => {
    await seedConfig({ ...m4(3), updatedAtMs: 1 });
    await assertFails(write(as(ADMIN)));
    expect(await serverValue(`${CFG}/version`)).toBe(3);
  });
  it('a partial update that still bumps the version and the server time leaves a whole valid set (allowed)', async () => {
    await seedConfig({ ...m4(3), updatedAtMs: 1 });
    await assertSucceeds(db(as(ADMIN)).ref(CFG).update({ locked: true, version: 4, updatedAtMs: TS }));
  });
});

describe('Q4. only an admin writes: never unauthenticated, a reader, a viewer, an unverified or revoked admin', () => {
  it.each<[string, () => RulesTestContext]>([
    ['unauthenticated', anon],
    ['a reader who is not an admin', () => as(READER)],
    ['a viewer', () => as(VIEWER)],
    ['a stranger', () => as(STRANGER)],
    ['an admin with an unverified email', () => as(ADMIN, false)],
    ['an admin key set to false', () => as({ uid: 'rev', email: 'revoked@uni.edu' })],
  ])('%s', async (_, ctx) => {
    await assertFails(db(ctx()).ref(CFG).set(m4(1)));
  });
  it('REST PUT / PATCH / DELETE from a headset are refused', async () => {
    expect(await headset('PUT', CFG, { ...m4(1), updatedAtMs: 1 })).toBe(401);
    await seedConfig({ ...m4(1), updatedAtMs: 1 });
    expect(await headset('PATCH', CFG, { version: 2 })).toBe(401);
    expect(await headset('DELETE', CFG)).toBe(401);
    expect(await headset('PUT', 'publicConfig/other', 1)).toBe(401);
  });
});

describe('Q5. invalid question sets are refused', () => {
  const qs = questions();
  const withQ = (q: string, v: unknown) => m4(1, { questions: { ...qs, [q]: v } });
  it.each([
    ['a question missing', m4(1, { questions: Object.fromEntries(Object.entries(qs).filter(([k]) => k !== 'post3')) })],
    ['an extra question id', m4(1, { questions: { ...qs, pre4: question('pre4') } })],
    ['4 options', withQ('pre1', { ...question('pre1'), options: [...question('pre1').options, { id: 'pre1_d', text: 'D' }] })],
    ['2 options', withQ('pre1', { ...question('pre1'), options: question('pre1').options.slice(0, 2) })],
    ['duplicate option ids', withQ('pre2', { ...question('pre2'), options: [{ id: 'same', text: 'A' }, { id: 'same', text: 'B' }, { id: 'c', text: 'C' }] })],
    ['an option id with a space', withQ('pre2', { ...question('pre2'), options: [{ id: 'a b', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }] })],
    ['an option without text', withQ('pre2', { ...question('pre2'), options: [{ id: 'a' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }] })],
    ['an option with an extra key', withQ('pre2', { ...question('pre2'), options: [{ id: 'a', text: 'A', correct: true }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }] })],
    ['correctSlot 3', withQ('post1', { ...question('post1'), correctSlot: 3 })],
    ['correctSlot "1"', withQ('post1', { ...question('post1'), correctSlot: '1' })],
    ['correctSlot missing', withQ('post1', { stem: 'x', options: question('post1').options })],
    ['empty stem', withQ('post2', { ...question('post2'), stem: '' })],
    ['stem of 301 characters', withQ('post2', { ...question('post2'), stem: 'x'.repeat(301) })],
    ['option text of 301 characters', withQ('post2', { ...question('post2'), options: [{ id: 'a', text: 'x'.repeat(301) }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }] })],
    ['an extra key on a question', withQ('post3', { ...question('post3'), voiced: true })],
    ['an extra top-level key', m4(1, { by: 'x' })],
    ['updatedAtMs not the server time', m4(1, { updatedAtMs: 1 })],
    ['locked as a string', m4(1, { locked: 'true' })],
    ['questions missing', { version: 1, updatedAtMs: TS }],
    ['version missing', { updatedAtMs: TS, questions: qs }],
    ['updatedAtMs missing', { version: 1, questions: qs }],
  ])('%s', async (_, value) => {
    await assertFails(db(as(ADMIN)).ref(CFG).set(value));
  });
  it('the real AssessmentBank lengths fit (longest option ~150 characters)', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(CFG).set(withQ('pre1', { stem: 'Which is the most critical worker privacy right?', correctSlot: 1, options: [
      { id: 'location_tracking', text: 'x'.repeat(70) }, { id: 'anonymized_boundaries', text: 'x'.repeat(150) }, { id: 'biometric_access', text: 'x'.repeat(90) },
    ] })));
  });
});

// ---- A. dashboardAdmins --------------------------------------------------------------------------------------------

describe('A1. dashboardAdmins is console-only; a signed-in user reads only their own key', () => {
  it('own key readable (true for an admin, null for anyone else signed in and verified)', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(`dashboardAdmins/${ADMIN_KEY}`).once('value'));
    await assertSucceeds(db(as(READER)).ref('dashboardAdmins/jane,q,doe@example,com').once('value'));
  });
  it('the list, someone else\'s key, an unverified user\'s own key, anonymous reads are refused', async () => {
    await assertFails(db(as(ADMIN)).ref('dashboardAdmins').once('value'));
    await assertFails(db(as(ADMIN)).ref(`dashboardAdmins/${ADMIN_ONLY_KEY}`).once('value'));
    await assertFails(db(as(ADMIN, false)).ref(`dashboardAdmins/${ADMIN_KEY}`).once('value'));
    await assertFails(db(anon()).ref(`dashboardAdmins/${ADMIN_KEY}`).once('value'));
  });
  it('nobody writes it: not an admin (adding someone or self), a reader, or a headset', async () => {
    await assertFails(db(as(ADMIN)).ref('dashboardAdmins/mallory@example,com').set(true));
    await assertFails(db(as(ADMIN)).ref(`dashboardAdmins/${ADMIN_KEY}`).remove());
    await assertFails(db(as(STRANGER)).ref('dashboardAdmins/mallory@example,com').set(true));
    expect(await headset('PATCH', 'dashboardAdmins', { 'mallory@example,com': true })).toBe(401);
  });
});

// ---- B. dashboard/idBatches ----------------------------------------------------------------------------------------

const BATCH = `dashboard/idBatches/${pid('batch1')}`;
const batch = (extra: Record<string, unknown> = {}, email = ADMIN.email) =>
  ({ site: 1, fromSerial: 1, toSerial: 40, count: 40, by: email, atMs: TS, ...extra });

describe('B1. an admin records an ID batch, write-once', () => {
  it('valid batches (site 1 and 8, one ID, serial 9999)', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(BATCH).set(batch()));
    await assertSucceeds(db(as(ADMIN_ONLY)).ref(`dashboard/idBatches/${pid('batch2')}`).set(batch({ site: 8, fromSerial: 9999, toSerial: 9999, count: 1 }, ADMIN_ONLY.email)));
  });
  it('a second write, an edit and a delete are refused', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(BATCH).set(batch()));
    await assertFails(db(as(ADMIN)).ref(BATCH).set(batch({ toSerial: 41, count: 41 })));
    await assertFails(db(as(ADMIN)).ref(`${BATCH}/count`).set(40));
    await assertFails(db(as(ADMIN)).ref(BATCH).remove());
    await assertFails(db(as(ADMIN)).ref('dashboard/idBatches').remove());
  });
  it('readers read batches through dashboard/.read; an admin who is not a reader cannot', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(BATCH).set(batch()));
    await assertSucceeds(db(as(READER)).ref('dashboard/idBatches').once('value'));
    await assertFails(db(as(ADMIN_ONLY)).ref('dashboard/idBatches').once('value'));
    await assertFails(db(as(VIEWER)).ref('dashboard/idBatches').once('value'));
  });
});

describe('B2. non-admins cannot record a batch', () => {
  it.each<[string, () => RulesTestContext, string]>([
    ['a reader', () => as(READER), READER.email],
    ['unauthenticated', anon, ''],
    ['an unverified admin', () => as(ADMIN, false), ADMIN.email],
    ['a viewer', () => as(VIEWER), VIEWER.email],
  ])('%s', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref(BATCH).set(batch({}, email)));
  });
});

describe('B3. invalid batches are refused', () => {
  it.each([
    ['site 0', batch({ site: 0 })],
    ['site 9', batch({ site: 9 })],
    ['site "1"', batch({ site: '1' })],
    ['fromSerial 0', batch({ fromSerial: 0, count: 41 })],
    ['toSerial 10000', batch({ toSerial: 10000, count: 10000 })],
    ['toSerial < fromSerial', batch({ fromSerial: 40, toSerial: 1, count: 40 })],
    ['count does not match', batch({ count: 39 })],
    ['a fractional serial', batch({ fromSerial: 1.5, count: 39.5 })],
    ['by another email', batch({}, READER.email)],
    ['atMs not the server time', batch({ atMs: 1 })],
    ['an extra key', batch({ ids: '100016' })],
    ['count missing', (({ count: _c, ...b }) => b)(batch())],
  ])('%s', async (_, value) => {
    await assertFails(db(as(ADMIN)).ref(BATCH).set(value));
  });
  it('a key that is not a push id', async () => {
    await assertFails(db(as(ADMIN)).ref('dashboard/idBatches/batch-1').set(batch()));
  });
});

// ---- H. dashboard/m4QuestionsHistory -------------------------------------------------------------------------------

const HIST = `dashboard/m4QuestionsHistory/${pid('m4h1')}`;
const hist = (extra: Record<string, unknown> = {}, email = ADMIN.email) => ({ ...m4(1), by: email, atMs: TS, ...extra });

describe('H1. an admin writes a question-set history entry, write-once', () => {
  it('valid, with locked and a note', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(HIST).set(hist({ locked: true, note: 'Locked for the study' })));
  });
  it('a second write, an edit and a delete are refused', async () => {
    await assertSucceeds(db(as(ADMIN)).ref(HIST).set(hist()));
    await assertFails(db(as(ADMIN)).ref(HIST).set(hist({ version: 2 })));
    await assertFails(db(as(ADMIN)).ref(`${HIST}/note`).set('x'));
    await assertFails(db(as(ADMIN)).ref(HIST).remove());
  });
  it('non-admins are refused', async () => {
    await assertFails(db(as(READER)).ref(HIST).set(hist({}, READER.email)));
    await assertFails(db(anon()).ref(HIST).set(hist()));
  });
  it.each([
    ['a bad question set', hist({ questions: { pre1: question('pre1') } })],
    ['version missing', (({ version: _v, ...b }) => b)(hist())],
    ['by another email', hist({}, READER.email)],
    ['an extra key', hist({ extra: 1 })],
    ['a note of 201 characters', hist({ note: 'x'.repeat(201) })],
  ])('invalid: %s', async (_, value) => {
    await assertFails(db(as(ADMIN)).ref(HIST).set(value));
  });
  it('a key that is not a push id', async () => {
    await assertFails(db(as(ADMIN)).ref('dashboard/m4QuestionsHistory/v1').set(hist()));
  });
});

// ---- U. the synthetic v3 run end to end, and nothing else changed --------------------------------------------------

describe('U1. a synthetic v3 run (every event kind, index, rows, next-launch close) replays; every resend is refused', () => {
  it('all writes succeed in order, then every event / index PUT is refused a second time', async () => {
    const writes = syntheticV3Writes();
    expect(new Set(writes.filter((w) => w.path.startsWith('virleEvents/')).map((w) => w.body.event))).toEqual(new Set(EVENT_KINDS));
    for (const w of writes) expect([w.path, await headset(w.method, w.path, w.body)]).toEqual([w.path, 200]);
    for (const w of writes.filter((x) => x.method === 'PUT')) expect([w.path, await headset('PUT', w.path, w.body)]).toEqual([w.path, 401]);
    expect(await serverValue(`virle/runs/${OLD_RUN}/endReason`)).toBe('crash');
    expect(await serverValue(`virleParticipants/${STUDY_ID}/runs/${RUN_V3}/resumeOf`)).toBe(OLD_RUN);
  });
});

describe('U2. v3 writes cannot reach other nodes', () => {
  it('a headset PATCH at the root with an event and a reader-list entry is refused', async () => {
    expect(await headset('PATCH', '', { [`virleEvents/${NEW_RUN}/000001`]: ev(1, 'run_start'), 'dashboardReaders/mallory@example,com': true })).toBe(401);
    expect(await serverValue(`virleEvents/${NEW_RUN}`)).toBeNull();
  });
  it('an admin cannot write dashboard/ nodes that need a reader (notes) just by being an admin', async () => {
    await assertFails(db(as(ADMIN_ONLY)).ref(`dashboard/notes/${RUN}/${pid('n1')}`).set({ text: 'x', by: ADMIN_ONLY.email, atMs: TS }));
  });
});
