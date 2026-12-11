// Emulator tests for database.rules.json (PLAN.md §12.6). Run with `npm run test:rules`: it starts the Realtime
// Database emulator under the demo project `demo-virle` (a demo- project never reaches a real database), loads the
// rules file and runs the 12-case flag matrix, the status-override matrix (S1–S12) and extra attack cases. Headset writes are replayed as raw REST calls,
// exactly as ViRLEDataService sends them (unauthenticated PATCH / PUT with an ETag).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestContext, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT = 'demo-virle';
// RULES_FILE lets a mutation check run the same cases against another rules file.
const RULES = readFileSync(process.env.RULES_FILE ?? resolve(import.meta.dirname, '../database.rules.json'), 'utf8');
const TS = { '.sv': 'timestamp' } as const; // what serverTimestamp() sends

const READER = { uid: 'reader', email: 'jane.q.doe@example.com' }; // key jane,q,doe@example,com (every "." replaced)
const READER2 = { uid: 'reader2', email: 'sam@uni.edu' };
const STRANGER = { uid: 'stranger', email: 'mallory@example.com' };

const RUN = '20261201T101500Z_ab12';
const RUN_DONE = '20261130T090000Z_cd34';
const NO_RUN = '20261202T000000Z_ffff';
const GROUP = 'module4_social_issues';
const HIST_KEY = '-Oexisting000000001';

let env: RulesTestEnvironment;
let rest: string; // http://host:port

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
      dashboardReaders: { 'jane,q,doe@example,com': true, 'sam@uni,edu': true },
      virle: {
        userCounter: 29,
        runs: {
          [RUN]: { runId: RUN, participantId: 'User12', environment: 'device', status: 'in_progress', schemaVersion: 2 },
          [RUN_DONE]: { runId: RUN_DONE, participantId: 'User11', environment: 'device', status: 'completed', schemaVersion: 2 },
        },
        [GROUP]: {
          [`${RUN_DONE}_01`]: { runId: RUN_DONE, scene: 'SocialIssues', status: 'completed', schemaVersion: 2 },
        },
      },
      dashboardFlags: { [RUN]: { devTrial: true, by: READER.email, atMs: 1764500000000, note: 'headset test' } },
      dashboardFlagHistory: { [RUN]: { [HIST_KEY]: { devTrial: true, by: READER.email, atMs: 1764500000000, note: 'headset test' } } },
      dashboardStatus: { [RUN]: { status: 'completed', modules: { M4: 'completed' }, by: READER.email, atMs: 1764500000000, note: 'M4 cut short' } },
      dashboardStatusHistory: { [RUN]: { [HIST_KEY]: { status: 'completed', modules: { M4: 'completed' }, by: READER.email, atMs: 1764500000000, note: 'M4 cut short' } } },
    });
  });
});

const as = (u: { uid: string; email: string }, verified = true): RulesTestContext =>
  env.authenticatedContext(u.uid, { email: u.email, email_verified: verified });
const anon = (): RulesTestContext => env.unauthenticatedContext();
const db = (ctx: RulesTestContext) => ctx.database();

/** The one write the dashboard makes (src/data/flags.ts): flag + history entry in one multi-path update. */
function flagUpdate(runId: string, value: Record<string, unknown>, entryId = '-Onew00000000000001'): Record<string, unknown> {
  return { [`dashboardFlags/${runId}`]: value, [`dashboardFlagHistory/${runId}/${entryId}`]: value };
}
const valid = (email = READER.email, extra: Record<string, unknown> = {}) => ({ devTrial: false, by: email, atMs: TS, ...extra });

