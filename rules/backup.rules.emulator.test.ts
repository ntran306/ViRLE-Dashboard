// Settings → Backup reads whole nodes: a reader may read every one of them, and nobody else may.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BACKUP_NODES, buildBackup } from '../src/model/backup.ts';

const RULES = readFileSync(resolve(import.meta.dirname, '../database.rules.json'), 'utf8');
const DB = {
  virle: { userCounter: 1, runs: { r1: { status: 'completed' } }, module0_introduction: { r1_01: { seq: 1 } } },
  virleEvents: { r1: { '000001': { event: 'scene_enter' } } }, virleTutor: { r1: { r1_01: { '001': { n: 1 } } } },
  virleParticipants: { 104521: { r1: { build: '1' } } }, publicConfig: { m4Questions: { version: 1 } },
  dashboard: { notes: { r1: { n1: { text: 'x' } } } }, dashboardFlags: { r1: { devTrial: true } }, dashboardFlagHistory: { r1: { h1: { devTrial: true } } },
  dashboardStatus: { r1: { status: 'completed' } }, dashboardStatusHistory: { r1: { h1: { status: 'completed' } } },
};
const LISTS = { dashboardReaders: { 'jane@example,com': true }, dashboardViewers: { 'ada@example,com': true }, dashboardAdmins: { 'ops@example,com': true } };

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-virle', database: { rules: RULES } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => { await ctx.database().ref().set({ ...DB, ...LISTS }); });
});
afterAll(async () => env?.cleanup());
const as = (email: string) => env.authenticatedContext(email, { email, email_verified: true }).database();

describe('the database backup', () => {
  it('a reader gets every node, exactly as stored, without the sign-in lists', async () => {
    const db = as('jane@example.com');
    const b = await buildBackup(async (path) => (await db.ref(path).get()).val() as unknown);
    expect(JSON.parse(b.json)).toEqual(DB);
    expect(b).toMatchObject({ runs: 1, scenes: 1, events: 1, tutorQuestions: 1, empty: [] });
  });
  it.each(BACKUP_NODES.filter((n) => n !== 'publicConfig/m4Questions'))('%s: a viewer and a stranger are refused', async (node) => {
    await assertFails(as('ada@example.com').ref(node).get());
    await assertFails(as('eve@example.com').ref(node).get());
    await assertFails(env.unauthenticatedContext().database().ref(node).get());
  });
});
