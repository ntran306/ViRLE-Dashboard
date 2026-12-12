import { describe, expect, it } from 'vitest';
import type { FlagRecord } from '../data/flagRecord.ts';
import { editBlocker, flagErrorMessage, historyText, isPermissionDenied, visibleFlags } from './flagState.ts';

const f = (devTrial: boolean, by = 'a@x.org'): FlagRecord => ({ devTrial, by, atMs: 1 });

describe('visibleFlags', () => {
  it('keeps the pre-write value of runs with a write in flight', () => {
    const server = new Map([['r1', f(true, 'new')], ['r2', f(false)]]);
    expect(visibleFlags(server, new Map())).toBe(server);
    const shown = visibleFlags(server, new Map([['r1', f(false, 'old')], ['r3', null]]));
    expect(shown.get('r1')?.by).toBe('old');
    expect(shown.get('r2')).toEqual(f(false));
    expect(shown.has('r3')).toBe(false);
    const fresh = visibleFlags(new Map([['r4', f(true)]]), new Map([['r4', null]]));
    expect(fresh.has('r4')).toBe(false); // first flag of a run: no label change until confirmed
  });
});

describe('editBlocker', () => {
  const ok = { mode: 'firebase' as const, status: 'ready' as const, email: 'a@x.org', connection: 'online' as const };
  it.each([
    [ok, null],
    [{ ...ok, email: null }, /Sign in/],
    [{ ...ok, status: 'error' as const }, /could not be loaded/],
    [{ ...ok, status: 'loading' as const }, /Loading/],
    [{ ...ok, connection: 'offline' as const }, /Offline/],
    [{ ...ok, connection: 'connecting' as const }, /Offline/],
    [{ mode: 'fixture' as const, status: 'ready' as const, email: null, connection: 'static' as const }, null],
  ])('%o', (ctx, expected) => {
    const r = editBlocker(ctx);
    if (expected === null) expect(r).toBeNull();
    else expect(r).toMatch(expected);
  });
});

it('flagErrorMessage explains permission errors', () => {
  expect(flagErrorMessage(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }))).toMatch(/reader list/);
  expect(flagErrorMessage(new Error('PERMISSION_DENIED: Permission denied'))).toMatch(/reader list/);
  expect(flagErrorMessage(new Error('boom'))).toBe('boom');
});

it('isPermissionDenied spots refused reads by code or message', () => {
  expect(isPermissionDenied(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }))).toBe(true);
  expect(isPermissionDenied(new Error('permission_denied at /dashboardFlags'))).toBe(true);
  expect(isPermissionDenied(new Error('network down'))).toBe(false);
  expect(isPermissionDenied(null)).toBe(false);
});

it('historyText', () => {
  expect(historyText(f(true, 'jane@x.org'), () => 'D')).toBe('Flagged as dev trial by jane@x.org on D');
  expect(historyText(f(false, 'jane@x.org'), () => 'D')).toBe('Confirmed as study by jane@x.org on D');
  expect(historyText({ ...f(true, 'jane@x.org'), reason: 'withdrew' }, () => 'D')).toBe('Flagged as dev trial (withdrew consent) by jane@x.org on D');
  expect(historyText({ ...f(true, 'jane@x.org'), reason: 'dev_trial' }, () => 'D')).toBe('Flagged as dev trial by jane@x.org on D');
});
