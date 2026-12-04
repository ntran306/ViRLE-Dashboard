// Emulator tests for database.rules.json (PLAN.md §12.6). Run with `npm run test:rules`: it starts the Realtime
// Database emulator under the demo project `demo-virle` (a demo- project never reaches a real database), loads the
// rules file and runs the 12-case matrix plus extra attack cases. Headset writes are replayed as raw REST calls,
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
