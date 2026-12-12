// Runtime check of "Publish summary for viewers" (D5), with the Firebase SDK mocked: one root update() of
// dashboard/summary/latest + dashboard/summaryHistory/<pushId>, push() only generates the id, nothing else is called.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  return {
    TS,
    stored: undefined as unknown,
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn((...args: unknown[]) => ({ key: '-Osummary00000000001', args })),
    update: vi.fn(async (_ref: unknown, _values: Record<string, unknown>) => {}),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn(),
  };
});
vi.mock('firebase/database', () => sdk);

const { defaultConfig } = await import('../model/config.ts');
const { buildSummary, summaryJson } = await import('../model/summary.ts');
const { parsePublishedSummary, subscribeSummary, summaryPaths, writeSummary } = await import('./summary.ts');
const db = {} as never;
const JSON_OK = summaryJson(buildSummary({ sessions: [], allSessions: [], filters: { env: 'all', dev: false }, study: () => ({ included: true, source: 'auto', reasons: [] }) }, defaultConfig));
const INPUT = { dashboardVersion: '0.3.0+f6f0c9b 2026-12-12', rulesVersion: '2026-12-11', json: JSON_OK };

beforeEach(() => vi.clearAllMocks());

describe('writeSummary', () => {
  it('writes latest + one history entry in a single root update, and returns the history id', async () => {
    const id = await writeSummary(db, INPUT, 'jane@example.com');
    expect(id).toBe('-Osummary00000000001');
    expect(sdk.push).toHaveBeenCalledTimes(1);
    expect(sdk.push.mock.calls[0]).toHaveLength(1);
    expect(sdk.update).toHaveBeenCalledTimes(1);
    const [target, values] = sdk.update.mock.calls[0];
    expect(target).toEqual({ path: '' });
    const rec = { ...INPUT, schema: 1, by: 'jane@example.com', atMs: sdk.TS };
    expect(values).toEqual({ 'dashboard/summary/latest': rec, [`dashboard/summaryHistory/${id}`]: rec });
    for (const [, path] of sdk.ref.mock.calls) if (path !== undefined) expect(path).toMatch(/^dashboard\/summary(History)?(\/|$)/);
  });

  it.each<[string, Partial<typeof INPUT>, RegExp]>([
    ['an empty dashboard version', { dashboardVersion: ' ' }, /dashboard version/],
    ['a 101-character rules version', { rulesVersion: 'r'.repeat(101) }, /rules version/],
    ['JSON that is not a summary', { json: '{"rows":[1]}' }, /Not a summary/],
    ['a summary over 200,000 characters', { json: JSON_OK.replace('"population":"study sessions"', `"population":"${'x'.repeat(200_000)}"`) }, /200,000/],
  ])('refuses %s before touching the SDK', async (_, change, msg) => {
    await expect(writeSummary(db, { ...INPUT, ...change }, 'a@x.org')).rejects.toThrow(msg);
    expect(sdk.push).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('refuses without an email', async () => {
    await expect(writeSummary(db, INPUT, '')).rejects.toThrow(/Sign in/);
  });
});

describe('paths and reading', () => {
  it('summaryPaths takes only a push id', () => {
    expect(summaryPaths('-Osummary00000000001')).toEqual(['dashboard/summary/latest', 'dashboard/summaryHistory/-Osummary00000000001']);
    for (const bad of ['short', '../virle/runs/aaaaaaa', '-Osummary0000000000/']) expect(() => summaryPaths(bad)).toThrow();
  });
  it('subscribeSummary reads dashboard/summary/latest and parses it; anything malformed is null', () => {
    const seen: unknown[] = [];
    sdk.onValue.mockImplementation((_r: unknown, cb: (s: { val(): unknown }) => void) => {
      cb({ val: () => ({ ...INPUT, schema: 1, by: 'a@x.org', atMs: 5 }) });
      cb({ val: () => null });
      cb({ val: () => ({ ...INPUT, schema: 2, by: 'a@x.org', atMs: 5 }) });
      return () => {};
    });
    subscribeSummary(db, (s) => seen.push(s), () => {});
    expect(sdk.ref).toHaveBeenCalledWith(db, 'dashboard/summary/latest');
    expect(seen[0]).toMatchObject({ by: 'a@x.org', atMs: 5, body: { schema: 1 } });
    expect(seen.slice(1)).toEqual([null, null]);
    expect(parsePublishedSummary({ ...INPUT, schema: 1, by: 'a', atMs: 1, json: 'nope' })).toBeNull();
  });
});
