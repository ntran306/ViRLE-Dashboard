// Emulator tests for database.rules.json (PLAN.md §12.6). Run with `npm run test:rules`: it starts the Realtime
// Database emulator under the demo project `demo-virle` (a demo- project never reaches a real database), loads the
// rules file and runs the 12-case flag matrix, the status-override matrix (S1–S11), the dashboard/ matrices (R flag
// reason, N notes, F frozen datasets, V surveys, U unchanged), the D5 viewer matrix (W1–W9), the custom-label matrix
// (L1–L12, PLAN.md §14) and extra attack cases. Headset writes are replayed as raw
// REST calls, exactly as ViRLEDataService sends them (unauthenticated PATCH / PUT with an ETag).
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
// D5: on dashboardViewers/ only (key ada,lovelace@uni,edu: lower-cased, every "." replaced).
const VIEWER = { uid: 'viewer', email: 'Ada.Lovelace@Uni.edu' };
const VIEWER_KEY = 'ada,lovelace@uni,edu';

const RUN = '20261201T101500Z_ab12';
const RUN_DONE = '20261130T090000Z_cd34';
const NO_RUN = '20261202T000000Z_ffff';
const GROUP = 'module4_social_issues';
const HIST_KEY = '-Oexisting000000001';

/** A 20-character push-style key. */
const pid = (tag: string) => `-O${tag}`.padEnd(20, '0');
const NOTE_ID = pid('note1');
const FROZEN_ID = `2026-12-11_${pid('frozen1')}`;
const DS = pid('dsSUS1');
const DS_OLD = pid('dsSUS0');
const DS_UEQ = pid('dsUEQ1');
const SHA = 'a'.repeat(64);
const T0 = 1764500000000;
const SEEDED_NOTE = { text: 'Participant asked to pause at M2.', by: READER.email, atMs: T0 };
const SEEDED_FROZEN = { by: READER.email, atMs: T0, dashboardVersion: '0.3.0+abfb319 2026-12-11', rulesVersion: '2026-12-11', rawSha256: SHA, analysisCsv: 'participant,module\nuser12,M0\n' };
const SUMMARY_JSON = JSON.stringify({ schema: 1, totals: { participants: { value: 16, n: 16, suppressed: false } } });
const SEEDED_SUMMARY = { by: READER.email, atMs: T0, dashboardVersion: '0.3.0+f6f0c9b 2026-12-11', rulesVersion: '2026-12-11', schema: 1, json: SUMMARY_JSON };
const SUMMARY_HIST = pid('sum1');
// Custom labels (PLAN.md §14): one live def with an assignment on RUN, one archived def with none.
const LABEL_A = pid('labelA');
const LABEL_OLD = pid('labelOld');
const SEEDED_DEF = { name: 'Pilot cohort', color: 'blue', description: 'First 10 participants', archived: false, by: READER.email, atMs: T0 };
const SEEDED_OLD_DEF = { name: 'Old tag', color: 'slate', archived: true, by: READER.email, atMs: T0 };
const SEEDED_ASSIGN = { on: true, by: READER.email, atMs: T0 };
const DEF_HIST = pid('ldh1');
const ASSIGN_HIST = pid('slh1');
const SURVEY_COLUMNS = { c00: { label: 'SUS total', type: 'number' }, c01: { label: 'Group', type: 'category' } };
const seededSurvey = (instrument: string, rows: Record<string, unknown>) =>
  ({ name: `${instrument} wave 1`, instrument, by: READER.email, atMs: T0, columns: SURVEY_COLUMNS, rows });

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
      dashboardViewers: { [VIEWER_KEY]: true, 'someone,else@uni,edu': true },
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
      dashboardStatus: { [RUN]: { status: 'completed', by: READER.email, atMs: 1764500000000, note: 'Finished; headset closed early' } },
      dashboardStatusHistory: { [RUN]: { [HIST_KEY]: { status: 'completed', by: READER.email, atMs: 1764500000000, note: 'Finished; headset closed early' } } },
      dashboard: {
        summary: { latest: SEEDED_SUMMARY },
        summaryHistory: { [SUMMARY_HIST]: SEEDED_SUMMARY },
        notes: { [RUN]: { [NOTE_ID]: SEEDED_NOTE } },
        frozen: { [FROZEN_ID]: SEEDED_FROZEN },
        surveys: {
          [DS_OLD]: seededSurvey('SUS', { user12: { c00: 70 } }),
          [DS]: seededSurvey('SUS', { user12: { c00: 72.5, c01: 'A' }, '0013': { c00: 40 } }),
          [DS_UEQ]: seededSurvey('UEQ', { user12: { c00: 1.5 } }),
        },
        surveyActive: { SUS: { datasetId: DS, by: READER.email, atMs: T0 } },
        surveyActiveHistory: { SUS: { [pid('hist1')]: { datasetId: DS, by: READER.email, atMs: T0 } } },
        labelDefs: { [LABEL_A]: SEEDED_DEF, [LABEL_OLD]: SEEDED_OLD_DEF },
        labelDefHistory: { [LABEL_A]: { [DEF_HIST]: SEEDED_DEF }, [LABEL_OLD]: { [pid('ldh0')]: SEEDED_OLD_DEF } },
        sessionLabels: { [RUN]: { [LABEL_A]: SEEDED_ASSIGN } },
        sessionLabelHistory: { [RUN]: { [ASSIGN_HIST]: { labelId: LABEL_A, ...SEEDED_ASSIGN } } },
      },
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
const SEEDED_STATUS = { status: 'completed', note: 'Finished; headset closed early' };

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
    expect(Object.keys((await serverValue(`dashboardStatusHistory/${RUN_DONE}`)) as object)).toHaveLength(1);
  });
  it('replacing the seeded override drops its old fields; the history keeps them', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(statusUpdate(RUN, okStatus({ status: 'quit_early' }, READER2.email))));
    const v = (await serverValue(`dashboardStatus/${RUN}`)) as Record<string, unknown>;
    expect(v).toMatchObject({ status: 'quit_early', by: READER2.email });
    expect(v.note).toBeUndefined();
    expect(await serverValue(`dashboardStatusHistory/${RUN}/${HIST_KEY}`)).toMatchObject(SEEDED_STATUS);
  });
});

describe('S3. module-level overrides are denied: module data stays exactly as recorded', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a status with modules', okStatus({ modules: { M4: 'completed' } })],
    ['modules only', { modules: { M4: 'completed' }, by: READER.email, atMs: TS }],
    ['every module with a status and a note', okStatus({ modules: { M0: 'completed', M1: 'completed', M2: 'left', M3: 'in_progress', M4: 'not_started' }, note: 'x' })],
    ['cleared with modules', { cleared: true, modules: { M4: 'completed' }, by: READER.email, atMs: TS }],
    ['modules as a string', okStatus({ modules: 'completed' })],
    ...(['completed', 'left', 'in_progress', 'not_started'] as const).map((state): [string, Record<string, unknown>] => [`M4 = ${state}`, okStatus({ modules: { M4: state } })]),
  ])('a write with modules is denied: %s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(statusUpdate(RUN_DONE, value)));
    await assertFails(db(as(READER)).ref(`dashboardStatus/${RUN_DONE}`).set(value));
    await assertFails(db(as(READER)).ref(`dashboardStatusHistory/${RUN_DONE}/-Onew9`).set(value));
    expect(await serverValue(`dashboardStatus/${RUN_DONE}`)).toBeNull();
    expect(await serverValue(`dashboardStatusHistory/${RUN_DONE}`)).toBeNull();
  });
  it('a modules child cannot be added to an existing override or history entry', async () => {
    await assertFails(db(as(READER)).ref(`dashboardStatus/${RUN}/modules/M4`).set('completed'));
    await assertFails(db(as(READER)).ref(`dashboardStatus/${RUN}/modules`).set({ M4: 'completed' }));
    await assertFails(db(as(READER)).ref(`dashboardStatusHistory/${RUN}/${HIST_KEY}/modules/M4`).set('completed'));
    expect(await serverValue(`dashboardStatus/${RUN}`)).toEqual({ ...SEEDED_STATUS, by: READER.email, atMs: 1764500000000 });
  });
});