/** Raw REST call to the emulator as an unauthenticated headset. Returns the HTTP status. */
async function headset(method: 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<number> {
  const res = await fetch(`${rest}/${path}.json?ns=${PROJECT}`, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  await res.text();
  return res.status;
}

async function serverValue(path: string): Promise<unknown> {
  let v: unknown;
  await env.withSecurityRulesDisabled(async (ctx) => { v = (await ctx.database().ref(path).once('value')).val(); });
  return v;
}

describe('1. headset (unauthenticated REST PATCH) keeps writing virle/', () => {
  it('PATCH virle/runs/<runId> (open a new run, then update it) is allowed', async () => {
    const id = '20261204T120000Z_0a0b';
    expect(await headset('PATCH', `virle/runs/${id}`, { runId: id, participantId: 'User31', environment: 'device', status: 'in_progress', schemaVersion: 2, endedUtc: null })).toBe(200);
    expect(await headset('PATCH', `virle/runs/${id}`, { lastActivityUtc: '2026-12-04T12:01:00Z' })).toBe(200);
    expect(await headset('PATCH', `virle/runs/${RUN}`, { status: 'completed', endedUtc: '2026-12-01T11:00:00Z' })).toBe(200);
  });
  it('PATCH a scene row virle/module4_social_issues/<runId>_01 and its child answers is allowed', async () => {
    expect(await headset('PATCH', `virle/${GROUP}/${RUN}_01`, { runId: RUN, scene: 'SocialIssues', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${RUN}_01`, { 'answers/pre1_data_privacy': { correct: true } })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${RUN}_01`, { status: 'completed' })).toBe(200);
  });
  it('the same writes through the SDK, unauthenticated, are allowed', async () => {
    await assertSucceeds(db(anon()).ref(`virle/runs/${RUN}`).update({ lastActivityUtc: 'x' }));
    await assertSucceeds(db(anon()).ref(`virle/${GROUP}/${RUN}_02`).update({ runId: RUN, status: 'in_progress' }));
  });
});

describe('2. headset counter PUT virle/userCounter', () => {
  it('PUT +1 with the ETag (as ViRLEDataService does) is allowed', async () => {
    const get = await fetch(`${rest}/virle/userCounter.json?ns=${PROJECT}`, { headers: { 'X-Firebase-ETag': 'true' } });
    const etag = get.headers.get('etag');
    expect(await get.json()).toBe(29);
    expect(etag).toBeTruthy();
    expect(await headset('PUT', 'virle/userCounter', 30, { 'if-match': etag! })).toBe(200);
    expect(await serverValue('virle/userCounter')).toBe(30);
  });
  it('plain PUT +1 is allowed; +2 is denied (as today)', async () => {
    expect(await headset('PUT', 'virle/userCounter', 30)).toBe(200);
    expect(await headset('PUT', 'virle/userCounter', 32)).not.toBe(200);
  });
});

describe('3. headset PATCH of a completed row is denied (as today)', () => {
  it('completed run row and completed scene row', async () => {
    expect(await headset('PATCH', `virle/runs/${RUN_DONE}`, { status: 'in_progress' })).toBe(401);
    expect(await headset('PATCH', `virle/${GROUP}/${RUN_DONE}_01`, { status: 'in_progress' })).toBe(401);
    expect(await serverValue(`virle/runs/${RUN_DONE}/status`)).toBe('completed');
  });
});

describe('4. readers can read virle, dashboardFlags, dashboardFlagHistory', () => {
  it.each(['virle', 'dashboardFlags', 'dashboardFlagHistory', `dashboardFlagHistory/${RUN}`])('%s', async (path) => {
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER2)).ref(path).once('value'));
  });
});

describe('5. non-readers and unauthenticated cannot read them', () => {
  it.each(['virle', 'dashboardFlags', 'dashboardFlagHistory', `dashboardFlags/${RUN}`, 'dashboardReaders'])('%s', async (path) => {
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(READER, false)).ref(path).once('value')); // email not verified
  });
});

describe('6. a reader sets a flag on an existing run', () => {
  it('flag + history entry in one multi-path update, with and without a note', async () => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN, valid())));
    const flag = (await serverValue(`dashboardFlags/${RUN}`)) as Record<string, unknown>;
    expect(flag).toMatchObject({ devTrial: false, by: READER.email });
    expect(flag.note).toBeUndefined(); // the whole record is replaced: the old note is gone, the history keeps it
    expect(typeof flag.atMs).toBe('number');
    const hist = (await serverValue(`dashboardFlagHistory/${RUN}`)) as Record<string, unknown>;
    expect(Object.keys(hist)).toHaveLength(2);
    await assertSucceeds(db(as(READER2)).ref().update(flagUpdate(RUN, { devTrial: true, by: READER2.email, atMs: TS, note: 'x'.repeat(200) }, '-Onew00000000000002')));
    await assertSucceeds(db(as(READER2)).ref().update(flagUpdate(RUN_DONE, valid(READER2.email))));
  });
});

