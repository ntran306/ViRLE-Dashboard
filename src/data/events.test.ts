/// <reference types="vite/client" />
// events.ts reads import.meta.env (USE_FIXTURES), so this test needs the Vite env types.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The on-demand v3 readers: one get() of one path, never onValue, never a write (PLAN §15.3 #3).
const rtdb = vi.hoisted(() => ({
  gets: [] as string[],
  values: new Map<string, unknown>(),
  ref: (_db: unknown, path: string) => ({ path }),
}));
vi.mock('firebase/database', () => ({
  ref: rtdb.ref,
  get: async (r: { path: string }) => { rtdb.gets.push(r.path); return { val: () => rtdb.values.get(r.path) ?? null }; },
  onValue: () => { throw new Error('the v3 readers must not listen'); },
}));
vi.mock('./firebase.ts', () => ({ getFirebase: () => ({ db: {} }) }));

const { loadRunEvents, loadParticipantIndex, EVENTS_PATH, PARTICIPANTS_PATH } = await import('./events.ts');
const { DATA_PATH } = await import('./firebaseSource.ts');

describe('on-demand v3 reads (firebase source)', () => {
  beforeEach(() => { rtdb.gets.length = 0; rtdb.values.clear(); });

  it('reads virleEvents/<runId> and virleParticipants/<id> once each, outside the live virle/ node', async () => {
    rtdb.values.set('virleEvents/20261221T100000Z_c3d4', { '000001': { event: 'run_start', seq: 1 } });
    expect(await loadRunEvents('20261221T100000Z_c3d4')).toEqual({ '000001': { event: 'run_start', seq: 1 } });
    expect(await loadParticipantIndex('104521')).toBeNull();
    expect(rtdb.gets).toEqual(['virleEvents/20261221T100000Z_c3d4', 'virleParticipants/104521']);
    expect([EVENTS_PATH, PARTICIPANTS_PATH, DATA_PATH]).toEqual(['virleEvents', 'virleParticipants', 'virle']);
  });

  it('refuses a key that is not one path segment', async () => {
    for (const bad of ['', 'a/b', '../x', 'a.b', 'a#', 'a$', 'a[0]']) {
      await expect(loadRunEvents(bad)).rejects.toThrow(/bad run id/);
      await expect(loadParticipantIndex(bad)).rejects.toThrow(/bad participant id/);
    }
    expect(rtdb.gets).toEqual([]);
  });
});
