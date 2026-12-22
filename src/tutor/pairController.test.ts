// Every transition of the Pair headsets page (PLAN §16.5), with a scripted laptop and a fake clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLabApi, type LabResult, type LabStatus } from '../data/labApi.ts';
import { createPairController, type PairApi, type PairSnapshot } from './pairController.ts';
import type { Permission } from './pairState.ts';
import { createKeyStore } from './tutorKey.ts';

const KEY = '0123456789abcdef0123456789abcdef';
const KEY2 = 'f'.repeat(32);
const ready: LabStatus = {
  tutorRunning: true, speechReady: true, geminiOk: true, pairingAvailable: true, pairingOpen: false, code: null, expiresInS: 0, closedReason: null, paired: [],
};
const open: LabStatus = { ...ready, pairingOpen: true, code: '023-481772', expiresInS: 600 };
const ok = <T>(value: T): LabResult<T> => ({ kind: 'ok', value });

function setup({ key = KEY as string | null, permission = 'unknown' as Permission } = {}) {
  const items = new Map(key ? [['virle.tutorKey', key]] : []);
  const location = { pathname: '/tutor/pair', search: '', hash: '' };
  const keys = createKeyStore({
    location, history: { state: null, replaceState: () => { location.hash = ''; } },
    storage: () => ({ getItem: (k) => items.get(k) ?? null, setItem: (k, v) => { items.set(k, v); }, removeItem: (k) => { items.delete(k); } }),
  });
  const world = { visible: true, permission, status: ok(ready) as LabResult<LabStatus>, calls: [] as string[], timeouts: [] as (number | undefined)[] };
  const vis = new Set<() => void>();
  const api = (k: string): PairApi => ({
    status: (_, ms) => { world.calls.push(`status ${k.slice(0, 2)}`); world.timeouts.push(ms); return Promise.resolve(world.status); },
    openWindow: () => { world.calls.push('open'); world.status = ok(open); return Promise.resolve(ok({ code: '023-481772', expiresInS: 600 })); },
    closeWindow: () => { world.calls.push('close'); world.status = ok({ ...ready, closedReason: 'manual' }); return Promise.resolve(ok(true as const)); },
  });
  const deps = {
    keys, api, visible: () => world.visible, permission: () => Promise.resolve(world.permission), now: () => Date.now(),
    onVisibility: (l: () => void) => { vis.add(l); return () => { vis.delete(l); }; },
  };
  const c = createPairController(deps);
  const phases: string[] = [];
  c.subscribe(() => { const { phase } = c.get(); if (phases.at(-1) !== phase) phases.push(phase); });
  return {
    c, keys, world, deps, items, phases, vis,
    show(v: boolean) { world.visible = v; for (const l of vis) l(); },
    launch(k: string) { location.hash = `#tutor-key=${k}`; keys.capture(); },
  };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 21, 14) }); });
afterEach(() => { vi.useRealTimers(); });

describe('no_key', () => {
  it('makes no request at all without a key, however long the page is open and whatever is pressed', async () => {
    const t = setup({ key: null });
    const fetchFn = vi.fn<typeof fetch>();
    const permission = vi.fn(() => Promise.resolve<Permission>('prompt'));
    const c = createPairController({ ...t.deps, permission, api: (k) => createLabApi(k, { fetchFn }) });
    const globalFetch = vi.spyOn(globalThis, 'fetch');
    c.start();
    expect(c.get().phase).toBe('no_key');
    await tick(120_000);
    t.show(false); t.show(true);
    await c.open(); await c.close();
    await tick(120_000);
    expect(c.get()).toMatchObject({ phase: 'no_key', refused: false });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(globalFetch).not.toHaveBeenCalled();
    expect(permission).not.toHaveBeenCalled();
    c.stop();
  });

  it('a 403 clears the key, says so, and stops asking', async () => {
    const t = setup();
    t.c.start();
    await tick();
    expect(t.c.get().phase).toBe('ready');
    t.world.status = { kind: 'forbidden' };
    await tick(3000);
    expect(t.c.get()).toMatchObject({ phase: 'no_key', refused: true, status: null });
    expect(t.items.size).toBe(0);
    const n = t.world.calls.length;
    await tick(60_000);
    expect(t.world.calls).toHaveLength(n);
  });

  it('a 403 on the button clears the key too', async () => {
    const t = setup();
    const c = createPairController({ ...t.deps, api: (k) => ({ ...t.deps.api(k), openWindow: () => Promise.resolve({ kind: 'forbidden' }) }) });
    c.start();
    await tick();
    await c.open();
    expect(c.get()).toMatchObject({ phase: 'no_key', refused: true });
  });

  it('connects when a launcher link arrives in the open tab', async () => {
    const t = setup({ key: null });
    t.c.start();
    t.launch(KEY2);
    await tick();
    expect(t.c.get()).toMatchObject({ phase: 'ready', refused: false });
    expect(t.world.calls).toEqual(['status ff']);
  });
});

describe('connecting and not_laptop', () => {
  it('connecting → not_laptop → ready', async () => {
    const t = setup();
    t.world.status = { kind: 'unreachable' };
    t.c.start();
    expect(t.c.get().phase).toBe('connecting');
    await tick();
    expect(t.c.get().phase).toBe('not_laptop');
    expect(t.items.size).toBe(1);
    t.world.status = ok(ready);
    await tick(3000);
    expect(t.phases).toEqual(['connecting', 'not_laptop', 'ready']);
    expect(t.world.timeouts).toEqual([1000, 1000]);
  });

  it('waits for the browser permission question instead of timing out after 1 s', async () => {
    const t = setup({ permission: 'prompt' });
    t.c.start();
    await tick();
    expect(t.world.timeouts).toEqual([60_000]);
    await tick(3000);
    expect(t.world.timeouts).toEqual([60_000, 1000]);
  });

  it('reports a blocked permission', async () => {
    const t = setup({ permission: 'denied' });
    t.world.status = { kind: 'unreachable' };
    t.c.start();
    await tick();
    expect(t.c.get()).toMatchObject({ phase: 'not_laptop', permission: 'denied' });
  });

  it('keeps the code through one missed answer and drops it on the second', async () => {
    const t = setup();
    t.world.status = ok(open);
    t.c.start();
    await tick();
    t.world.status = { kind: 'unreachable' };
    await tick(2000);
    expect(t.c.get()).toMatchObject({ phase: 'pairing', status: { code: '023-481772' } });
    await tick(1000);
    expect(t.c.get()).toMatchObject({ phase: 'not_laptop', status: null });
  });
});

