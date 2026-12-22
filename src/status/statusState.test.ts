import { describe, expect, it } from 'vitest';
import { defaultConfig as config } from '../model/config.ts';
import { normalize } from '../model/normalize.ts';
import { applyOverride } from '../model/statusOverride.ts';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { assertReason, clearInput, draftFor, draftInput, markCompleted, REASON_MIN, reasonProblem, recordedStatus, statusEditBlocker, statusErrorMessage, statusFacts } from './statusState.ts';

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
  it('"Mark complete" sets status completed, unless the counting rules already give completed', () => {
    const d = markCompleted(U2, 'did all modules');
    expect(d).toEqual({ status: 'completed', note: 'did all modules' });
    expect(draftInput(d)).toEqual({ status: 'completed', note: 'did all modules' });
    expect(markCompleted(DONE, '')).toEqual({ status: 'recorded', note: '' });
  });
  it('draftInput: nothing to write when as recorded; trims the reason; never has modules', () => {
    expect(draftInput(draftFor(U2))).toBeNull();
    expect(draftInput({ status: 'in_progress', note: '  still going  ' })).toEqual({ status: 'in_progress', note: 'still going' });
  });
});

describe('statusFacts: the session page shows a difference without opening Details', () => {
  const quit = { status: 'quit_early', recordedStatus: 'quit_early' } as const;
  it('all three agree: no difference', () => {
    expect(statusFacts(quit)).toEqual({ automatic: 'quit_early', final: 'quit_early', byHand: false, headset: 'quit_early', differ: false });
  });
  it('set by hand to another status: the final one differs', () => {
    const e = applyOverride(U2, { status: 'completed', by: 'a', atMs: 1 });
    expect(statusFacts(e)).toMatchObject({ automatic: 'quit_early', final: 'completed', byHand: true, differ: true });
  });
  it('set by hand to the status it already had: marked manual, but no difference', () => {
    const e = applyOverride({ ...U2, recordedStatus: 'quit_early' }, { status: 'quit_early', by: 'a', atMs: 1 });
    expect(statusFacts(e)).toMatchObject({ byHand: true, differ: false });
  });
  it('the headset wrote something else than the counting rules give', () => {
    expect(statusFacts({ status: 'completed', recordedStatus: 'quit_early' })).toMatchObject({ byHand: false, differ: true });
    expect(statusFacts({ status: 'stale', recordedStatus: 'in_progress' }).differ).toBe(true);
  });
  it('set by hand to what the headset wrote: the automatic one still differs', () => {
    const e = applyOverride({ ...U2, recordedStatus: 'completed' }, { status: 'completed', by: 'a', atMs: 1 });
    expect(statusFacts(e)).toMatchObject({ automatic: 'quit_early', final: 'completed', headset: 'completed', differ: true });
  });
  it('no headset status (scene rows without a run row) is not a difference', () => {
    expect(statusFacts({ status: 'unknown' })).toEqual({ automatic: 'unknown', final: 'unknown', byHand: false, differ: false });
  });
});

describe('B1: an override needs a reason (≥ 5 characters)', () => {
  it('reasonProblem: empty, blank and short reasons are refused; 5 characters (trimmed) pass', () => {
    expect(REASON_MIN).toBe(5);
    expect(reasonProblem('')).toMatch(/Give a reason/);
    expect(reasonProblem('     ')).toMatch(/Give a reason/);
    expect(reasonProblem(' abcd ')).toMatch(/at least 5/);
    expect(reasonProblem(' abcde ')).toBeNull();
  });
  it('draftInput: no input (nothing can be saved) without a reason', () => {
    expect(draftInput({ status: 'completed', note: '' })).toBeNull();
    expect(draftInput({ status: 'quit_early', note: 'n' })).toBeNull();
    expect(draftInput({ status: 'quit_early', note: '  abcd  ' })).toBeNull();
    expect(draftInput({ status: 'quit_early', note: 'abcde' })).toEqual({ status: 'quit_early', note: 'abcde' });
  });
  it('clearInput: a clear needs a reason too', () => {
    expect(clearInput('ok')).toBeNull();
    expect(clearInput(' set by mistake ')).toEqual({ cleared: true, note: 'set by mistake' });
  });
  it('assertReason: the provider refuses an input without one', () => {
    expect(() => assertReason({ status: 'completed' })).toThrow(/Give a reason/);
    expect(() => assertReason({ cleared: true, note: 'x' })).toThrow(/at least 5/);
    expect(() => assertReason({ status: 'completed', note: 'protocol says done' })).not.toThrow();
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