describe('S4. clear = a new record with cleared: true (never a delete)', () => {
  it('cleared: true with no status is allowed', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(statusUpdate(RUN, { cleared: true, by: READER2.email, atMs: TS, note: 'undo' })));
    const v = (await serverValue(`dashboardStatus/${RUN}`)) as Record<string, unknown>;
    expect(v).toMatchObject({ cleared: true, by: READER2.email, note: 'undo' });
    expect(v.status).toBeUndefined();
    expect(Object.keys((await serverValue(`dashboardStatusHistory/${RUN}`)) as object)).toHaveLength(2);
  });
  it.each<[string, Record<string, unknown>]>([
    ['cleared with a status', { cleared: true, status: 'completed', by: READER.email, atMs: TS }],
    ['cleared: false alone', { cleared: false, by: READER.email, atMs: TS }],
    ['cleared not a boolean', { cleared: 'yes', by: READER.email, atMs: TS }],
    ['neither status nor cleared', { by: READER.email, atMs: TS, note: 'nothing' }],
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

// ---- Flag reason (dashboardFlags/<runId>/reason, C3) ---------------------------------------------------------------

describe('R0. reason is optional: the published flag shape and existing records stay valid', () => {
  it.each<[string, Record<string, unknown>]>([
    ['Dev trial with a note', { devTrial: true, by: READER.email, atMs: TS, note: 'headset test' }],
    ['Dev trial without a note', { devTrial: true, by: READER.email, atMs: TS }],
    ['Study with a note', { devTrial: false, by: READER.email, atMs: TS, note: 'confirmed' }],
    ['Study without a note', { devTrial: false, by: READER.email, atMs: TS }],
  ])('the old shape (no reason), exactly as the current writer sends it, is still writable: %s', async (_, value) => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN, value)));
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, value)));
    const flag = (await serverValue(`dashboardFlags/${RUN}`)) as Record<string, unknown>;
    expect(flag.reason).toBeUndefined();
  });
  it('an existing record without a reason is read back unchanged, and history grows next to it', async () => {
    const seeded = { devTrial: true, by: READER.email, atMs: 1764500000000, note: 'headset test' };
    let read: unknown;
    await assertSucceeds(db(as(READER2)).ref(`dashboardFlags/${RUN}`).once('value').then((snap) => { read = snap.val(); }));
    expect(read).toEqual(seeded);
    await assertSucceeds(db(as(READER2)).ref().update(flagUpdate(RUN, valid(READER2.email, { devTrial: true, reason: 'pilot' }), '-Onew00000000000002')));
    // The old reasonless history entry is untouched; the new one has the reason.
    expect(await serverValue(`dashboardFlagHistory/${RUN}/${HIST_KEY}`)).toEqual(seeded);
    expect(await serverValue(`dashboardFlagHistory/${RUN}/-Onew00000000000002`)).toMatchObject({ reason: 'pilot' });
  });
  it('a flag with a reason can be replaced by one without (reason is never required)', async () => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN, valid(READER.email, { devTrial: true, reason: 'duplicate' }))));
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN, valid(READER.email, { devTrial: true }), '-Onew00000000000002')));
    expect(await serverValue(`dashboardFlags/${RUN}/reason`)).toBeNull();
  });
});

describe('R1. a dev-trial flag may carry a reason from the enum', () => {
  it.each(['dev_trial', 'pilot', 'withdrew', 'duplicate'])('reason %s with devTrial: true, flag + history', async (reason) => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid(READER.email, { devTrial: true, reason }))));
    expect(await serverValue(`dashboardFlags/${RUN_DONE}`)).toMatchObject({ devTrial: true, reason });
  });
  it('a flag without a reason is still allowed (both labels)', async () => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid(READER.email, { devTrial: true }))));
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid(), '-Onew00000000000002')));
  });
});

describe('R2. invalid reasons are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['reason with devTrial: false', valid(READER.email, { reason: 'pilot' })],
    ['reason not in the enum (other)', valid(READER.email, { devTrial: true, reason: 'other' })],
    ['reason not in the enum (Pilot, case)', valid(READER.email, { devTrial: true, reason: 'Pilot' })],
    ['reason empty', valid(READER.email, { devTrial: true, reason: '' })],
    ['reason not a string', valid(READER.email, { devTrial: true, reason: 1 })],
    ['reason without devTrial', { by: READER.email, atMs: TS, reason: 'pilot' }],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(flagUpdate(RUN, value)));
    await assertFails(db(as(READER)).ref(`dashboardFlags/${RUN_DONE}`).set(value));
    await assertFails(db(as(READER)).ref(`dashboardFlagHistory/${RUN}/-Onew9`).set(value));
    expect(await serverValue(`dashboardFlags/${RUN}`)).toMatchObject({ devTrial: true, note: 'headset test' });
    expect(await serverValue(`dashboardFlags/${RUN_DONE}`)).toBeNull();
  });
  it('a reason cannot be added to an existing flag on its own (keeps the old author / time)', async () => {
    await assertFails(db(as(READER)).ref(`dashboardFlags/${RUN}/reason`).set('pilot'));
    await assertFails(db(as(READER2)).ref(`dashboardFlags/${RUN}`).update({ reason: 'pilot' }));
  });
});

// ---- dashboard/ (notes, frozen datasets, surveys) ------------------------------------------------------------------

const DASHBOARD_PATHS = ['dashboard', 'dashboard/notes', `dashboard/notes/${RUN}`, 'dashboard/frozen', 'dashboard/surveys',
  `dashboard/surveys/${DS}`, 'dashboard/surveyActive', 'dashboard/surveyActiveHistory'];

describe('D1. readers can read dashboard/; non-readers, unverified and unauthenticated cannot', () => {
  it.each(DASHBOARD_PATHS)('%s', async (path) => {
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER2)).ref(path).once('value'));
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(READER, false)).ref(path).once('value'));
  });
});

describe('D2. nothing else under dashboard/ is writable, and dashboard/ cannot be replaced or deleted', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['an unknown child', (c) => db(c).ref('dashboard/labelDefs/x').set({ name: 'x' })],
    ['a value on dashboard/ itself', (c) => db(c).ref('dashboard').set({ notes: {} })],
    ['remove() dashboard/', (c) => db(c).ref('dashboard').remove()],
    ['remove() all notes', (c) => db(c).ref('dashboard/notes').remove()],
    ['remove() all frozen datasets', (c) => db(c).ref('dashboard/frozen').remove()],
    ['remove() all surveys', (c) => db(c).ref('dashboard/surveys').remove()],
    ['remove() all active pointers', (c) => db(c).ref('dashboard/surveyActive').remove()],
    ['remove() all active history', (c) => db(c).ref('dashboard/surveyActiveHistory').remove()],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(`dashboard/notes/${RUN}/${NOTE_ID}`)).toEqual(SEEDED_NOTE);
    expect(await serverValue(`dashboard/surveyActive/SUS/datasetId`)).toBe(DS);
  });
});

// ---- Notes (dashboard/notes/<runId>/<noteId>, D2) ------------------------------------------------------------------

const note = (extra: Record<string, unknown> = {}, email = READER.email) => ({ text: 'Headset slipped during M3.', by: email, atMs: TS, ...extra });
const NEW_NOTE = pid('note2');

describe('N1. a reader adds a note to an existing run', () => {
  it.each([['short', 'x'], ['1000 characters', 'x'.repeat(1000)]])('%s', async (_, text) => {
    await assertSucceeds(db(as(READER2)).ref(`dashboard/notes/${RUN_DONE}/${NEW_NOTE}`).set(note({ text }, READER2.email)));
    expect(await serverValue(`dashboard/notes/${RUN_DONE}/${NEW_NOTE}`)).toMatchObject({ text, by: READER2.email });
  });
  it('through a root update (the writer\'s call), next to the seeded note', async () => {
    await assertSucceeds(db(as(READER)).ref().update({ [`dashboard/notes/${RUN}/${NEW_NOTE}`]: note() }));
    expect(Object.keys((await serverValue(`dashboard/notes/${RUN}`)) as object)).toHaveLength(2);
  });
});

describe('N2. notes are write-once and never deleted', () => {
  const path = `dashboard/notes/${RUN}/${NOTE_ID}`;
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite with a valid note', (c) => db(c).ref(path).set(note())],
    ['overwrite through a root update', (c) => db(c).ref().update({ [path]: note() })],
    ['edit the text', (c) => db(c).ref(`${path}/text`).set('edited')],
    ['remove() the note', (c) => db(c).ref(path).remove()],
    ['update with null', (c) => db(c).ref().update({ [path]: null })],
    ['remove() the run\'s notes', (c) => db(c).ref(`dashboard/notes/${RUN}`).remove()],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(path)).toEqual(SEEDED_NOTE);
  });
});

describe('N3. invalid notes are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['by = someone else', note({}, READER2.email)],
    ['client time', note({ atMs: Date.now() })],
    ['text 1001 characters', note({ text: 'x'.repeat(1001) })],
    ['text empty', note({ text: '' })],
    ['text not a string', note({ text: 5 })],
    ['text missing', { by: READER.email, atMs: TS }],
    ['by missing', { text: 'x', atMs: TS }],
    ['extra key', note({ participantName: 'Jane' })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref(`dashboard/notes/${RUN_DONE}/${NEW_NOTE}`).set(value));
    expect(await serverValue(`dashboard/notes/${RUN_DONE}`)).toBeNull();
  });
  it('a run not in virle/runs, or a key that is not a push id, is denied', async () => {
    await assertFails(db(as(READER)).ref(`dashboard/notes/${NO_RUN}/${NEW_NOTE}`).set(note()));
    await assertFails(db(as(READER)).ref(`dashboard/notes/${RUN_DONE}_01/${NEW_NOTE}`).set(note()));
    await assertFails(db(as(READER)).ref(`dashboard/notes/${RUN_DONE}/short`).set(note()));
  });
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['reader with unverified email', () => as(READER, false), READER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
  ])('%s cannot add a note', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref(`dashboard/notes/${RUN_DONE}/${NEW_NOTE}`).set(note({}, email)));
    expect(await headset('PUT', `dashboard/notes/${RUN_DONE}/${NEW_NOTE}`, note({}, email))).toBe(401);
    expect(await headset('DELETE', `dashboard/notes/${RUN}/${NOTE_ID}`)).toBe(401);
    expect(await serverValue(`dashboard/notes/${RUN_DONE}`)).toBeNull();
  });
});

