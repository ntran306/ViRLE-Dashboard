// Runtime check of the note write (D2), with the Firebase SDK mocked: one root update() of one path under
// dashboard/notes/, push() only generates the id, the record is never null, and nothing else is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  return {
    TS,
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn((...args: unknown[]) => ({ key: '-Onote00000000000001', args })),
    update: vi.fn(async (_ref: unknown, _values: Record<string, unknown>) => {}),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn((_ref: unknown, cb: (snap: { val(): unknown }) => void) => {
      cb({ val: () => ({ r1: { '-b': { text: 'second', by: 'b@x.org', atMs: 2 }, '-a': { text: 'first', by: 'a@x.org', atMs: 1 }, bad: { text: '' } }, r2: { bad: { text: 5 } } }) });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { notePaths, noteValue, subscribeAllNotes, subscribeNotes, writeNote } = await import('./notes.ts');
const db = {} as never;
const RUN = '20261201T101500Z_ab12';
const PATHS = /^dashboard\/notes(\/|$)/;

beforeEach(() => vi.clearAllMocks());

describe('writeNote', () => {
  it('writes one note in a single root update, nothing else', async () => {
    expect(await writeNote(db, RUN, '  Headset slipped in M3.  ', 'jane@example.com')).toBe('-Onote00000000000001');
    expect(sdk.push).toHaveBeenCalledTimes(1);
    expect(sdk.push.mock.calls[0]).toHaveLength(1); // key generation only, no value
    expect(sdk.update).toHaveBeenCalledTimes(1);
    const [target, values] = sdk.update.mock.calls[0];
    expect(target).toEqual({ path: '' });
    expect(values).toEqual({ [`dashboard/notes/${RUN}/-Onote00000000000001`]: { text: 'Headset slipped in M3.', by: 'jane@example.com', atMs: sdk.TS } });
    for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(PATHS);
  });

  it.each(['', '../virle/runs/x', 'a/b', 'a.b', 'a#b', 'a$b', 'a[b]'])('refuses run id %j before touching the SDK', async (runId) => {
    await expect(writeNote(db, runId, 'x', 'jane@example.com')).rejects.toThrow();
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('refuses without an email, an empty note and one over 1000 characters', async () => {
    await expect(writeNote(db, RUN, 'x', '')).rejects.toThrow(/Sign in/);
    await expect(writeNote(db, RUN, '   ', 'a@x.org')).rejects.toThrow(/empty/);
    await expect(writeNote(db, RUN, 'x'.repeat(1001), 'a@x.org')).rejects.toThrow(/1000/);
    expect(sdk.update).not.toHaveBeenCalled();
    expect(noteValue('x'.repeat(1000), 'a@x.org').text).toHaveLength(1000);
  });

  it('refuses a generated key that is not a push id', async () => {
    sdk.push.mockReturnValueOnce({ key: 'short', args: [] });
    await expect(writeNote(db, RUN, 'x', 'a@x.org')).rejects.toThrow(/note id/);
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('passes a server rejection through', async () => {
    sdk.update.mockRejectedValueOnce(new Error('PERMISSION_DENIED: Permission denied'));
    await expect(writeNote(db, RUN, 'x', 'a@x.org')).rejects.toThrow(/PERMISSION_DENIED/);
  });
});

describe('paths and reading', () => {
  it('notePaths builds only the one note path', () => {
    expect(notePaths(RUN, '-Onote00000000000001')).toEqual([`dashboard/notes/${RUN}/-Onote00000000000001`]);
    expect(() => notePaths(RUN, 'a/b')).toThrow();
  });
  it('subscribeNotes / subscribeAllNotes listen under dashboard/notes, oldest first, skipping malformed notes', () => {
    const one: unknown[] = [];
    subscribeAllNotes(db, (m) => one.push([...m]), () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, 'dashboard/notes');
    expect(one[0]).toEqual([['r1', [{ id: '-a', text: 'first', by: 'a@x.org', atMs: 1 }, { id: '-b', text: 'second', by: 'b@x.org', atMs: 2 }]]]);
    subscribeNotes(db, RUN, () => {}, () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, `dashboard/notes/${RUN}`);
    const none: unknown[] = [];
    subscribeNotes(db, 'a/b', (n) => none.push(n), () => {});
    expect(none).toEqual([[]]);
  });
});