describe('starting, ready, pairing, closed', () => {
  it('starting → ready, and counts how long it has been starting', async () => {
    const t = setup();
    t.world.status = ok({ ...ready, speechReady: false });
    t.c.start();
    await tick();
    const since = t.c.get().startingSinceMs;
    expect(t.c.get().phase).toBe('starting');
    await tick(6000);
    expect(t.c.get().startingSinceMs).toBe(since);
    t.world.status = ok({ ...ready, geminiOk: false });
    await tick(3000);
    expect(t.c.get()).toMatchObject({ phase: 'starting', startingSinceMs: null });
    t.world.status = ok(ready);
    await tick(3000);
    expect(t.phases).toEqual(['connecting', 'starting', 'ready']);
  });

  it('ready → pairing on the button (code at once) → closed on Close pairing', async () => {
    const t = setup();
    t.c.start();
    await tick();
    const press = t.c.open();
    expect(t.c.get().busy).toBe('opening');
    await press;
    expect(t.c.get()).toMatchObject({ phase: 'pairing', busy: null, status: { code: '023-481772', expiresInS: 600, paired: [] } });
    t.world.status = ok({ ...open, paired: [{ n: 1, device6: 'a3f9c1' }] });
    await tick(2000);
    expect(t.c.get().status?.paired).toHaveLength(1);
    await t.c.close();
    expect(t.c.get()).toMatchObject({ phase: 'closed', status: { code: null, closedReason: 'manual' } });
    expect(t.c.get().status?.paired).toHaveLength(1);
  });

  it.each(['timeout', 'wrong_codes'] as const)('pairing → closed (%s) → pairing with New code', async (closedReason) => {
    const t = setup();
    t.world.status = ok(open);
    t.c.start();
    await tick();
    t.world.status = ok({ ...ready, closedReason });
    await tick(2000);
    expect(t.c.get()).toMatchObject({ phase: 'closed', status: { closedReason, code: null } });
    await t.c.open();
    expect(t.c.get().phase).toBe('pairing');
  });

  it('asks again right when the code runs out', async () => {
    const t = setup();
    t.world.status = ok({ ...open, expiresInS: 1 });
    t.c.start();
    await tick();
    t.world.status = ok({ ...ready, closedReason: 'timeout' });
    await tick(1100);
    expect(t.c.get().phase).toBe('closed');
  });

  it('shows why the laptop refused, and stays usable', async () => {
    const t = setup();
    const c = createPairController({ ...t.deps, api: (k) => ({ ...t.deps.api(k), openWindow: () => Promise.resolve({ kind: 'refused', code: 'network_not_24' }) }) });
    c.start();
    await tick();
    await c.open();
    await tick();
    expect(c.get()).toMatchObject({ phase: 'ready', busy: null });
    expect(c.get().problem).toContain('lab Wi-Fi');
  });

  it('an answer that was already on its way when the button was pressed is ignored', async () => {
    const t = setup();
    let late: (r: LabResult<LabStatus>) => void = () => {};
    let first = true;
    const c = createPairController({
      ...t.deps,
      api: (k) => ({ ...t.deps.api(k), status: () => { if (first) { first = false; return Promise.resolve(ok(ready)); } return new Promise((r) => { late = r; }); } }),
    });
    c.start();
    await tick();
    await tick(3000);
    await c.open();
    late(ok(ready));
    await tick();
    expect(c.get().phase).toBe('pairing');
  });
});

describe('polling', () => {
  const count = async (t: ReturnType<typeof setup>, ms: number) => { const n = t.world.calls.length; await tick(ms); return t.world.calls.length - n; };

  it('3 s while visible, 2 s while pairing, 30 s when hidden, at once when shown again', async () => {
    const t = setup();
    t.c.start();
    await tick();
    expect(await count(t, 30_000)).toBe(10);
    t.world.status = ok(open);
    await tick(3000);
    expect(await count(t, 30_000)).toBe(15);
    t.show(false);
    expect(await count(t, 29_000)).toBe(0);
    expect(await count(t, 1000)).toBe(1);
    const n = t.world.calls.length;
    t.show(true);
    await tick();
    expect(t.world.calls.length - n).toBe(1);
  });

  it('leaving the page stops everything and forgets the code', async () => {
    const t = setup();
    t.world.status = ok(open);
    t.c.start();
    await tick();
    t.c.stop();
    const left: PairSnapshot = t.c.get();
    expect(left.status).toBeNull();
    expect(JSON.stringify(left)).not.toContain('481772');
    expect(await count(t, 120_000)).toBe(0);
    expect(t.vis.size).toBe(0);
    // React StrictMode mounts twice: start again works.
    t.c.start();
    await tick();
    expect(t.c.get().phase).toBe('pairing');
  });

  it('the code never reaches storage', async () => {
    const t = setup();
    t.c.start();
    await tick();
    await t.c.open();
    await tick(10_000);
    expect([...t.items]).toEqual([['virle.tutorKey', KEY]]);
  });
});
