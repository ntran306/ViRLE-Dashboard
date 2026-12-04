import { describe, expect, it } from 'vitest';
import type { Dataset } from '../model/index.ts';
import { dataReducer, INITIAL_DATA_STATE, type DataAction, type DataState } from './dataState.ts';
import { errorKind } from './errors.ts';

const dataset = (loadedAtMs: number): Dataset => ({ loadedAtMs, sessions: [], warnings: [] });
const run = (actions: DataAction[], from: DataState = INITIAL_DATA_STATE) => actions.reduce(dataReducer, from);
const firebase: DataAction = { type: 'source', label: 'firebase', live: true };
const conn = (connected: boolean, atMs: number): DataAction => ({ type: 'connected', connected, atMs });
const rtdbError = (code: string) => Object.assign(new Error(`${code} at /virle: reason`), { code: code.toUpperCase() });

describe('dataReducer', () => {
  it('a live source starts loading + connecting; a fixture source is static', () => {
    expect(run([firebase])).toEqual({ phase: 'loading', source: 'firebase', live: { connection: 'connecting' } });
    expect(run([{ type: 'source', label: 'fixture: cases', live: false }]).live).toEqual({ connection: 'static' });
  });

  it('data → ready with lastUpdateMs, keeping the source label', () => {
    const s = run([firebase, { type: 'data', dataset: dataset(10), atMs: 10 }]);
    expect(s).toEqual({ phase: 'ready', source: 'firebase', dataset: dataset(10), live: { connection: 'connecting', lastUpdateMs: 10 } });
    const s2 = run([{ type: 'data', dataset: dataset(20), atMs: 20 }], s);
    expect(s2.live?.lastUpdateMs).toBe(20);
  });

  it.each([
    // [from, connected, expected connection, expected offlineSinceMs]
    ['connecting', false, 'connecting', undefined],
    ['connecting', true, 'online', undefined],
    ['online', false, 'offline', 500],
    ['online', true, 'online', undefined],
    ['offline', false, 'offline', 100],
    ['offline', true, 'online', undefined],
    ['static', true, 'static', undefined],
    ['static', false, 'static', undefined],
  ] as const)('connection %s + connected=%s → %s', (from, connected, to, since) => {
    const start: DataState = { phase: 'loading', live: from === 'offline' ? { connection: 'offline', offlineSinceMs: 100 } : { connection: from } };
    const s = dataReducer(start, conn(connected, 500));
    expect(s.live?.connection).toBe(to);
    expect(s.live?.offlineSinceMs).toBe(since);
  });

  it('keeps the last dataset while offline and after reconnecting', () => {
    const ready = run([firebase, conn(true, 1), { type: 'data', dataset: dataset(2), atMs: 2 }]);
    const offline = run([conn(false, 3)], ready);
    expect(offline).toMatchObject({ phase: 'ready', dataset: dataset(2), live: { connection: 'offline', offlineSinceMs: 3, lastUpdateMs: 2 } });
    const back = run([conn(true, 4)], offline);
    expect(back).toMatchObject({ phase: 'ready', dataset: dataset(2), live: { connection: 'online', lastUpdateMs: 2 } });
    expect(back.live).not.toHaveProperty('offlineSinceMs');
  });

  it('returns the same state object when the connection does not change', () => {
    const online = run([firebase, conn(true, 1)]);
    expect(dataReducer(online, conn(true, 2))).toBe(online);
  });

  it('error → error phase with kind, keeping source and live status', () => {
    const s = run([firebase, conn(true, 1), { type: 'error', error: rtdbError('permission_denied') }]);
    expect(s).toMatchObject({ phase: 'error', source: 'firebase', kind: 'permission-denied', live: { connection: 'online' } });
  });

  it('reset drops data (sign-out)', () => {
    const ready = run([firebase, { type: 'data', dataset: dataset(1), atMs: 1 }]);
    expect(dataReducer(ready, { type: 'reset' })).toBe(INITIAL_DATA_STATE);
  });
});

describe('errorKind', () => {
  it.each([
    [rtdbError('permission_denied'), 'permission-denied'],
    [new Error('permission_denied at /virle: Client doesn\'t have permission to access the desired data.'), 'permission-denied'],
    [Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }), 'permission-denied'],
    [rtdbError('too_big'), 'too-big'],
    [rtdbError('unavailable'), 'network'],
    [Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), { code: 'auth/network-request-failed' }), 'network'],
    [new TypeError('Failed to fetch'), 'network'],
    [new Error('fixtures/x.json not found'), 'unknown'],
    ['a string', 'unknown'],
    [null, 'unknown'],
  ])('%s → %s', (err, kind) => {
    expect(errorKind(err)).toBe(kind);
  });
});