// ---- Frozen datasets (dashboard/frozen/<YYYY-MM-DD>_<pushId>, C5) --------------------------------------------------

const frozen = (extra: Record<string, unknown> = {}, email = READER.email) => ({ ...SEEDED_FROZEN, by: email, atMs: TS, ...extra });
const NEW_FROZEN = `2026-12-12_${pid('frozen2')}`;

describe('F1. a reader freezes a dataset', () => {
  it('a valid record', async () => {
    await assertSucceeds(db(as(READER2)).ref().update({ [`dashboard/frozen/${NEW_FROZEN}`]: frozen({}, READER2.email) }));
    expect(await serverValue(`dashboard/frozen/${NEW_FROZEN}`)).toMatchObject({ by: READER2.email, rawSha256: SHA });
  });
  it('a CSV of exactly 2,000,000 characters', async () => {
    await assertSucceeds(db(as(READER)).ref(`dashboard/frozen/${NEW_FROZEN}`).set(frozen({ analysisCsv: 'x'.repeat(2_000_000) })));
  });
});

describe('F2. frozen datasets are write-once and never deleted', () => {
  const path = `dashboard/frozen/${FROZEN_ID}`;
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite with a valid record', (c) => db(c).ref(path).set(frozen())],
    ['edit the CSV', (c) => db(c).ref(`${path}/analysisCsv`).set('x')],
    ['remove() it', (c) => db(c).ref(path).remove()],
    ['update with null', (c) => db(c).ref().update({ [path]: null })],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(path)).toEqual(SEEDED_FROZEN);
  });
});

describe('F3. invalid frozen records are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['by = someone else', frozen({}, READER2.email)],
    ['client time', frozen({ atMs: Date.now() })],
    ['CSV 2,000,001 characters', frozen({ analysisCsv: 'x'.repeat(2_000_001) })],
    ['CSV empty', frozen({ analysisCsv: '' })],
    ['rawSha256 upper case', frozen({ rawSha256: 'A'.repeat(64) })],
    ['rawSha256 63 characters', frozen({ rawSha256: 'a'.repeat(63) })],
    ['dashboardVersion 101 characters', frozen({ dashboardVersion: 'v'.repeat(101) })],
    ['rulesVersion missing', { ...frozen(), rulesVersion: null }],
    ['extra key (the raw JSON)', frozen({ raw: '{}' })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref(`dashboard/frozen/${NEW_FROZEN}`).set(value));
    expect(await serverValue(`dashboard/frozen/${NEW_FROZEN}`)).toBeNull();
  });
  it.each(['2026-12-12', pid('frozen2'), `26-12-12_${pid('frozen2')}`, `2026-12-12_short`])('id %s is denied', async (id) => {
    await assertFails(db(as(READER)).ref(`dashboard/frozen/${id}`).set(frozen()));
  });
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
  ])('%s cannot freeze', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref(`dashboard/frozen/${NEW_FROZEN}`).set(frozen({}, email)));
    expect(await headset('PUT', `dashboard/frozen/${NEW_FROZEN}`, frozen({}, email))).toBe(401);
    expect(await headset('DELETE', `dashboard/frozen/${FROZEN_ID}`)).toBe(401);
  });
});

// ---- Surveys (dashboard/surveys/<datasetId>, dashboard/surveyActive/<instrument> + history, D4) --------------------

const NEW_DS = pid('dsSUS2');
const survey = (extra: Record<string, unknown> = {}, email = READER.email) => ({
  name: 'SUS wave 2', instrument: 'SUS', by: email, atMs: TS, columns: SURVEY_COLUMNS,
  rows: { user12: { c00: 80, c01: 'B' }, user13: { c00: 65 }, '0013': { c01: 'A' } }, ...extra,
});
const pointer = (datasetId: string, extra: Record<string, unknown> = {}, email = READER.email) => ({ datasetId, by: email, atMs: TS, ...extra });
/** The upload the writer makes (src/data/surveys.ts): dataset + active pointer + history entry in one update. */
const uploadUpdate = (dsId: string, ds: Record<string, unknown>, instrument = 'SUS', entryId = pid('hist2'), email = READER.email) => ({
  [`dashboard/surveys/${dsId}`]: ds,
  [`dashboard/surveyActive/${instrument}`]: pointer(dsId, {}, email),
  [`dashboard/surveyActiveHistory/${instrument}/${entryId}`]: pointer(dsId, {}, email),
});
const activateUpdate = (dsId: string, instrument = 'SUS', entryId = pid('hist2'), extra: Record<string, unknown> = {}) => ({
  [`dashboard/surveyActive/${instrument}`]: pointer(dsId, extra),
  [`dashboard/surveyActiveHistory/${instrument}/${entryId}`]: pointer(dsId, extra),
});

describe('V1. a reader uploads a survey dataset and makes it active', () => {
  it('dataset + active pointer + history in one update', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(uploadUpdate(NEW_DS, survey({}, READER2.email), 'SUS', pid('hist2'), READER2.email)));
    expect(await serverValue('dashboard/surveyActive/SUS')).toMatchObject({ datasetId: NEW_DS, by: READER2.email });
    expect(await serverValue(`dashboard/surveys/${NEW_DS}/rows/user12`)).toEqual({ c00: 80, c01: 'B' });
    expect(Object.keys((await serverValue('dashboard/surveyActiveHistory/SUS')) as object)).toHaveLength(2);
  });
  it('a new instrument (first upload creates its pointer)', async () => {
    await assertSucceeds(db(as(READER)).ref().update(uploadUpdate(NEW_DS, survey({ instrument: 'NASA-TLX' }), 'NASA-TLX')));
  });
  it('a dataset alone (not made active)', async () => {
    await assertSucceeds(db(as(READER)).ref(`dashboard/surveys/${NEW_DS}`).set(survey()));
    expect(await serverValue('dashboard/surveyActive/SUS/datasetId')).toBe(DS);
  });
  it('60 columns (c00–c59), 40-character categories, a note on the pointer', async () => {
    const columns = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`c${String(i).padStart(2, '0')}`, { label: `Q${i + 1}`, type: i === 59 ? 'category' : 'number' }]));
    const row = Object.fromEntries(Object.keys(columns).map((k, i) => [k, i === 59 ? 'x'.repeat(40) : i]));
    await assertSucceeds(db(as(READER)).ref().update({
      [`dashboard/surveys/${NEW_DS}`]: survey({ columns, rows: { user12: row } }),
      [`dashboard/surveyActive/SUS`]: pointer(NEW_DS, { note: 'n'.repeat(200) }),
      [`dashboard/surveyActiveHistory/SUS/${pid('hist2')}`]: pointer(NEW_DS, { note: 'n'.repeat(200) }),
    }));
  });
  it('switching back to an older dataset of the same instrument (pointer + history)', async () => {
    await assertSucceeds(db(as(READER)).ref().update(activateUpdate(DS_OLD)));
    expect(await serverValue('dashboard/surveyActive/SUS/datasetId')).toBe(DS_OLD);
  });
});

describe('V2. datasets, pointers and history are never overwritten in place or deleted', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite a dataset', (c) => db(c).ref(`dashboard/surveys/${DS}`).set(survey())],
    ['re-upload under the same id', (c) => db(c).ref().update(uploadUpdate(DS, survey()))],
    ['add a row to a dataset', (c) => db(c).ref(`dashboard/surveys/${DS}/rows/user99`).set({ c00: 1 })],
    ['change one cell', (c) => db(c).ref(`dashboard/surveys/${DS}/rows/user12/c00`).set(1)],
    ['rename a dataset', (c) => db(c).ref(`dashboard/surveys/${DS}/name`).set('renamed')],
    ['remove() a dataset', (c) => db(c).ref(`dashboard/surveys/${DS}`).remove()],
    ['remove() one row', (c) => db(c).ref(`dashboard/surveys/${DS}/rows/user12`).remove()],
    ['remove() the active pointer', (c) => db(c).ref('dashboard/surveyActive/SUS').remove()],
    ['update the pointer with null', (c) => db(c).ref().update({ 'dashboard/surveyActive/SUS': null })],
    ['overwrite a history entry', (c) => db(c).ref(`dashboard/surveyActiveHistory/SUS/${pid('hist1')}`).set(pointer(DS_OLD))],
    ['remove() a history entry', (c) => db(c).ref(`dashboard/surveyActiveHistory/SUS/${pid('hist1')}`).remove()],
    ['partial pointer write keeping the old author / time', (c) => db(c).ref('dashboard/surveyActive/SUS/datasetId').set(DS_OLD)],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(`dashboard/surveys/${DS}/rows/user12`)).toEqual({ c00: 72.5, c01: 'A' });
    expect(await serverValue('dashboard/surveyActive/SUS/datasetId')).toBe(DS);
    expect(await serverValue(`dashboard/surveyActiveHistory/SUS/${pid('hist1')}/datasetId`)).toBe(DS);
  });
});

