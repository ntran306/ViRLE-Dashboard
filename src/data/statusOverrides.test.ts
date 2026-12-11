// Runtime check of the status-override write, with the Firebase SDK mocked: every path handed to update() is under
// dashboardStatus/ or dashboardStatusHistory/, push() never gets a value, a clear is a record (never null), and
// nothing else is called.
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
      cb({ val: () => ({
        r1: { status: 'completed', by: 'a@x.org', atMs: 5 },
        r2: { cleared: true, by: 'a@x.org', atMs: 6 },
        bad: { status: 'stale', by: 'a@x.org', atMs: 5 },
        bad2: { modules: { M9: 'completed' }, by: 'a@x.org', atMs: 5 },
      }) });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { parseStatusHistory, parseStatuses, statusPaths, statusValue, subscribeStatuses, writeStatus } = await import('./statusOverrides.ts');
const db = {} as never;
const RUN = '20261201T101500Z_ab12';
const PATHS = /^(dashboardStatus|dashboardStatusHistory)(\/|$)/;

beforeEach(() => vi.clearAllMocks());

function written(): [string, Record<string, unknown>][] {
  expect(sdk.update).toHaveBeenCalledTimes(1);
  const [target, values] = sdk.update.mock.calls[0];
  expect(target).toEqual({ path: '' });
  for (const path of Object.keys(values)) expect(path).toMatch(PATHS);
  for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(PATHS);
  return Object.entries(values) as [string, Record<string, unknown>][];
}

describe('writeStatus', () => {
  it('writes the override and one history entry in a single root update, nothing else', async () => {
    await writeStatus(db, RUN, { status: 'completed', modules: { M4: 'completed' }, note: '  M4 cut short  ' }, 'jane@example.com');
    expect(sdk.push).toHaveBeenCalledTimes(1);
    expect(sdk.push.mock.calls[0]).toHaveLength(1); // key generation only, no value
    const record = { status: 'completed', modules: { M4: 'completed' }, by: 'jane@example.com', atMs: sdk.TS, note: 'M4 cut short' };
    expect(written()).toEqual([[`dashboardStatus/${RUN}`, record], [`dashboardStatusHistory/${RUN}/-Onew000000000001`, record]]);
  });

  it('a module-only override has no status; undefined module entries are dropped', async () => {
    await writeStatus(db, RUN, { modules: { M4: 'completed', M3: undefined } }, 'a@x.org');
    expect(written()[0][1]).toEqual({ modules: { M4: 'completed' }, by: 'a@x.org', atMs: sdk.TS });
  });

  it('clear writes { cleared: true } (never a delete) and drops an empty note', async () => {
    await writeStatus(db, RUN, { cleared: true, note: '   ' }, 'a@x.org');
    const values = written();
    expect(values.map(([, v]) => v)).toEqual([{ cleared: true, by: 'a@x.org', atMs: sdk.TS }, { cleared: true, by: 'a@x.org', atMs: sdk.TS }]);
    expect(values.every(([, v]) => v !== null)).toBe(true);
  });

  it.each(['', '../virle/runs/x', 'a/b', 'a.b', 'a#b', 'a$b', 'a[b]'])('refuses run id %j before touching the SDK', async (runId) => {
    await expect(writeStatus(db, runId, { status: 'completed' }, 'a@x.org')).rejects.toThrow();
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ['nothing to set', {}],
    ['empty modules', { modules: {} }],
    ['a bad status', { status: 'stale' }],
    ['a bad module key', { modules: { M5: 'completed' } }],
    ['a bad module state', { modules: { M4: 'quit_early' } }],
    ['a note over 200 characters', { status: 'completed', note: 'x'.repeat(201) }],
  ])('refuses %s before touching the SDK', async (_, input) => {
    await expect(writeStatus(db, RUN, input as never, 'a@x.org')).rejects.toThrow();
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('refuses without an email; a 200-character note is fine', async () => {
    await expect(writeStatus(db, RUN, { status: 'completed' }, '')).rejects.toThrow(/Sign in/);
    expect(sdk.update).not.toHaveBeenCalled();
    expect(statusValue({ status: 'completed', note: 'x'.repeat(200) }, 'a@x.org').note).toHaveLength(200);
  });

  it('passes a server rejection through', async () => {
    sdk.update.mockRejectedValueOnce(Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }));
    await expect(writeStatus(db, RUN, { status: 'completed' }, 'a@x.org')).rejects.toThrow(/PERMISSION_DENIED/);
  });
});

describe('paths and parsing', () => {
  it('statusPaths only builds the two status paths', () => {
    expect(statusPaths(RUN, '-Ox_1')).toEqual([`dashboardStatus/${RUN}`, `dashboardStatusHistory/${RUN}/-Ox_1`]);
    expect(() => statusPaths(RUN, 'a/b')).toThrow();
  });
  it('subscribeStatuses listens on dashboardStatus, keeps clears and skips malformed records', () => {
    const seen: Map<string, unknown>[] = [];
    subscribeStatuses(db, (o) => seen.push(o), () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, 'dashboardStatus');
    expect([...seen[0].keys()]).toEqual(['r1', 'r2']);
  });
  it('missing overrides are normal; history is oldest first', () => {
    expect(parseStatuses(null).size).toBe(0);
    expect(parseStatusHistory(undefined)).toEqual([]);
    expect(parseStatusHistory({ '-b': { cleared: true, by: 'b', atMs: 2 }, '-a': { status: 'completed', by: 'a', atMs: 1 } }))
      .toEqual([{ status: 'completed', by: 'a', atMs: 1 }, { cleared: true, by: 'b', atMs: 2 }]);
  });
});