describe('7. a flag on a runId that is not in virle/runs is denied', () => {
  it('both paths', async () => {
    await assertFails(db(as(READER)).ref().update(flagUpdate(NO_RUN, valid())));
    await assertFails(db(as(READER)).ref(`dashboardFlags/${NO_RUN}`).set(valid()));
    await assertFails(db(as(READER)).ref(`dashboardFlagHistory/${NO_RUN}/-Ox`).set(valid()));
    expect(await serverValue(`dashboardFlags/${NO_RUN}`)).toBeNull();
  });
});

describe('8. a reader cannot delete a flag', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['remove() the flag', (c) => db(c).ref(`dashboardFlags/${RUN}`).remove()],
    ['set(null) the flag', (c) => db(c).ref(`dashboardFlags/${RUN}`).set(null)],
    ['update with null', (c) => db(c).ref().update({ [`dashboardFlags/${RUN}`]: null })],
    ['remove() all flags', (c) => db(c).ref('dashboardFlags').remove()],
    ['set() all flags to another map', (c) => db(c).ref('dashboardFlags').set({ [RUN_DONE]: valid() })],
    ['remove only the note', (c) => db(c).ref(`dashboardFlags/${RUN}/note`).remove()],
    ['remove only devTrial', (c) => db(c).ref(`dashboardFlags/${RUN}/devTrial`).remove()],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(`dashboardFlags/${RUN}`)).toMatchObject({ devTrial: true, note: 'headset test' });
  });
});

describe('9. invalid flag records are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['by = someone else', valid(READER2.email)],
    ['by missing', { devTrial: true, atMs: TS }],
    ['extra key', valid(READER.email, { participantId: 'User12' })],
    ['note 201 chars', valid(READER.email, { note: 'x'.repeat(201) })],
    ['note not a string', valid(READER.email, { note: 5 })],
    ['client time instead of server time', valid(READER.email, { atMs: Date.now() })],
    ['atMs missing', { devTrial: true, by: READER.email }],
    ['devTrial missing', { by: READER.email, atMs: TS }],
    ['devTrial not boolean', valid(READER.email, { devTrial: 'yes' })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(flagUpdate(RUN, value)));
    await assertFails(db(as(READER)).ref(`dashboardFlags/${RUN}`).set(value));
    await assertFails(db(as(READER)).ref(`dashboardFlagHistory/${RUN}/-Onew9`).set(value));
  });
  it('a partial write that keeps the old author / time is denied', async () => {
    await assertFails(db(as(READER2)).ref(`dashboardFlags/${RUN}/devTrial`).set(false));
    await assertFails(db(as(READER2)).ref(`dashboardFlags/${RUN}`).update({ devTrial: false }));
    await assertFails(db(as(READER2)).ref(`dashboardFlags/${RUN}`).update({ note: 'changed' }));
    expect(await serverValue(`dashboardFlags/${RUN}`)).toMatchObject({ devTrial: true, by: READER.email, note: 'headset test' });
  });
  it('the update is atomic: a bad history entry also rejects the flag', async () => {
    await assertFails(db(as(READER)).ref().update({
      [`dashboardFlags/${RUN}`]: valid(), [`dashboardFlagHistory/${RUN}/-Onew1`]: valid(READER.email, { extra: 1 }),
    }));
    expect(await serverValue(`dashboardFlags/${RUN}/devTrial`)).toBe(true);
  });
});