describe('V3. invalid datasets are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['by = someone else', survey({}, READER2.email)],
    ['client time', survey({ atMs: Date.now() })],
    ['extra key (an email column)', survey({ emails: { user12: 'a@b.c' } })],
    ['name empty', survey({ name: '' })],
    ['name 81 characters', survey({ name: 'n'.repeat(81) })],
    ['instrument with a space', survey({ instrument: 'NASA TLX' })],
    ['instrument 33 characters', survey({ instrument: 'I'.repeat(33) })],
    ['no columns', survey({ columns: null })],
    ['no rows', survey({ rows: null })],
    ['column key c60 (a 61st column)', survey({ columns: { ...SURVEY_COLUMNS, c60: { label: 'x', type: 'number' } } })],
    ['column key named after the header', survey({ columns: { email: { label: 'Email', type: 'category' } } })],
    ['column type text', survey({ columns: { c00: { label: 'Comments', type: 'text' } } })],
    ['column label 81 characters', survey({ columns: { c00: { label: 'l'.repeat(81), type: 'number' } } })],
    ['column with an extra key', survey({ columns: { c00: { label: 'SUS', type: 'number', header: 'x' } } })],
    ['category cell 41 characters', survey({ rows: { user12: { c01: 'x'.repeat(41) } } })],
    ['category cell empty', survey({ rows: { user12: { c01: '' } } })],
    ['text in a number column', survey({ rows: { user12: { c00: '80' } } })],
    ['number in a category column', survey({ rows: { user12: { c01: 1 } } })],
    ['boolean cell', survey({ rows: { user12: { c00: true } } })],
    ['nested cell', survey({ rows: { user12: { c00: { v: 1 } } } })],
    ['cell for a column that is not defined', survey({ rows: { user12: { c05: 1 } } })],
    ['row key with upper case (not normalized)', survey({ rows: { User12: { c00: 1 } } })],
    ['row key with a space', survey({ rows: { 'user 12': { c00: 1 } } })],
    ['row key 65 characters', survey({ rows: { ['u'.repeat(65)]: { c00: 1 } } })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(uploadUpdate(NEW_DS, value)));
    await assertFails(db(as(READER)).ref(`dashboard/surveys/${NEW_DS}`).set(value));
    expect(await serverValue(`dashboard/surveys/${NEW_DS}`)).toBeNull();
    expect(await serverValue('dashboard/surveyActive/SUS/datasetId')).toBe(DS);
  });
  it('a dataset id that is not a push id is denied', async () => {
    await assertFails(db(as(READER)).ref('dashboard/surveys/sus-wave-2').set(survey()));
  });
});

describe('V4. invalid active pointers are denied', () => {
  it.each<[string, string, Record<string, unknown>, string?]>([
    ['a dataset that does not exist', pid('missing'), {}],
    ['a dataset of another instrument', DS_UEQ, {}],
    ['forged by', DS_OLD, { by: READER2.email }],
    ['client time', DS_OLD, { atMs: Date.now() }],
    ['extra key', DS_OLD, { archived: true }],
    ['note 201 characters', DS_OLD, { note: 'n'.repeat(201) }],
    ['datasetId not a string', DS_OLD, { datasetId: 5 }],
    ['instrument key with a space', DS_OLD, {}, 'NASA TLX'],
  ])('%s: pointer + history, pointer alone, history alone', async (_, dsId, extra, instrument = 'SUS') => {
    const value = pointer(dsId, extra);
    await assertFails(db(as(READER)).ref().update({ [`dashboard/surveyActive/${instrument}`]: value, [`dashboard/surveyActiveHistory/${instrument}/${pid('hist2')}`]: value }));
    await assertFails(db(as(READER)).ref(`dashboard/surveyActive/${instrument}`).set(value));
    await assertFails(db(as(READER)).ref(`dashboard/surveyActiveHistory/${instrument}/${pid('hist2')}`).set(value));
    expect(await serverValue('dashboard/surveyActive/SUS/datasetId')).toBe(DS);
  });
  it('an upload whose pointer sits under another instrument is denied', async () => {
    await assertFails(db(as(READER)).ref().update(uploadUpdate(NEW_DS, survey(), 'UEQ')));
    await assertFails(db(as(READER)).ref().update({ [`dashboard/surveys/${NEW_DS}`]: survey(), 'dashboard/surveyActive/UEQ': pointer(NEW_DS) }));
    await assertFails(db(as(READER)).ref().update({ [`dashboard/surveys/${NEW_DS}`]: survey(), [`dashboard/surveyActiveHistory/UEQ/${pid('hist2')}`]: pointer(NEW_DS) }));
  });
  it('a history key that is not a push id is denied', async () => {
    await assertFails(db(as(READER)).ref().update(activateUpdate(DS_OLD, 'SUS', 'h1')));
    await assertFails(db(as(READER)).ref('dashboard/surveyActiveHistory/SUS/h1').set(pointer(DS_OLD)));
  });
  it('the update is atomic: a bad dataset also rejects the pointer and history', async () => {
    await assertFails(db(as(READER)).ref().update(uploadUpdate(NEW_DS, survey({ rows: { user12: { c00: 'bad' } } }))));
    expect(await serverValue('dashboard/surveyActive/SUS/datasetId')).toBe(DS);
    expect(Object.keys((await serverValue('dashboard/surveyActiveHistory/SUS')) as object)).toHaveLength(1);
  });
});

describe('V5. non-readers and unauthenticated cannot upload or switch surveys', () => {
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['reader with unverified email', () => as(READER, false), READER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
  ])('%s', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref().update(uploadUpdate(NEW_DS, survey({}, email), 'SUS', pid('hist2'), email)));
    await assertFails(db(ctx()).ref(`dashboard/surveys/${NEW_DS}`).set(survey({}, email)));
    await assertFails(db(ctx()).ref('dashboard/surveyActive/SUS').set(pointer(DS_OLD, {}, email)));
    expect(await headset('PUT', `dashboard/surveys/${NEW_DS}`, survey({}, email))).toBe(401);
    expect(await headset('PATCH', 'dashboard/surveyActive/SUS', { datasetId: DS_OLD })).toBe(401);
    expect(await headset('DELETE', `dashboard/surveys/${DS}`)).toBe(401);
    expect(await serverValue(`dashboard/surveys/${NEW_DS}`)).toBeNull();
  });
});

// ---- Unchanged next to dashboard/ ----------------------------------------------------------------------------------

describe('U1. headsets and the existing dashboard writes are unaffected by dashboard/', () => {
  it('headset PATCH of a run and a scene row, and the counter PUT, are still allowed', async () => {
    const id = '20261211T120000Z_0e0f';
    expect(await headset('PATCH', `virle/runs/${id}`, { runId: id, participantId: 'User41', environment: 'device', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${id}_01`, { runId: id, scene: 'SocialIssues', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/runs/${RUN}`, { lastActivityUtc: '2026-12-11T12:01:00Z' })).toBe(200);
    expect(await headset('PUT', 'virle/userCounter', 30)).toBe(200);
    expect(await serverValue('virle/userCounter')).toBe(30);
    expect(await serverValue(`dashboard/notes/${RUN}/${NOTE_ID}`)).toEqual(SEEDED_NOTE);
  });
  it('a flag and a status override are still allowed', async () => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid())));
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN_DONE, okStatus())));
  });
  it('a dashboard/ write cannot carry a virle/ or another node\'s write in the same update', async () => {
    await assertFails(db(as(READER)).ref().update({ [`dashboard/notes/${RUN_DONE}/${NEW_NOTE}`]: note(), [`virle/runs/${RUN_DONE}/status`]: 'quit_early' }));
    await assertFails(db(as(READER)).ref().update({ ...uploadUpdate(NEW_DS, survey()), 'dashboardReaders/mallory@example,com': true }));
    expect(await serverValue(`dashboard/notes/${RUN_DONE}`)).toBeNull();
    expect(await serverValue(`virle/runs/${RUN_DONE}/status`)).toBe('completed');
  });
});

// ---- D5 viewer accounts (dashboardViewers/, dashboard/summary/latest, dashboard/summaryHistory/<pushId>) ----------

const summary = (extra: Record<string, unknown> = {}, email = READER.email) => ({ ...SEEDED_SUMMARY, by: email, atMs: TS, ...extra });
const NEW_SUMMARY_HIST = pid('sum2');
/** The one write of "Publish summary for viewers" (src/data/summary.ts): latest + a history entry in one root update. */
const publishUpdate = (value: Record<string, unknown>, entryId = NEW_SUMMARY_HIST) => ({
  'dashboard/summary/latest': value, [`dashboard/summaryHistory/${entryId}`]: value,
});
const SUMMARY_PATHS = ['dashboard/summary', 'dashboard/summary/latest', 'dashboard/summary/latest/json', 'dashboard/summaryHistory', `dashboard/summaryHistory/${SUMMARY_HIST}`];

describe('W1. viewers and readers read the summary and its history; a viewer reads their own entry', () => {
  it.each(SUMMARY_PATHS)('%s', async (path) => {
    await assertSucceeds(db(as(VIEWER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER2)).ref(path).once('value'));
  });
  it('the viewer reads back the published record unchanged', async () => {
    const snap = await db(as(VIEWER)).ref('dashboard/summary/latest').once('value');
    expect(snap.val()).toEqual(SEEDED_SUMMARY);
  });
  it('own dashboardViewers entry: true for the viewer, null (allowed) for anyone else signed in and verified', async () => {
    expect((await assertSucceeds(db(as(VIEWER)).ref(`dashboardViewers/${VIEWER_KEY}`).once('value'))).val()).toBe(true);
    expect((await assertSucceeds(db(as(READER)).ref('dashboardViewers/jane,q,doe@example,com').once('value'))).val()).toBeNull();
    expect((await assertSucceeds(db(as(STRANGER)).ref('dashboardViewers/mallory@example,com').once('value'))).val()).toBeNull();
  });
});

