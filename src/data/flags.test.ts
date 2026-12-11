// Runtime check of the one dashboard write (PLAN.md §12.5), with the Firebase SDK mocked: every path handed to
// update() is under dashboardFlags/ or dashboardFlagHistory/, push() never gets a value, and nothing else is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  return {
    TS,
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn((...args: unknown[]) => ({ key: '-Onew000000000001', args })),
    update: vi.fn(async (_ref: unknown, _values: Record<string, unknown>) => {}),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn((_ref: unknown, cb: (snap: { val(): unknown }) => void) => {
      cb({ val: () => ({ r1: { devTrial: true, by: 'a@x.org', atMs: 5 }, bad: { devTrial: 'yes' } }) });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { flagPaths, flagValue, parseFlags, parseHistory, subscribeFlags, writeFlag } = await import('./flags.ts');
const db = {} as never;
const RUN = '20261201T101500Z_ab12';

beforeEach(() => vi.clearAllMocks());

describe('writeFlag', () => {
  it('writes the flag and one history entry in a single root update, nothing else', async () => {
    await writeFlag(db, RUN, { devTrial: true, note: '  headset test  ' }, 'jane@example.com');
    expect(sdk.push).toHaveBeenCalledTimes(1);
    expect(sdk.push.mock.calls[0]).toHaveLength(1); // key generation only, no value
    expect(sdk.update).toHaveBeenCalledTimes(1);
    const [target, values] = sdk.update.mock.calls[0];
    expect(target).toEqual({ path: '' });
    const record = { devTrial: true, by: 'jane@example.com', atMs: sdk.TS, note: 'headset test' };
    expect(values).toEqual({ [`dashboardFlags/${RUN}`]: record, [`dashboardFlagHistory/${RUN}/-Onew000000000001`]: record });
    for (const path of Object.keys(values)) expect(path).toMatch(/^(dashboardFlags|dashboardFlagHistory)\//);
    for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(/^(dashboardFlags|dashboardFlagHistory)(\/|$)/);
  });

  it('unflag writes devTrial false (never a delete) and drops an empty note', async () => {
    await writeFlag(db, RUN, { devTrial: false, note: '   ' }, 'jane@example.com');
    const values = sdk.update.mock.calls[0][1];
    expect(Object.values(values)).toEqual([
      { devTrial: false, by: 'jane@example.com', atMs: sdk.TS }, { devTrial: false, by: 'jane@example.com', atMs: sdk.TS },
    ]);
    expect(Object.values(values).every((v) => v !== null)).toBe(true);
  });

  it.each(['', '../virle/runs/x', 'a/b', 'a.b', 'a#b', 'a$b', 'a[b]'])('refuses run id %j before touching the SDK', async (runId) => {
    await expect(writeFlag(db, runId, { devTrial: true }, 'jane@example.com')).rejects.toThrow();
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('refuses without an email and with a note over 200 characters', async () => {
    await expect(writeFlag(db, RUN, { devTrial: true }, '')).rejects.toThrow(/Sign in/);
    await expect(writeFlag(db, RUN, { devTrial: true, note: 'x'.repeat(201) }, 'a@x.org')).rejects.toThrow(/200/);
    expect(sdk.update).not.toHaveBeenCalled();
    expect(flagValue({ devTrial: true, note: 'x'.repeat(200) }, 'a@x.org').note).toHaveLength(200);
  });

  it('passes a server rejection through', async () => {
    sdk.update.mockRejectedValueOnce(Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }));
    await expect(writeFlag(db, RUN, { devTrial: true }, 'a@x.org')).rejects.toThrow(/PERMISSION_DENIED/);
  });
  it.each(['dev_trial', 'pilot', 'withdrew', 'duplicate'] as const)('a dev-trial flag carries reason %s in the flag and the history', async (reason) => {
    await writeFlag(db, RUN, { devTrial: true, reason }, 'a@x.org');
    const values = sdk.update.mock.calls[0][1];
    expect(Object.values(values)).toEqual([{ devTrial: true, by: 'a@x.org', atMs: sdk.TS, reason }, { devTrial: true, by: 'a@x.org', atMs: sdk.TS, reason }]);
  });

  it('refuses a reason on a Study label and a reason outside the enum', async () => {
    await expect(writeFlag(db, RUN, { devTrial: false, reason: 'pilot' }, 'a@x.org')).rejects.toThrow(/only be given for a dev trial/);
    await expect(writeFlag(db, RUN, { devTrial: true, reason: 'other' as never }, 'a@x.org')).rejects.toThrow(/Not an exclusion reason/);
    expect(sdk.update).not.toHaveBeenCalled();
  });
});

describe('paths and parsing', () => {
  it('flagPaths only builds the two flag paths', () => {
    expect(flagPaths(RUN, '-Ox_1')).toEqual([`dashboardFlags/${RUN}`, `dashboardFlagHistory/${RUN}/-Ox_1`]);
    expect(() => flagPaths(RUN, 'a/b')).toThrow();
  });
  it('subscribeFlags listens on dashboardFlags and skips malformed records', () => {
    const seen: Map<string, unknown>[] = [];
    subscribeFlags(db, (f) => seen.push(f), () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, 'dashboardFlags');
    expect([...seen[0]]).toEqual([['r1', { devTrial: true, by: 'a@x.org', atMs: 5 }]]);
  });
  it('parses a reason only on a dev-trial flag and only from the enum', () => {
    const flags = parseFlags({
      a: { devTrial: true, by: 'a', atMs: 1, reason: 'withdrew' },
      b: { devTrial: false, by: 'b', atMs: 1, reason: 'pilot' },
      c: { devTrial: true, by: 'c', atMs: 1, reason: 'other' },
    });
    expect(flags.get('a')).toEqual({ devTrial: true, by: 'a', atMs: 1, reason: 'withdrew' });
    expect(flags.get('b')).toEqual({ devTrial: false, by: 'b', atMs: 1 });
    expect(flags.get('c')).toEqual({ devTrial: true, by: 'c', atMs: 1 });
  });
  it('missing flags are normal', () => {
    expect(parseFlags(null).size).toBe(0);
    expect(parseHistory(undefined)).toEqual([]);
    expect(parseHistory({ '-b': { devTrial: false, by: 'b', atMs: 2 }, '-a': { devTrial: true, by: 'a', atMs: 1, note: 'n' } }))
      .toEqual([{ devTrial: true, by: 'a', atMs: 1, note: 'n' }, { devTrial: false, by: 'b', atMs: 2 }]);
  });
});
