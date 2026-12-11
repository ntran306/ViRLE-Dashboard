import { describe, expect, it } from 'vitest';
import { defaultConfig as config } from '../model/config.ts';
import { normalize } from '../model/normalize.ts';
import { applyOverride } from '../model/statusOverride.ts';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { allCompleted, draftFor, draftInput, reachedModules, recordedState, statusEditBlocker, statusErrorMessage } from './statusState.ts';

const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
// User2: quit_early, M0 + M1 completed, M2 left.
const U2 = cases.find((s) => s.runId === '20261112T160000Z_c002')!;

describe('dialog drafts', () => {
  it('starts "as recorded" without an override, and from the override with one', () => {
    expect(draftFor(U2)).toEqual({ status: 'recorded', modules: { M0: 'recorded', M1: 'recorded', M2: 'recorded' }, note: '' });
    const e = applyOverride(U2, { status: 'completed', modules: { M2: 'completed' }, by: 'a', atMs: 1 });
    expect(draftFor(e)).toEqual({ status: 'completed', modules: { M0: 'recorded', M1: 'recorded', M2: 'completed' }, note: '' });
    expect(recordedState(e, 'M2')).toBe('left');
    expect(reachedModules(U2)).toEqual(['M0', 'M1', 'M2']);
  });
  it('"Mark completed (all modules reached)" sets only what the headset did not record as completed', () => {
    const d = allCompleted(U2, 'n');
    expect(d).toEqual({ status: 'completed', modules: { M0: 'recorded', M1: 'recorded', M2: 'completed' }, note: 'n' });
    expect(draftInput(d)).toEqual({ status: 'completed', modules: { M2: 'completed' }, note: 'n' });
  });
  it('draftInput: nothing to write when everything is as recorded; trims the note', () => {
    expect(draftInput(draftFor(U2))).toBeNull();
    expect(draftInput({ status: 'recorded', modules: { M2: 'not_started' }, note: '  ' })).toEqual({ modules: { M2: 'not_started' } });
    expect(draftInput({ status: 'in_progress', modules: {}, note: ' x ' })).toEqual({ status: 'in_progress', note: 'x' });
  });
});

it('statusEditBlocker uses the flag conditions with status wording', () => {
  const ok = { mode: 'firebase' as const, status: 'ready' as const, email: 'a@x.org', connection: 'online' as const };
  expect(statusEditBlocker(ok)).toBeNull();
  expect(statusEditBlocker({ ...ok, email: null })).toBe('Sign in to set a status.');
  expect(statusEditBlocker({ ...ok, connection: 'offline' })).toMatch(/^Offline: the status/);
  expect(statusEditBlocker({ ...ok, status: 'loading' })).toMatch(/Loading status/);
});

it('statusErrorMessage explains permission errors', () => {
  expect(statusErrorMessage(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }))).toMatch(/status rules must be published/);
  expect(statusErrorMessage(new Error('boom'))).toBe('boom');
});