describe('10. history entries are write-once', () => {
  const path = `dashboardFlagHistory/${RUN}/${HIST_KEY}`;
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite with a valid record', (c) => db(c).ref(path).set(valid())],
    ['overwrite through a multi-path update', (c) => db(c).ref().update({ [`dashboardFlags/${RUN}`]: valid(), [path]: valid() })],
    ['edit one field', (c) => db(c).ref(`${path}/note`).set('edited')],
    ['remove() the entry', (c) => db(c).ref(path).remove()],
    ['remove() the run history', (c) => db(c).ref(`dashboardFlagHistory/${RUN}`).remove()],
    ['remove() all history', (c) => db(c).ref('dashboardFlagHistory').remove()],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(path)).toMatchObject({ devTrial: true, note: 'headset test' });
  });
});

describe('11. non-readers and unauthenticated cannot write any flag', () => {
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['reader with unverified email', () => as(READER, false), READER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
  ])('%s', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref().update(flagUpdate(RUN_DONE, valid(email))));
    await assertFails(db(ctx()).ref(`dashboardFlags/${RUN_DONE}`).set(valid(email)));
    await assertFails(db(ctx()).ref(`dashboardFlagHistory/${RUN_DONE}/-Ox`).set(valid(email)));
    expect(await headset('PATCH', `dashboardFlags/${RUN_DONE}`, { devTrial: true, by: email, atMs: TS })).toBe(401);
    expect(await headset('DELETE', `dashboardFlags/${RUN}`)).toBe(401);
    expect(await serverValue(`dashboardFlags/${RUN_DONE}`)).toBeNull();
  });
});

describe('12. nobody can write dashboardReaders', () => {
  it.each<[string, () => RulesTestContext]>([
    ['reader', () => as(READER)], ['non-reader', () => as(STRANGER)], ['unauthenticated', anon],
  ])('%s', async (_, ctx) => {
    await assertFails(db(ctx()).ref('dashboardReaders/mallory@example,com').set(true));
    await assertFails(db(ctx()).ref('dashboardReaders/jane,q,doe@example,com').remove());
    await assertFails(db(ctx()).ref('dashboardReaders').set(null));
    expect(await headset('PATCH', 'dashboardReaders', { 'mallory@example,com': true })).toBe(401);
  });
});

describe('extra: the dashboard paths stay closed for everything else', () => {
  it('nothing outside the listed nodes is writable, even by a reader', async () => {
    await assertFails(db(as(READER)).ref('somethingElse').set(1));
    await assertFails(db(as(READER)).ref().set(null));
    await assertFails(db(anon()).ref('dashboardFlags').set({ x: 1 }));
  });
});

// ---- Status override (dashboardStatus / dashboardStatusHistory) ---------------------------------------------------

/** The status write the dashboard makes (src/data/statusOverrides.ts): override + history entry in one update. */
function statusUpdate(runId: string, value: Record<string, unknown>, entryId = '-Onew00000000000001'): Record<string, unknown> {
  return { [`dashboardStatus/${runId}`]: value, [`dashboardStatusHistory/${runId}/${entryId}`]: value };
}
const okStatus = (extra: Record<string, unknown> = {}, email = READER.email) => ({ status: 'completed', by: email, atMs: TS, ...extra });
const SEEDED_STATUS = { status: 'completed', modules: { M4: 'completed' }, note: 'M4 cut short' };

describe('S1. readers can read dashboardStatus and dashboardStatusHistory; nobody else can', () => {
  it.each(['dashboardStatus', 'dashboardStatusHistory', `dashboardStatus/${RUN}`, `dashboardStatusHistory/${RUN}`])('%s', async (path) => {
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER2)).ref(path).once('value'));
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(READER, false)).ref(path).once('value'));
  });
});