describe('W2. a viewer is denied every participant-level and team node', () => {
  it.each([
    'virle', 'virle/runs', `virle/runs/${RUN}`, `virle/runs/${RUN}/participantId`, `virle/${GROUP}`, `virle/${GROUP}/${RUN_DONE}_01`,
    'dashboardFlags', `dashboardFlags/${RUN}`, 'dashboardFlagHistory', `dashboardFlagHistory/${RUN}`,
    'dashboardStatus', `dashboardStatus/${RUN}`, 'dashboardStatusHistory', `dashboardStatusHistory/${RUN}`,
    'dashboard', 'dashboard/notes', `dashboard/notes/${RUN}`, `dashboard/notes/${RUN}/${NOTE_ID}`,
    'dashboard/surveys', `dashboard/surveys/${DS}`, `dashboard/surveys/${DS}/rows`, 'dashboard/surveyActive', 'dashboard/surveyActiveHistory',
    'dashboard/frozen', `dashboard/frozen/${FROZEN_ID}`, `dashboard/frozen/${FROZEN_ID}/analysisCsv`,
    'dashboardReaders', 'dashboardViewers', 'dashboardViewers/someone,else@uni,edu', 'modules',
  ])('%s', async (path) => {
    await assertFails(db(as(VIEWER)).ref(path).once('value'));
  });
});

describe('W3. a viewer cannot write anything of the dashboard\'s', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['publish a summary (latest + history)', (c) => db(c).ref().update(publishUpdate(summary({}, VIEWER.email)))],
    ['replace latest', (c) => db(c).ref('dashboard/summary/latest').set(summary({}, VIEWER.email))],
    ['a history entry alone', (c) => db(c).ref(`dashboard/summaryHistory/${NEW_SUMMARY_HIST}`).set(summary({}, VIEWER.email))],
    ['delete latest', (c) => db(c).ref('dashboard/summary/latest').remove()],
    ['their own viewer entry', (c) => db(c).ref(`dashboardViewers/${VIEWER_KEY}`).set(false)],
    ['add themselves as a reader', (c) => db(c).ref('dashboardReaders/ada,lovelace@uni,edu').set(true)],
    ['a note', (c) => db(c).ref(`dashboard/notes/${RUN}/${pid('noteV')}`).set({ text: 'x', by: VIEWER.email, atMs: TS })],
    ['a flag', (c) => db(c).ref().update(flagUpdate(RUN, valid(VIEWER.email)))],
    ['a status override', (c) => db(c).ref().update(statusUpdate(RUN, okStatus({}, VIEWER.email)))],
  ])('%s', async (_, write) => {
    await assertFails(write(as(VIEWER)));
    expect(await serverValue('dashboard/summary/latest')).toEqual(SEEDED_SUMMARY);
    expect(await serverValue(`dashboardViewers/${VIEWER_KEY}`)).toBe(true);
    expect(await serverValue('dashboardReaders/ada,lovelace@uni,edu')).toBeNull();
  });
});

describe('W4. a reader publishes the summary', () => {
  it('latest + history in one root update (the writer\'s call); the older history entry stays', async () => {
    const json = JSON.stringify({ schema: 1, totals: { participants: { value: 18, n: 18, suppressed: false } } });
    await assertSucceeds(db(as(READER2)).ref().update(publishUpdate(summary({ json }, READER2.email))));
    expect(await serverValue('dashboard/summary/latest')).toMatchObject({ by: READER2.email, json });
    expect(await serverValue(`dashboard/summaryHistory/${NEW_SUMMARY_HIST}`)).toMatchObject({ by: READER2.email, json });
    expect(await serverValue(`dashboard/summaryHistory/${SUMMARY_HIST}`)).toEqual(SEEDED_SUMMARY);
    // and the viewer sees the new one
    expect((await db(as(VIEWER)).ref('dashboard/summary/latest/json').once('value')).val()).toBe(json);
  });
  it('a JSON of exactly 200,000 characters', async () => {
    await assertSucceeds(db(as(READER)).ref().update(publishUpdate(summary({ json: 'x'.repeat(200_000) }))));
  });
});

describe('W5. history is write-once; latest and history are never deleted', () => {
  const path = `dashboard/summaryHistory/${SUMMARY_HIST}`;
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite a history entry with a valid record', (c) => db(c).ref(path).set(summary())],
    ['edit a history entry\'s JSON', (c) => db(c).ref(`${path}/json`).set('{}')],
    ['remove() a history entry', (c) => db(c).ref(path).remove()],
    ['publish over an existing history key', (c) => db(c).ref().update(publishUpdate(summary(), SUMMARY_HIST))],
    ['remove() latest', (c) => db(c).ref('dashboard/summary/latest').remove()],
    ['update latest with null', (c) => db(c).ref().update({ 'dashboard/summary/latest': null })],
    ['remove() dashboard/summary', (c) => db(c).ref('dashboard/summary').remove()],
    ['remove() dashboard/summaryHistory', (c) => db(c).ref('dashboard/summaryHistory').remove()],
    ['set dashboard/summary as a whole', (c) => db(c).ref('dashboard/summary').set({ latest: summary() })],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    expect(await serverValue(path)).toEqual(SEEDED_SUMMARY);
    expect(await serverValue('dashboard/summary/latest')).toEqual(SEEDED_SUMMARY);
  });
});

describe('W6. invalid summary records are denied (latest and history alike)', () => {
  it.each<[string, Record<string, unknown>]>([
    ['by = someone else', summary({}, READER2.email)],
    ['client time', summary({ atMs: Date.now() })],
    ['JSON 200,001 characters', summary({ json: 'x'.repeat(200_001) })],
    ['JSON 1 character', summary({ json: '{' })],
    ['JSON not a string', summary({ json: 42 })],
    ['schema 2', summary({ schema: 2 })],
    ['dashboardVersion 101 characters', summary({ dashboardVersion: 'v'.repeat(101) })],
    ['rulesVersion missing', { ...summary(), rulesVersion: null }],
    ['extra key (participant rows)', summary({ rows: { user12: 1 } })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(publishUpdate(value)));
    await assertFails(db(as(READER)).ref('dashboard/summary/latest').set(value));
    await assertFails(db(as(READER)).ref(`dashboard/summaryHistory/${NEW_SUMMARY_HIST}`).set(value));
    expect(await serverValue('dashboard/summary/latest')).toEqual(SEEDED_SUMMARY);
    expect(await serverValue(`dashboard/summaryHistory/${NEW_SUMMARY_HIST}`)).toBeNull();
  });
  it.each(['2026-12-12', 'short', `${pid('sum3')}x`])('history key %s is denied', async (key) => {
    await assertFails(db(as(READER)).ref(`dashboard/summaryHistory/${key}`).set(summary()));
  });
  it('the update is atomic: a bad history entry also rejects latest', async () => {
    await assertFails(db(as(READER)).ref().update({ 'dashboard/summary/latest': summary({ json: '{"a":1}' }), [`dashboard/summaryHistory/${NEW_SUMMARY_HIST}`]: summary({ schema: 2 }) }));
    expect(await serverValue('dashboard/summary/latest')).toEqual(SEEDED_SUMMARY);
  });
});

describe('W7. a user on neither list, unauthenticated, or a viewer with an unverified email is denied everything', () => {
  it.each([...SUMMARY_PATHS, 'virle', 'dashboard', 'dashboardViewers', `dashboardViewers/${VIEWER_KEY}`])('read %s', async (path) => {
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(VIEWER, false)).ref(path).once('value'));
  });
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
  ])('%s cannot publish, add themselves as a viewer, or delete', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref().update(publishUpdate(summary({}, email))));
    await assertFails(db(ctx()).ref('dashboardViewers/mallory@example,com').set(true));
    expect(await headset('PUT', 'dashboard/summary/latest', summary({}, email))).toBe(401);
    expect(await headset('PUT', 'dashboardViewers/mallory@example,com', true)).toBe(401);
    expect(await headset('DELETE', `dashboard/summaryHistory/${SUMMARY_HIST}`)).toBe(401);
    expect(await headset('DELETE', 'dashboardViewers')).toBe(401);
    expect(await serverValue('dashboardViewers')).toEqual({ [VIEWER_KEY]: true, 'someone,else@uni,edu': true });
  });
});

describe('W8. removing the viewer entry (console) revokes the summary read', () => {
  it('denied once the key is gone or not true', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await ctx.database().ref(`dashboardViewers/${VIEWER_KEY}`).set('yes'); });
    await assertFails(db(as(VIEWER)).ref('dashboard/summary/latest').once('value'));
    await env.withSecurityRulesDisabled(async (ctx) => { await ctx.database().ref(`dashboardViewers/${VIEWER_KEY}`).remove(); });
    await assertFails(db(as(VIEWER)).ref('dashboard/summary/latest').once('value'));
  });
});

