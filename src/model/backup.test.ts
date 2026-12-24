// The database backup file. The rules emulator test (rules/backup.rules.emulator.test.ts) proves a reader may read it all.
import { describe, expect, it } from 'vitest';
import { backupFileName, BACKUP_NODES, buildBackup } from './backup.ts';

const DB: Record<string, unknown> = {
  virle: { userCounter: 2, runs: { r1: { status: 'completed' }, r2: {} }, module0_introduction: { r1_01: {}, r2_01: {} }, module4_social_issues: { r1_02: {} } },
  virleEvents: { r1: { '000001': {}, '000002': {} }, r2: { '000001': {} } },
  virleParticipants: { 104521: { r1: {} } },
  'publicConfig/m4Questions': { version: 3 },
  dashboard: { notes: { r1: { n1: { text: 'Käse “x”' } } } },
  dashboardFlags: { r2: { devTrial: true } },
};
const read = (path: string): Promise<unknown> => Promise.resolve(DB[path] ?? null);

describe('buildBackup', () => {
  it('holds every node unchanged, shaped like the database, and counts what is in it', async () => {
    const b = await buildBackup(read);
    const { 'publicConfig/m4Questions': m4Questions, ...rest } = DB;
    expect(JSON.parse(b.json)).toEqual({ ...rest, publicConfig: { m4Questions } });
    expect(b).toMatchObject({ runs: 2, scenes: 3, events: 3, tutorQuestions: 0 });
    expect(b.empty).toEqual(['virleTutor', 'dashboardFlagHistory', 'dashboardStatus', 'dashboardStatusHistory']);
  });

  it('reads each node once and reports progress', async () => {
    const asked: string[] = [], seen: string[] = [];
    await buildBackup((p) => { asked.push(p); return read(p); }, (done, total) => seen.push(`${done}/${total}`));
    expect(asked).toEqual([...BACKUP_NODES]);
    expect([seen[0], seen.at(-1), seen.length]).toEqual(['0/10', '10/10', 11]);
  });

  it('one node that cannot be read, or no sessions at all: no backup', async () => {
    const denied = (p: string) => (p === 'virleTutor' ? Promise.reject(new Error('Permission denied')) : read(p));
    await expect(buildBackup(denied)).rejects.toThrow('could not read virleTutor (Permission denied)');
    await expect(buildBackup(() => Promise.resolve(null))).rejects.toThrow('no sessions');
  });

  it('never asks for the sign-in lists', () => {
    expect(BACKUP_NODES.filter((n) => /Readers|Viewers|Admins/.test(n))).toEqual([]);
  });
});

it('the file name carries the UTC time, and says when it is sample data', () => {
  const at = Date.UTC(2026, 11, 23, 19, 4, 59);
  expect(backupFileName(at)).toBe('virle-database_2026-12-23_1904-UTC.json');
  expect(backupFileName(at, true)).toBe('virle-sample_2026-12-23_1904-UTC.json');
});
