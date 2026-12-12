// C5 freeze, end to end with the Firebase SDK mocked: what "Freeze dataset" builds is what writeFrozen sends, and a
// frozen dataset read back from dashboard/frozen downloads byte for byte the same as the analysis CSV it froze.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';

const sdk = vi.hoisted(() => {
  const TS = { '.sv': 'timestamp' };
  const db: { written: Record<string, unknown> } = { written: {} };
  return {
    TS, db,
    ref: vi.fn((_db: unknown, path?: string) => ({ path: path ?? '' })),
    push: vi.fn(() => ({ key: '-Ofrozen000000000001' })),
    // The server: stores each path, with atMs = the server time.
    update: vi.fn(async (_ref: unknown, values: Record<string, unknown>) => {
      for (const [path, v] of Object.entries(values)) db.written[path] = { ...(v as object), atMs: 1_765_400_000_000 };
    }),
    serverTimestamp: vi.fn(() => TS),
    onValue: vi.fn((_ref: unknown, cb: (snap: { val(): unknown }) => void) => {
      const frozen = Object.fromEntries(Object.entries(db.written).map(([p, v]) => [p.replace('dashboard/frozen/', ''), v]));
      cb({ val: () => frozen });
      return () => {};
    }),
  };
});
vi.mock('firebase/database', () => sdk);

const { sha256Hex: writerSha, subscribeFrozen, writeFrozen } = await import('../data/frozen.ts');
const { csvBlob } = await import('../export/csvBlob.ts');
const { analysisCsv, defaultConfig, normalize, stableJson } = await import('../model/index.ts');
const { buildFreezeInput, sha256Hex } = await import('./freeze.ts');

const raw = loadFixture('cases');
const sessions = normalize(raw, defaultConfig, CASES_NOW).sessions;
const SRC = { sessions, raw, snapshotMs: CASES_NOW, dashboardVersion: '0.3.0+abc1234 2026-12-11', rulesVersion: '2026-12-11' };
const bytes = async (b: Blob): Promise<Uint8Array> => new Uint8Array(await b.arrayBuffer());

beforeEach(() => { sdk.db.written = {}; vi.clearAllMocks(); });

describe('Freeze dataset', () => {
  it('builds the analysis CSV, the versions and the SHA-256 of the raw snapshot in stable key order', async () => {
    const plan = await buildFreezeInput(SRC);
    expect(plan.analysisCsv).toBe(analysisCsv(SRC));
    expect(plan.rows).toBe(plan.participants * 5);
    expect(plan.analysisCsv.split('\r\n')).toHaveLength(plan.rows + 2);
    expect(plan.rawSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(plan.rawSha256).toBe(await writerSha(stableJson(raw)));
    // Key order doesn't change the hash; any value change does.
    const reordered = JSON.parse(stableJson(raw)) as Record<string, unknown>;
    const flipped = Object.fromEntries(Object.entries(reordered).reverse());
    expect((await buildFreezeInput({ ...SRC, raw: flipped })).rawSha256).toBe(plan.rawSha256);
    expect((await buildFreezeInput({ ...SRC, raw: { ...flipped, userCounter: -1 } })).rawSha256).not.toBe(plan.rawSha256);
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('a frozen dataset re-downloads byte-identical to the export it froze', async () => {
    const plan = await buildFreezeInput(SRC);
    const original = await bytes(csvBlob(analysisCsv(SRC)));
    const id = await writeFrozen({} as never, plan, 'jane@example.com', new Date(2026, 11, 11, 12));
    expect(id).toBe('2026-12-11_-Ofrozen000000000001');
    // Only the six fields of the record went to the server (not the plan's participants / rows).
    expect(Object.keys(sdk.db.written[`dashboard/frozen/${id}`] as object).sort()).toEqual(['analysisCsv', 'atMs', 'by', 'dashboardVersion', 'rawSha256', 'rulesVersion']);

    let list: { id: string; analysisCsv: string; rawSha256: string; dashboardVersion: string; rulesVersion: string }[] = [];
    subscribeFrozen({} as never, (l) => { list = l; }, (e) => { throw e; });
    expect(list.map((f) => f.id)).toEqual([id]);
    const [f] = list;
    expect(f).toMatchObject({ dashboardVersion: SRC.dashboardVersion, rulesVersion: '2026-12-11', rawSha256: plan.rawSha256 });
    const again = await bytes(csvBlob(f.analysisCsv));
    expect(again).toEqual(original);
    expect([...again.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM, like every CSV
  });
});