describe('W9. headsets and the existing dashboard writes are unaffected by the viewer nodes', () => {
  it('headset PATCH of a run and a scene row, and the counter PUT, are still allowed', async () => {
    const id = '20261212T120000Z_0f10';
    expect(await headset('PATCH', `virle/runs/${id}`, { runId: id, participantId: 'User42', environment: 'device', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${id}_01`, { runId: id, scene: 'SocialIssues', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PUT', 'virle/userCounter', 30)).toBe(200);
    expect(await serverValue('virle/userCounter')).toBe(30);
  });
  it('readers still read everything; a flag, a status override, a note still work', async () => {
    for (const path of ['virle', 'dashboardFlags', 'dashboardStatus', 'dashboard']) await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid())));
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN_DONE, okStatus())));
    await assertSucceeds(db(as(READER)).ref(`dashboard/notes/${RUN_DONE}/${pid('noteW')}`).set({ text: 'x', by: READER.email, atMs: TS }));
  });
  it('a summary publish cannot carry a virle/, reader-list or viewer-list write in the same update', async () => {
    await assertFails(db(as(READER)).ref().update({ ...publishUpdate(summary()), [`virle/runs/${RUN_DONE}/status`]: 'quit_early' }));
    await assertFails(db(as(READER)).ref().update({ ...publishUpdate(summary()), 'dashboardViewers/mallory@example,com': true }));
    await assertFails(db(as(READER)).ref().update({ ...publishUpdate(summary()), 'dashboardReaders/mallory@example,com': true }));
    expect(await serverValue(`dashboard/summaryHistory/${NEW_SUMMARY_HIST}`)).toBeNull();
    expect(await serverValue(`virle/runs/${RUN_DONE}/status`)).toBe('completed');
  });
});

// ---- Custom labels (dashboard/labelDefs, labelDefHistory, sessionLabels, sessionLabelHistory; PLAN.md §14) --------
// The writer (src/data/labels.ts) makes two kinds of root update: a def + its history entry, and an assignment + its
// history entry. Nothing is ever deleted: a def is archived, an assignment is switched off.

const NEW_LABEL = pid('labelNew');
const NEW_HIST = pid('histNew');
const labelDef = (extra: Record<string, unknown> = {}, email = READER.email) => ({ name: 'Needs review', color: 'amber', archived: false, by: email, atMs: TS, ...extra });
const labelAssign = (extra: Record<string, unknown> = {}, email = READER.email) => ({ on: true, by: email, atMs: TS, ...extra });
/** saveLabelDef(): the def + one history entry (the same record). */
const defUpdate = (id: string, value: Record<string, unknown>, entryId = NEW_HIST) => ({
  [`dashboard/labelDefs/${id}`]: value, [`dashboard/labelDefHistory/${id}/${entryId}`]: value,
});
/** setSessionLabel(): the assignment + one history entry ({ labelId, ...assignment }). */
const assignUpdate = (runId: string, labelId: string, value: Record<string, unknown>, entryId = NEW_HIST, histExtra: Record<string, unknown> = {}) => ({
  [`dashboard/sessionLabels/${runId}/${labelId}`]: value, [`dashboard/sessionLabelHistory/${runId}/${entryId}`]: { labelId, ...value, ...histExtra },
});
const LABEL_PATHS = [
  'dashboard/labelDefs', `dashboard/labelDefs/${LABEL_A}`, `dashboard/labelDefs/${LABEL_A}/name`,
  'dashboard/labelDefHistory', `dashboard/labelDefHistory/${LABEL_A}`, `dashboard/labelDefHistory/${LABEL_A}/${DEF_HIST}`,
  'dashboard/sessionLabels', `dashboard/sessionLabels/${RUN}`, `dashboard/sessionLabels/${RUN}/${LABEL_A}`,
  'dashboard/sessionLabelHistory', `dashboard/sessionLabelHistory/${RUN}`, `dashboard/sessionLabelHistory/${RUN}/${ASSIGN_HIST}`,
];
async function labelsUnchanged(): Promise<void> {
  expect(await serverValue(`dashboard/labelDefs/${LABEL_A}`)).toEqual(SEEDED_DEF);
  expect(await serverValue(`dashboard/labelDefs/${LABEL_OLD}`)).toEqual(SEEDED_OLD_DEF);
  expect(await serverValue(`dashboard/labelDefHistory/${LABEL_A}/${DEF_HIST}`)).toEqual(SEEDED_DEF);
  expect(await serverValue(`dashboard/sessionLabels/${RUN}/${LABEL_A}`)).toEqual(SEEDED_ASSIGN);
  expect(await serverValue(`dashboard/sessionLabelHistory/${RUN}/${ASSIGN_HIST}`)).toEqual({ labelId: LABEL_A, ...SEEDED_ASSIGN });
}

describe('L1. readers read every label node; non-readers, unverified, unauthenticated and viewers cannot', () => {
  it.each(LABEL_PATHS)('%s', async (path) => {
    await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await assertSucceeds(db(as(READER2)).ref(path).once('value'));
    await assertFails(db(as(STRANGER)).ref(path).once('value'));
    await assertFails(db(anon()).ref(path).once('value'));
    await assertFails(db(as(READER, false)).ref(path).once('value'));
    await assertFails(db(as(VIEWER)).ref(path).once('value'));
  });
  it('the viewer still reads the summary, and only the summary', async () => {
    await assertSucceeds(db(as(VIEWER)).ref('dashboard/summary/latest').once('value'));
    await assertFails(db(as(VIEWER)).ref('dashboard').once('value'));
  });
});

describe('L2. a reader creates, renames, recolours and archives a def (def + history in one update)', () => {
  it('create, with and without a description', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(defUpdate(NEW_LABEL, labelDef({}, READER2.email))));
    expect(await serverValue(`dashboard/labelDefs/${NEW_LABEL}`)).toMatchObject({ name: 'Needs review', color: 'amber', archived: false, by: READER2.email });
    expect(Object.keys((await serverValue(`dashboard/labelDefHistory/${NEW_LABEL}`)) as object)).toEqual([NEW_HIST]);
    await assertSucceeds(db(as(READER)).ref().update(defUpdate(pid('labelNew2'), labelDef({ description: 'd'.repeat(200), name: 'n'.repeat(40) }))));
  });
  it.each(['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'purple'])('colour %s', async (color) => {
    await assertSucceeds(db(as(READER)).ref().update(defUpdate(NEW_LABEL, labelDef({ color }))));
  });
  it.each<[string, Record<string, unknown>]>([
    ['rename', { name: 'Pilot cohort (2025)' }],
    ['recolour', { color: 'purple' }],
    ['change the description', { description: 'First 12 participants' }],
    ['drop the description (the whole record is replaced)', { description: null }],
    ['archive', { archived: true }],
  ])('%s keeps the id, adds a history entry and keeps the old one', async (_, patch) => {
    const value = Object.fromEntries(Object.entries({ ...SEEDED_DEF, by: READER2.email, atMs: TS, ...patch }).filter(([, v]) => v !== null));
    await assertSucceeds(db(as(READER2)).ref().update(defUpdate(LABEL_A, value)));
    const v = (await serverValue(`dashboard/labelDefs/${LABEL_A}`)) as Record<string, unknown>;
    expect(v).toMatchObject(Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== null)));
    if (patch.description === null) expect(v.description).toBeUndefined();
    expect(await serverValue(`dashboard/labelDefHistory/${LABEL_A}/${DEF_HIST}`)).toEqual(SEEDED_DEF);
    expect(Object.keys((await serverValue(`dashboard/labelDefHistory/${LABEL_A}`)) as object)).toHaveLength(2);
    // Sessions keep the assignment whatever happens to the def.
    expect(await serverValue(`dashboard/sessionLabels/${RUN}/${LABEL_A}`)).toEqual(SEEDED_ASSIGN);
  });
  it('unarchive an archived def', async () => {
    await assertSucceeds(db(as(READER)).ref().update(defUpdate(LABEL_OLD, { ...SEEDED_OLD_DEF, atMs: TS, archived: false })));
    expect(await serverValue(`dashboard/labelDefs/${LABEL_OLD}/archived`)).toBe(false);
  });
});

describe('L3. a reader assigns and unassigns a label (assignment + history in one update)', () => {
  it('assign a label to a run, with and without a note', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(assignUpdate(RUN_DONE, LABEL_A, labelAssign({}, READER2.email))));
    expect(await serverValue(`dashboard/sessionLabels/${RUN_DONE}/${LABEL_A}`)).toMatchObject({ on: true, by: READER2.email });
    expect(await serverValue(`dashboard/sessionLabelHistory/${RUN_DONE}/${NEW_HIST}`)).toMatchObject({ labelId: LABEL_A, on: true });
    await assertSucceeds(db(as(READER)).ref().update(assignUpdate(RUN_DONE, LABEL_OLD, labelAssign({ note: 'n'.repeat(200) }), pid('histNew2'))));
  });
  it('unassign = on: false (a new record + history entry); the old history entry stays', async () => {
    await assertSucceeds(db(as(READER2)).ref().update(assignUpdate(RUN, LABEL_A, labelAssign({ on: false, note: 'wrong session' }, READER2.email))));
    expect(await serverValue(`dashboard/sessionLabels/${RUN}/${LABEL_A}`)).toMatchObject({ on: false, by: READER2.email, note: 'wrong session' });
    expect(await serverValue(`dashboard/sessionLabelHistory/${RUN}/${ASSIGN_HIST}`)).toEqual({ labelId: LABEL_A, ...SEEDED_ASSIGN });
    expect(Object.keys((await serverValue(`dashboard/sessionLabelHistory/${RUN}`)) as object)).toHaveLength(2);
  });
  it('re-assign after an unassign', async () => {
    await assertSucceeds(db(as(READER)).ref().update(assignUpdate(RUN, LABEL_A, labelAssign({ on: false }))));
    await assertSucceeds(db(as(READER)).ref().update(assignUpdate(RUN, LABEL_A, labelAssign({ on: true }), pid('histNew3'))));
    expect(await serverValue(`dashboard/sessionLabels/${RUN}/${LABEL_A}/on`)).toBe(true);
  });
  it('a def created first and assigned in a second update (what the picker\'s "Create" does)', async () => {
    await assertSucceeds(db(as(READER)).ref().update(defUpdate(NEW_LABEL, labelDef())));
    await assertSucceeds(db(as(READER)).ref().update(assignUpdate(RUN, NEW_LABEL, labelAssign(), pid('histNew4'))));
    expect(Object.keys((await serverValue(`dashboard/sessionLabels/${RUN}`)) as object).sort()).toEqual([LABEL_A, NEW_LABEL].sort());
  });
});

describe('L4. an assignment to a run that is not in virle/runs is denied', () => {
  it.each<[string, string]>([['missing run', NO_RUN], ['a scene-row key', `${RUN_DONE}_01`]])('%s', async (_, runId) => {
    await assertFails(db(as(READER)).ref().update(assignUpdate(runId, LABEL_A, labelAssign())));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabels/${runId}/${LABEL_A}`).set(labelAssign()));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabelHistory/${runId}/${NEW_HIST}`).set({ labelId: LABEL_A, ...labelAssign() }));
    expect(await serverValue(`dashboard/sessionLabels/${runId}`)).toBeNull();
    expect(await serverValue(`dashboard/sessionLabelHistory/${runId}`)).toBeNull();
  });
});

describe('L5. an assignment of a labelId that is not in dashboard/labelDefs is denied', () => {
  it('an unknown push id: assignment + history, the assignment alone, the history alone', async () => {
    const unknown = pid('labelNope');
    await assertFails(db(as(READER)).ref().update(assignUpdate(RUN, unknown, labelAssign())));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabels/${RUN}/${unknown}`).set(labelAssign()));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabelHistory/${RUN}/${NEW_HIST}`).set({ labelId: unknown, ...labelAssign() }));
    expect(await serverValue(`dashboard/sessionLabels/${RUN}/${unknown}`)).toBeNull();
  });
  it('a known assignment whose history names another, unknown labelId', async () => {
    await assertFails(db(as(READER)).ref().update(assignUpdate(RUN_DONE, LABEL_A, labelAssign(), NEW_HIST, { labelId: pid('labelNope') })));
    expect(await serverValue(`dashboard/sessionLabels/${RUN_DONE}`)).toBeNull();
  });
  it.each([`${LABEL_A}/name`, 'short', `${LABEL_A}x`])('history labelId %s (not a push id of a def) is denied', async (labelId) => {
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabelHistory/${RUN}/${NEW_HIST}`).set({ ...labelAssign(), labelId }));
  });
  it('a def and its first assignment in ONE update is denied (the def must already exist)', async () => {
    await assertFails(db(as(READER)).ref().update({ ...defUpdate(NEW_LABEL, labelDef()), ...assignUpdate(RUN, NEW_LABEL, labelAssign(), pid('histNew5')) }));
    expect(await serverValue(`dashboard/labelDefs/${NEW_LABEL}`)).toBeNull();
  });
  it('a def history entry for a def that does not exist is denied', async () => {
    await assertFails(db(as(READER)).ref(`dashboard/labelDefHistory/${NEW_LABEL}/${NEW_HIST}`).set(labelDef()));
  });
});