describe('S2. a reader sets the overall status', () => {
  it.each(['completed', 'quit_early', 'in_progress'])('status %s, override + history in one update', async (status) => {
    await assertSucceeds(db(as(READER2)).ref().update(statusUpdate(RUN_DONE, okStatus({ status }, READER2.email))));
    const v = (await serverValue(`dashboardStatus/${RUN_DONE}`)) as Record<string, unknown>;
    expect(v).toMatchObject({ status, by: READER2.email });
    expect(typeof v.atMs).toBe('number');
    expect(v.modules).toBeUndefined();
    expect(Object.keys((await serverValue(`dashboardStatusHistory/${RUN_DONE}`)) as object)).toHaveLength(1);
  });
  it('replacing the seeded override drops its old fields; the history keeps them', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(statusUpdate(RUN, okStatus({ status: 'quit_early' }, READER2.email))));
    const v = (await serverValue(`dashboardStatus/${RUN}`)) as Record<string, unknown>;
    expect(v).toMatchObject({ status: 'quit_early', by: READER2.email });
    expect(v.modules).toBeUndefined();
    expect(v.note).toBeUndefined();
    expect(await serverValue(`dashboardStatusHistory/${RUN}/${HIST_KEY}`)).toMatchObject(SEEDED_STATUS);
  });
});

describe('S3. a reader sets one module state only (M4), or several with a status and a note', () => {
  it('M4 only', async () => {
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN_DONE, { modules: { M4: 'completed' }, by: READER.email, atMs: TS })));
    expect(await serverValue(`dashboardStatus/${RUN_DONE}`)).toMatchObject({ modules: { M4: 'completed' } });
  });
  it.each(['completed', 'left', 'in_progress', 'not_started'])('M4 = %s', async (state) => {
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN_DONE, { modules: { M4: state }, by: READER.email, atMs: TS })));
  });
  it('status + every module + a 200-character note', async () => {
    const modules = { M0: 'completed', M1: 'completed', M2: 'left', M3: 'in_progress', M4: 'not_started' };
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN_DONE, okStatus({ modules, note: 'x'.repeat(200) }))));
    expect(await serverValue(`dashboardStatus/${RUN_DONE}/modules`)).toEqual(modules);
  });
});

describe('S4. clear = a new record with cleared: true (never a delete)', () => {
  it('cleared: true with no status and no modules is allowed', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(statusUpdate(RUN, { cleared: true, by: READER2.email, atMs: TS, note: 'undo' })));
    const v = (await serverValue(`dashboardStatus/${RUN}`)) as Record<string, unknown>;
    expect(v).toMatchObject({ cleared: true, by: READER2.email, note: 'undo' });
    expect(v.status).toBeUndefined();
    expect(v.modules).toBeUndefined();
    expect(Object.keys((await serverValue(`dashboardStatusHistory/${RUN}`)) as object)).toHaveLength(2);
  });
  it.each<[string, Record<string, unknown>]>([
    ['cleared with a status', { cleared: true, status: 'completed', by: READER.email, atMs: TS }],
    ['cleared with modules', { cleared: true, modules: { M4: 'completed' }, by: READER.email, atMs: TS }],
    ['cleared: false alone', { cleared: false, by: READER.email, atMs: TS }],
    ['cleared not a boolean', { cleared: 'yes', by: READER.email, atMs: TS }],
    ['neither status, modules nor cleared', { by: READER.email, atMs: TS, note: 'nothing' }],
    ['empty modules only', { modules: {}, by: READER.email, atMs: TS }],
  ])('%s is denied', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(statusUpdate(RUN, value)));
    expect(await serverValue(`dashboardStatus/${RUN}`)).toMatchObject(SEEDED_STATUS);
  });
  it('cleared: false with a status is allowed (a plain override)', async () => {
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN, okStatus({ cleared: false }))));
  });
});

describe('S5. non-readers and unauthenticated cannot write any status', () => {
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['reader with unverified email', () => as(READER, false), READER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
  ])('%s', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref().update(statusUpdate(RUN_DONE, okStatus({}, email))));
    await assertFails(db(ctx()).ref(`dashboardStatus/${RUN_DONE}`).set(okStatus({}, email)));
    await assertFails(db(ctx()).ref(`dashboardStatusHistory/${RUN_DONE}/-Ox`).set(okStatus({}, email)));
    expect(await headset('PATCH', `dashboardStatus/${RUN_DONE}`, { status: 'completed', by: email, atMs: TS })).toBe(401);
    expect(await headset('PUT', `dashboardStatusHistory/${RUN_DONE}/-Ox`, { status: 'completed', by: email, atMs: TS })).toBe(401);
    expect(await headset('DELETE', `dashboardStatus/${RUN}`)).toBe(401);
    expect(await serverValue(`dashboardStatus/${RUN_DONE}`)).toBeNull();
    expect(await serverValue(`dashboardStatus/${RUN}`)).toMatchObject(SEEDED_STATUS);
  });
});

