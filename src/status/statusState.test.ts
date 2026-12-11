import { describe, expect, it } from 'vitest';
import { defaultConfig as config } from '../model/config.ts';
import { normalize } from '../model/normalize.ts';
import { applyOverride } from '../model/statusOverride.ts';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { draftFor, draftInput, markCompleted, recordedStatus, statusEditBlocker, statusErrorMessage } from './statusState.ts';

const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;
// User2: quit_early, M0 + M1 completed, M2 left.
const U2 = cases.find((s) => s.runId === '20261112T160000Z_c002')!;
const DONE = cases.find((s) => s.status === 'completed')!;

describe('dialog drafts (overall status only)', () => {
  it('starts "as recorded" without an override, and from the override with one', () => {
    expect(draftFor(U2)).toEqual({ status: 'recorded', note: '' });
    const e = applyOverride(U2, { status: 'completed', by: 'a', atMs: 1 });
    expect(draftFor(e)).toEqual({ status: 'completed', note: '' });
    expect(recordedStatus(e)).toBe('quit_early');
    expect(Object.keys(draftFor(e))).not.toContain('modules');
  });
  it('"Mark completed" sets status completed, unless the headset already recorded it', () => {
    const d = markCompleted(U2, 'n');
    expect(d).toEqual({ status: 'completed', note: 'n' });
    expect(draftInput(d)).toEqual({ status: 'completed', note: 'n' });
    expect(markCompleted(DONE, '')).toEqual({ status: 'recorded', note: '' });
  });
  it('draftInput: nothing to write when as recorded; trims the note; never has modules', () => {
    expect(draftInput(draftFor(U2))).toBeNull();
    expect(draftInput({ status: 'in_progress', note: ' x ' })).toEqual({ status: 'in_progress', note: 'x' });
    expect(draftInput({ status: 'quit_early', note: '  ' })).toEqual({ status: 'quit_early' });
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