describe('L6. every kind of delete of label data is denied', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['remove() a def', (c) => db(c).ref(`dashboard/labelDefs/${LABEL_A}`).remove()],
    ['update a def with null', (c) => db(c).ref().update({ [`dashboard/labelDefs/${LABEL_A}`]: null })],
    ['set a def to null', (c) => db(c).ref(`dashboard/labelDefs/${LABEL_A}`).set(null)],
    ['remove() a def\'s description alone', (c) => db(c).ref(`dashboard/labelDefs/${LABEL_A}/description`).remove()],
    ['remove() a def\'s name alone', (c) => db(c).ref(`dashboard/labelDefs/${LABEL_A}/name`).remove()],
    ['remove() all defs', (c) => db(c).ref('dashboard/labelDefs').remove()],
    ['set all defs to {}', (c) => db(c).ref('dashboard/labelDefs').set({})],
    ['remove() a def history entry', (c) => db(c).ref(`dashboard/labelDefHistory/${LABEL_A}/${DEF_HIST}`).remove()],
    ['remove() a def\'s history', (c) => db(c).ref(`dashboard/labelDefHistory/${LABEL_A}`).remove()],
    ['remove() all def history', (c) => db(c).ref('dashboard/labelDefHistory').remove()],
    ['remove() an assignment', (c) => db(c).ref(`dashboard/sessionLabels/${RUN}/${LABEL_A}`).remove()],
    ['update an assignment with null', (c) => db(c).ref().update({ [`dashboard/sessionLabels/${RUN}/${LABEL_A}`]: null })],
    ['remove() an assignment\'s on child', (c) => db(c).ref(`dashboard/sessionLabels/${RUN}/${LABEL_A}/on`).remove()],
    ['remove() a run\'s assignments', (c) => db(c).ref(`dashboard/sessionLabels/${RUN}`).remove()],
    ['remove() all assignments', (c) => db(c).ref('dashboard/sessionLabels').remove()],
    ['remove() an assignment history entry', (c) => db(c).ref(`dashboard/sessionLabelHistory/${RUN}/${ASSIGN_HIST}`).remove()],
    ['remove() a run\'s assignment history', (c) => db(c).ref(`dashboard/sessionLabelHistory/${RUN}`).remove()],
    ['remove() all assignment history', (c) => db(c).ref('dashboard/sessionLabelHistory').remove()],
    ['unassign by deleting, with a valid history entry next to it', (c) => db(c).ref().update({ [`dashboard/sessionLabels/${RUN}/${LABEL_A}`]: null, [`dashboard/sessionLabelHistory/${RUN}/${NEW_HIST}`]: { labelId: LABEL_A, ...labelAssign({ on: false }) } })],
    ['archive by deleting, with a valid history entry next to it', (c) => db(c).ref().update({ [`dashboard/labelDefs/${LABEL_A}`]: null, [`dashboard/labelDefHistory/${LABEL_A}/${NEW_HIST}`]: labelDef({ archived: true }) })],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    await labelsUnchanged();
  });
  it('REST DELETE of each label node is denied (401 for an unauthenticated caller)', async () => {
    for (const path of LABEL_PATHS) expect(await headset('DELETE', path)).toBe(401);
    await labelsUnchanged();
  });
});

describe('L7. invalid defs are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a colour outside the enum', labelDef({ color: 'pink' })],
    ['a colour in capitals', labelDef({ color: 'Blue' })],
    ['a hex colour', labelDef({ color: '#ff0000' })],
    ['a 41-character name', labelDef({ name: 'n'.repeat(41) })],
    ['an empty name', labelDef({ name: '' })],
    ['a name with a leading space', labelDef({ name: ' Pilot' })],
    ['a name with a trailing space', labelDef({ name: 'Pilot ' })],
    ['a name that is not a string', labelDef({ name: 42 })],
    ['a 201-character description', labelDef({ description: 'd'.repeat(201) })],
    ['archived not a boolean', labelDef({ archived: 'no' })],
    ['archived missing', { name: 'x', color: 'blue', by: READER.email, atMs: TS }],
    ['colour missing', { name: 'x', archived: false, by: READER.email, atMs: TS }],
    ['an extra key', labelDef({ sessions: 3 })],
    ['by = someone else (forged)', labelDef({}, READER2.email)],
    ['by missing', { name: 'x', color: 'blue', archived: false, atMs: TS }],
    ['client time (forged atMs)', labelDef({ atMs: Date.now() })],
    ['atMs missing', { name: 'x', color: 'blue', archived: false, by: READER.email }],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(defUpdate(NEW_LABEL, value)));
    await assertFails(db(as(READER)).ref(`dashboard/labelDefs/${NEW_LABEL}`).set(value));
    await assertFails(db(as(READER)).ref().update(defUpdate(LABEL_A, value)));
    expect(await serverValue(`dashboard/labelDefs/${NEW_LABEL}`)).toBeNull();
    await labelsUnchanged();
  });
  it.each(['short', `${pid('labelX')}x`])('def key %s (not a push id) is denied', async (key) => {
    await assertFails(db(as(READER)).ref(`dashboard/labelDefs/${key}`).set(labelDef()));
  });
  it('a partial edit that keeps the old author / time is denied (rename the name child alone)', async () => {
    await assertFails(db(as(READER)).ref(`dashboard/labelDefs/${LABEL_A}/name`).set('Renamed'));
    await assertFails(db(as(READER)).ref(`dashboard/labelDefs/${LABEL_A}/archived`).set(true));
    await labelsUnchanged();
  });
  it('the update is atomic: a bad history entry also rejects the def', async () => {
    await assertFails(db(as(READER)).ref().update({ [`dashboard/labelDefs/${NEW_LABEL}`]: labelDef(), [`dashboard/labelDefHistory/${NEW_LABEL}/${NEW_HIST}`]: labelDef({ color: 'pink' }) }));
    expect(await serverValue(`dashboard/labelDefs/${NEW_LABEL}`)).toBeNull();
  });
});