describe('S6. a reader cannot delete an override or any part of it', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['remove() the override', (c) => db(c).ref(`dashboardStatus/${RUN}`).remove()],
    ['set(null) the override', (c) => db(c).ref(`dashboardStatus/${RUN}`).set(null)],
    ['update with null', (c) => db(c).ref().update({ [`dashboardStatus/${RUN}`]: null })],
    ['update with null on both paths', (c) => db(c).ref().update({ [`dashboardStatus/${RUN}`]: null, [`dashboardStatusHistory/${RUN}/${HIST_KEY}`]: null })],
    ['remove() all overrides', (c) => db(c).ref('dashboardStatus').remove()],
    ['set() all overrides to another map', (c) => db(c).ref('dashboardStatus').set({ [RUN_DONE]: okStatus() })],
    ['remove only the status', (c) => db(c).ref(`dashboardStatus/${RUN}/status`).remove()],
    ['remove only modules/M4', (c) => db(c).ref(`dashboardStatus/${RUN}/modules/M4`).remove()],
    ['remove only the note', (c) => db(c).ref(`dashboardStatus/${RUN}/note`).remove()],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(`dashboardStatus/${RUN}`)).toMatchObject(SEEDED_STATUS);
  });
});

describe('S7. invalid override records are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['status not in the enum (stale)', okStatus({ status: 'stale' })],
    ['status not in the enum (unknown)', okStatus({ status: 'unknown' })],
    ['status not in the enum (done)', okStatus({ status: 'done' })],
    ['status not a string', okStatus({ status: 1 })],
    ['module state not in the enum (quit_early)', okStatus({ modules: { M4: 'quit_early' } })],
    ['module state not in the enum (stale)', okStatus({ modules: { M4: 'stale' } })],
    ['module state not a string', okStatus({ modules: { M4: true } })],
    ['module key M5', okStatus({ modules: { M5: 'completed' } })],
    ['module key unlisted', okStatus({ modules: { unlisted: 'completed' } })],
    ['module key m4 (lower case)', okStatus({ modules: { m4: 'completed' } })],
    ['one good and one bad module key', okStatus({ modules: { M4: 'completed', M9: 'completed' } })],
    ['modules not an object', okStatus({ modules: 'completed' })],
    ['by = someone else', okStatus({}, READER2.email)],
    ['by missing', { status: 'completed', atMs: TS }],
    ['client time instead of server time', okStatus({ atMs: Date.now() })],
    ['atMs missing', { status: 'completed', by: READER.email }],
    ['extra key', okStatus({ participantId: 'User12' })],
    ['extra key devTrial (a flag field)', okStatus({ devTrial: true })],
    ['note 201 chars', okStatus({ note: 'x'.repeat(201) })],
    ['note not a string', okStatus({ note: 5 })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(statusUpdate(RUN, value)));
    await assertFails(db(as(READER)).ref(`dashboardStatus/${RUN_DONE}`).set(value));
    await assertFails(db(as(READER)).ref(`dashboardStatusHistory/${RUN_DONE}/-Onew9`).set(value));
    expect(await serverValue(`dashboardStatus/${RUN}`)).toMatchObject(SEEDED_STATUS);
  });
  it('a partial write that keeps the old author / time is denied', async () => {
    await assertFails(db(as(READER2)).ref(`dashboardStatus/${RUN}/status`).set('quit_early'));
    await assertFails(db(as(READER2)).ref(`dashboardStatus/${RUN}/modules/M3`).set('completed'));
    await assertFails(db(as(READER2)).ref(`dashboardStatus/${RUN}`).update({ status: 'quit_early' }));
    await assertFails(db(as(READER2)).ref(`dashboardStatus/${RUN}`).update({ cleared: true }));
    expect(await serverValue(`dashboardStatus/${RUN}`)).toMatchObject({ ...SEEDED_STATUS, by: READER.email });
  });
  it('the update is atomic: a bad history entry also rejects the override', async () => {
    await assertFails(db(as(READER)).ref().update({
      [`dashboardStatus/${RUN}`]: okStatus({ status: 'quit_early' }), [`dashboardStatusHistory/${RUN}/-Onew1`]: okStatus({ extra: 1 }),
    }));
    expect(await serverValue(`dashboardStatus/${RUN}/status`)).toBe('completed');
  });
});

