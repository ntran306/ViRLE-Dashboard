import { describe, expect, it } from 'vitest';
import { activeLabelIds, MAX_LABELS_PER_SESSION, type LabelData } from '../model/labels.ts';
import { assignKey, demoLabelData, labelEditBlocker, labelErrorMessage, visibleLabels } from './labelState.ts';

const L = '-Olabel1000000000000', M = '-Olabel2000000000000';
const server: LabelData = {
  defs: new Map([[L, { name: 'New name', color: 'teal', archived: false, by: 'b', atMs: 2 }]]),
  assigns: new Map([['r1', new Map([[L, { on: true, by: 'b', atMs: 2 }]])]]),
};

describe('visibleLabels', () => {
  it('nothing pending: the server data itself', () => {
    expect(visibleLabels(server, new Map(), new Map())).toBe(server);
  });
  it('a pending write keeps the value from before it (or none)', () => {
    const v = visibleLabels(server, new Map([[L, { name: 'Old name', color: 'blue', archived: false, by: 'a', atMs: 1 }], [M, null]]), new Map([[assignKey('r1', L), null], [assignKey('r2', M), { on: false, by: 'a', atMs: 1 }]]));
    expect(v.defs.get(L)?.name).toBe('Old name');
    expect(v.defs.has(M)).toBe(false);
    expect(v.assigns.has('r1')).toBe(false);
    expect(v.assigns.get('r2')?.get(M)?.on).toBe(false);
    expect(server.assigns.get('r1')?.get(L)?.on).toBe(true); // not mutated
  });
});

describe('blocker and errors', () => {
  it('same conditions as the flag control', () => {
    expect(labelEditBlocker({ mode: 'firebase', status: 'ready', email: null, connection: 'online' })).toMatch(/Sign in/);
    expect(labelEditBlocker({ mode: 'firebase', status: 'ready', email: 'a@b.c', connection: 'offline' })).toMatch(/Offline/);
    expect(labelEditBlocker({ mode: 'fixture', status: 'ready', email: null, connection: 'static' })).toBeNull();
  });
  it('permission denied reads as a rules / reader-list problem', () => {
    expect(labelErrorMessage(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }))).toMatch(/label rules/);
    expect(labelErrorMessage(new Error('boom'))).toBe('boom');
  });
});

describe('demo labels (fixture)', () => {
  it('10 labels on 60 sessions, the last archived, within the per-session limit', () => {
    const runs = Array.from({ length: 80 }, (_, i) => `run${i}`);
    const d = demoLabelData(runs, 1e12);
    expect(d.defs.size).toBe(10);
    expect(d.assigns.size).toBe(60);
    expect([...d.defs.values()].filter((x) => x.archived)).toHaveLength(1);
    expect(new Set([...d.defs.values()].map((x) => x.name.toLowerCase())).size).toBe(10);
    for (const r of runs) expect(activeLabelIds(r, d).length).toBeLessThanOrEqual(MAX_LABELS_PER_SESSION);
    expect(new Set(runs.flatMap((r) => activeLabelIds(r, d))).size).toBe(10);
  });
});