describe('L8. invalid assignments are denied', () => {
  it.each<[string, Record<string, unknown>]>([
    ['on not a boolean', labelAssign({ on: 'yes' })],
    ['on missing', { by: READER.email, atMs: TS }],
    ['a 201-character note', labelAssign({ note: 'n'.repeat(201) })],
    ['an extra key', labelAssign({ labelName: 'Pilot cohort' })],
    ['by = someone else (forged)', labelAssign({}, READER2.email)],
    ['client time (forged atMs)', labelAssign({ atMs: Date.now() })],
  ])('%s', async (_, value) => {
    await assertFails(db(as(READER)).ref().update(assignUpdate(RUN_DONE, LABEL_A, value)));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabels/${RUN_DONE}/${LABEL_A}`).set(value));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabelHistory/${RUN_DONE}/${NEW_HIST}`).set({ labelId: LABEL_A, ...value }));
    expect(await serverValue(`dashboard/sessionLabels/${RUN_DONE}`)).toBeNull();
    expect(await serverValue(`dashboard/sessionLabelHistory/${RUN_DONE}`)).toBeNull();
  });
  it('a history entry with an extra key or without labelId is denied', async () => {
    await assertFails(db(as(READER)).ref().update(assignUpdate(RUN_DONE, LABEL_A, labelAssign(), NEW_HIST, { name: 'x' })));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabelHistory/${RUN_DONE}/${NEW_HIST}`).set(labelAssign()));
  });
  it.each(['short', `${pid('histX')}x`])('history key %s (not a push id) is denied', async (key) => {
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabelHistory/${RUN_DONE}/${key}`).set({ labelId: LABEL_A, ...labelAssign() }));
  });
  it('a partial edit that keeps the old author / time is denied (flip on alone, add a note alone)', async () => {
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabels/${RUN}/${LABEL_A}/on`).set(false));
    await assertFails(db(as(READER)).ref(`dashboard/sessionLabels/${RUN}/${LABEL_A}/note`).set('x'));
    await labelsUnchanged();
  });
  it('the update is atomic: a bad history entry also rejects the assignment', async () => {
    await assertFails(db(as(READER)).ref().update(assignUpdate(RUN_DONE, LABEL_A, labelAssign(), NEW_HIST, { on: 'x' })));
    expect(await serverValue(`dashboard/sessionLabels/${RUN_DONE}`)).toBeNull();
  });
});

describe('L9. history entries are write-once', () => {
  it.each<[string, (c: RulesTestContext) => Promise<unknown>]>([
    ['overwrite a def history entry with a valid record', (c) => db(c).ref(`dashboard/labelDefHistory/${LABEL_A}/${DEF_HIST}`).set(labelDef())],
    ['edit a def history entry\'s name', (c) => db(c).ref(`dashboard/labelDefHistory/${LABEL_A}/${DEF_HIST}/name`).set('Renamed')],
    ['save a def over an existing history key', (c) => db(c).ref().update(defUpdate(LABEL_A, { ...SEEDED_DEF, atMs: TS, name: 'Renamed' }, DEF_HIST))],
    ['overwrite an assignment history entry with a valid record', (c) => db(c).ref(`dashboard/sessionLabelHistory/${RUN}/${ASSIGN_HIST}`).set({ labelId: LABEL_A, ...labelAssign({ on: false }) })],
    ['edit an assignment history entry\'s on', (c) => db(c).ref(`dashboard/sessionLabelHistory/${RUN}/${ASSIGN_HIST}/on`).set(false)],
    ['assign over an existing history key', (c) => db(c).ref().update(assignUpdate(RUN, LABEL_A, labelAssign({ on: false }), ASSIGN_HIST))],
  ])('%s', async (_, write) => {
    await assertFails(write(as(READER)));
    await labelsUnchanged();
  });
});

describe('L10. non-readers, unverified readers, unauthenticated callers and viewers cannot write labels', () => {
  it.each<[string, () => RulesTestContext, string]>([
    ['signed-in non-reader', () => as(STRANGER), STRANGER.email],
    ['reader with unverified email', () => as(READER, false), READER.email],
    ['unauthenticated', anon, 'nobody@example.com'],
    ['viewer (dashboardViewers only)', () => as(VIEWER), VIEWER.email],
  ])('%s', async (_, ctx, email) => {
    await assertFails(db(ctx()).ref().update(defUpdate(NEW_LABEL, labelDef({}, email))));
    await assertFails(db(ctx()).ref().update(defUpdate(LABEL_A, { ...SEEDED_DEF, by: email, atMs: TS, archived: true })));
    await assertFails(db(ctx()).ref().update(assignUpdate(RUN_DONE, LABEL_A, labelAssign({}, email))));
    await assertFails(db(ctx()).ref().update(assignUpdate(RUN, LABEL_A, labelAssign({ on: false }, email))));
    expect(await headset('PUT', `dashboard/labelDefs/${NEW_LABEL}`, labelDef({ atMs: T0 }, email))).toBe(401);
    expect(await headset('PATCH', `dashboard/sessionLabels/${RUN_DONE}`, { [LABEL_A]: labelAssign({ atMs: T0 }, email) })).toBe(401);
    expect(await serverValue(`dashboard/labelDefs/${NEW_LABEL}`)).toBeNull();
    expect(await serverValue(`dashboard/sessionLabels/${RUN_DONE}`)).toBeNull();
    await labelsUnchanged();
  });
});

describe('L11. headsets are unaffected by labels', () => {
  it('headset PATCH of a run and a scene row, and the counter PUT, are still allowed', async () => {
    const id = '20261217T120000Z_1a1b';
    expect(await headset('PATCH', `virle/runs/${id}`, { runId: id, participantId: 'User43', environment: 'device', status: 'in_progress', schemaVersion: 2, endedUtc: null })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${id}_01`, { runId: id, scene: 'SocialIssues', status: 'in_progress', schemaVersion: 2 })).toBe(200);
    expect(await headset('PATCH', `virle/${GROUP}/${id}_01`, { 'answers/pre1_data_privacy': { correct: true } })).toBe(200);
    expect(await headset('PATCH', `virle/runs/${RUN}`, { lastActivityUtc: '2026-12-17T12:01:00Z' })).toBe(200);
    expect(await headset('PUT', 'virle/userCounter', 30)).toBe(200);
    expect(await serverValue('virle/userCounter')).toBe(30);
    // A run a headset just opened can be labelled at once.
    await assertSucceeds(db(as(READER)).ref().update(assignUpdate(id, LABEL_A, labelAssign())));
    await labelsUnchanged();
  });
  it('a label write cannot carry a virle/, reader-list or other node\'s write in the same update', async () => {
    await assertFails(db(as(READER)).ref().update({ ...assignUpdate(RUN_DONE, LABEL_A, labelAssign()), [`virle/runs/${RUN_DONE}/status`]: 'quit_early' }));
    await assertFails(db(as(READER)).ref().update({ ...defUpdate(NEW_LABEL, labelDef()), 'dashboardReaders/mallory@example,com': true }));
    await assertFails(db(as(READER)).ref().update({ ...defUpdate(NEW_LABEL, labelDef()), 'dashboard/settings/studyFilter': { by: READER.email, atMs: TS } }));
    expect(await serverValue(`dashboard/sessionLabels/${RUN_DONE}`)).toBeNull();
    expect(await serverValue(`dashboard/labelDefs/${NEW_LABEL}`)).toBeNull();
    expect(await serverValue(`virle/runs/${RUN_DONE}/status`)).toBe('completed');
  });
});

describe('L12. flags, status, notes, surveys, frozen datasets and the summary work unchanged next to labels', () => {
  it('a flag, a status override and a note', async () => {
    await assertSucceeds(db(as(READER)).ref().update(flagUpdate(RUN_DONE, valid())));
    await assertSucceeds(db(as(READER)).ref().update(statusUpdate(RUN_DONE, okStatus())));
    await assertSucceeds(db(as(READER)).ref(`dashboard/notes/${RUN_DONE}/${pid('noteL')}`).set({ text: 'x', by: READER.email, atMs: TS }));
  });
  it('a survey upload, a frozen dataset and a summary publish', async () => {
    await assertSucceeds(db(as(READER)).ref().update(uploadUpdate(NEW_DS, survey())));
    await assertSucceeds(db(as(READER)).ref().update({ [`dashboard/frozen/${NEW_FROZEN}`]: frozen() }));
    await assertSucceeds(db(as(READER)).ref().update(publishUpdate(summary())));
  });
  it('the old records stay valid and readable next to the seeded labels', async () => {
    expect(await serverValue(`dashboard/notes/${RUN}/${NOTE_ID}`)).toEqual(SEEDED_NOTE);
    expect(await serverValue('dashboard/summary/latest')).toEqual(SEEDED_SUMMARY);
    for (const path of ['virle', 'dashboardFlags', 'dashboardStatus', 'dashboard']) await assertSucceeds(db(as(READER)).ref(path).once('value'));
    await labelsUnchanged();
  });
});