describe('S8. status history entries are write-once', () => {
  const path = `dashboardStatusHistory/${RUN}/${HIST_KEY}`;
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite with a valid record', (c) => db(c).ref(path).set(okStatus())],
    ['overwrite through a multi-path update', (c) => db(c).ref().update({ [`dashboardStatus/${RUN}`]: okStatus(), [path]: okStatus() })],
    ['edit one field', (c) => db(c).ref(`${path}/note`).set('edited')],
    ['edit one module', (c) => db(c).ref(`${path}/modules/M4`).set('left')],
    ['remove() the entry', (c) => db(c).ref(path).remove()],
    ['remove() the run history', (c) => db(c).ref(`dashboardStatusHistory/${RUN}`).remove()],
    ['remove() all history', (c) => db(c).ref('dashboardStatusHistory').remove()],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(path)).toMatchObject(SEEDED_STATUS);
  });
});

describe('S9. an override on a runId that is not in virle/runs is denied', () => {
  it('both paths', async () => {
    await assertFails(db(as(READER)).ref().update(statusUpdate(NO_RUN, okStatus())));
    await assertFails(db(as(READER)).ref(`dashboardStatus/${NO_RUN}`).set(okStatus()));
    await assertFails(db(as(READER)).ref(`dashboardStatusHistory/${NO_RUN}/-Ox`).set(okStatus()));
    // A scene row alone (an orphan run) is not enough: the run row must exist.
    await assertFails(db(as(READER)).ref().update(statusUpdate(`${RUN_DONE}_01`, okStatus())));
    expect(await serverValue(`dashboardStatus/${NO_RUN}`)).toBeNull();
  });
});

describe('S10. headsets are unaffected by overrides', () => {
  it('headset PATCH of a run and a scene row, and the counter PUT, are still allowed', async () => {
    const id = '20261210T120000Z_0c0d';
    expect(await headset('PATCH', `virle/runs/${id}`, { runId: id, participantId: 'User40', environment: 'device', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${id}_01`, { runId: id, scene: 'SocialIssues', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/runs/${RUN}`, { status: 'quit_early', endReason: 'app_closed' })).toBe(200);
    expect(await headset('PUT', 'virle/userCounter', 30)).toBe(200);
    // The override did not touch the headset data, and the headset write did not touch the override.
    expect(await serverValue(`virle/runs/${RUN}/status`)).toBe('quit_early');
    expect(await serverValue(`dashboardStatus/${RUN}`)).toMatchObject(SEEDED_STATUS);
  });
  it('a reader writing an override cannot also write virle/ in the same update', async () => {
    await assertFails(db(as(READER)).ref().update({ ...statusUpdate(RUN_DONE, okStatus()), [`virle/runs/${RUN_DONE}/status`]: 'completed' }));
    expect(await serverValue(`dashboardStatus/${RUN_DONE}`)).toBeNull();
  });
});

describe('S11. the flag feature is unchanged next to the status nodes', () => {
  it('a reader can still set a flag; a flag record is not a valid status record and vice versa', async () => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid())));
    await assertFails(db(as(READER)).ref().update(statusUpdate(RUN_DONE, valid())));
    await assertFails(db(as(READER)).ref().update(flagUpdate(RUN_DONE, okStatus(), '-Onew00000000000002')));
  });
});
