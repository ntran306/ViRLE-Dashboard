// Runtime check of the freeze write (C5), with the Firebase SDK mocked: one root update() of one path under
// dashboard/frozen/, push() only generates the id, and nothing else is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  return {
    TS,
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn((...args: unknown[]) => ({ key: '-Ofrozen000000000001', args })),
    update: vi.fn(async (_ref: unknown, _values: Record<string, unknown>) => {}),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn((_ref: unknown, cb: (snap: { val(): unknown }) => void) => {
      const rec = { by: 'a@x.org', atMs: 1, dashboardVersion: 'v', rulesVersion: 'r', rawSha256: 'a'.repeat(64), analysisCsv: 'a,b\n' };
      cb({ val: () => ({ '2026-12-10_-Oa': rec, '2026-12-11_-Ob': rec, bad: { by: 'a@x.org' } }) });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { frozenId, frozenPaths, frozenValue, sha256Hex, subscribeFrozen, writeFrozen } = await import('./frozen.ts');
const db = {} as never;
const INPUT = { dashboardVersion: '0.3.0+abfb319 2026-12-11', rulesVersion: '2026-12-11', rawSha256: 'ab'.repeat(32), analysisCsv: 'participant,module\nuser12,M0\n' };
const NOW = new Date(2026, 11, 11, 23, 30); // local time: the id takes the local date

beforeEach(() => vi.clearAllMocks());

describe('writeFrozen', () => {
  it('writes one record in a single root update, nothing else, and returns its id', async () => {
    const id = await writeFrozen(db, INPUT, 'jane@example.com', NOW);
    expect(id).toBe('2026-12-11_-Ofrozen000000000001');
    expect(sdk.push).toHaveBeenCalledTimes(1);
    expect(sdk.push.mock.calls[0]).toHaveLength(1);
    expect(sdk.update).toHaveBeenCalledTimes(1);
    const [target, values] = sdk.update.mock.calls[0];
    expect(target).toEqual({ path: '' });
    expect(values).toEqual({ [`dashboard/frozen/${id}`]: { ...INPUT, by: 'jane@example.com', atMs: sdk.TS } });
    for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(/^dashboard\/frozen(\/|$)/);
  });

  it.each<[string, Partial<typeof INPUT>, RegExp]>([
    ['an empty dashboard version', { dashboardVersion: ' ' }, /dashboard version/],
    ['a 101-character rules version', { rulesVersion: 'r'.repeat(101) }, /rules version/],
    ['an upper-case hash', { rawSha256: 'AB'.repeat(32) }, /rawSha256/],
    ['a short hash', { rawSha256: 'a'.repeat(63) }, /rawSha256/],
    ['an empty CSV', { analysisCsv: '' }, /empty/],
    ['a CSV over 2,000,000 characters', { analysisCsv: 'x'.repeat(2_000_001) }, /2,000,000/],
  ])('refuses %s before touching the SDK', async (_, change, msg) => {
    await expect(writeFrozen(db, { ...INPUT, ...change }, 'a@x.org', NOW)).rejects.toThrow(msg);
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('refuses without an email; accepts exactly 2,000,000 characters', async () => {
    await expect(writeFrozen(db, INPUT, '', NOW)).rejects.toThrow(/Sign in/);
    expect(frozenValue({ ...INPUT, analysisCsv: 'x'.repeat(2_000_000) }, 'a@x.org').analysisCsv).toHaveLength(2_000_000);
  });
});

describe('ids, paths and reading', () => {
  it('frozenId is the local date + the push key; frozenPaths refuses anything else', () => {
    expect(frozenId(new Date(2027, 0, 5), '-Ofrozen000000000001')).toBe('2027-01-05_-Ofrozen000000000001');
    expect(frozenPaths('2026-12-11_-Ofrozen000000000001')).toEqual(['dashboard/frozen/2026-12-11_-Ofrozen000000000001']);
    for (const bad of ['2026-12-11', '-Ofrozen000000000001', '2026-12-11_x/y', '../virle']) expect(() => frozenPaths(bad)).toThrow();
  });
  it('subscribeFrozen lists newest first and skips malformed records', () => {
    const seen: { id: string }[][] = [];
    subscribeFrozen(db, (l) => seen.push(l), () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, 'dashboard/frozen');
    expect(seen[0].map((f) => f.id)).toEqual(['2026-12-11_-Ob', '2026-12-10_-Oa']);
  });
  it('sha256Hex matches the known digest of "abc"', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
