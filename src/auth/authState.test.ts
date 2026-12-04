import { describe, expect, it } from 'vitest';
import { authErrorCode, authReducer, describeAuthError, readerKey, type AuthAction, type AuthState, type AuthUser } from './authState.ts';

const user: AuthUser = { uid: 'u1', email: 'jane.doe@gmail.com', emailVerified: true };
const run = (from: AuthState, actions: AuthAction[]) => actions.reduce(authReducer, from);
const checking: AuthState = { status: 'checking' };
const signedOut: AuthState = { status: 'signed-out', pending: false };

describe('authReducer', () => {
  it('checking → signed-in when a saved session is restored', () => {
    expect(run(checking, [{ type: 'user', user }])).toEqual({ status: 'signed-in', user });
  });

  it('checking → signed-out when there is no saved session', () => {
    expect(run(checking, [{ type: 'user', user: null }])).toEqual(signedOut);
  });

  it('sign-in: start sets pending and clears the old error; the user event signs in', () => {
    const failed: AuthState = { status: 'signed-out', pending: false, error: 'old' };
    const pending = run(failed, [{ type: 'sign-in-start' }]);
    expect(pending).toEqual({ status: 'signed-out', pending: true });
    expect(run(pending, [{ type: 'user', user }])).toEqual({ status: 'signed-in', user });
  });

  it('a closed pop-up returns to signed-out with no error', () => {
    expect(run(signedOut, [{ type: 'sign-in-start' }, { type: 'sign-in-failed', code: 'auth/popup-closed-by-user' }])).toEqual(signedOut);
  });

  it('a blocked pop-up shows a message', () => {
    const s = run(signedOut, [{ type: 'sign-in-start' }, { type: 'sign-in-failed', code: 'auth/popup-blocked' }]);
    expect(s).toMatchObject({ status: 'signed-out', pending: false });
    expect(s.status === 'signed-out' && s.error).toMatch(/pop-up/);
  });

  it('a late user(null) keeps the sign-in error', () => {
    const failed: AuthState = { status: 'signed-out', pending: false, error: 'boom' };
    expect(run(failed, [{ type: 'user', user: null }])).toEqual(failed);
  });

  it('sign out: signed-in → signed-out', () => {
    expect(run({ status: 'signed-in', user }, [{ type: 'user', user: null }])).toEqual(signedOut);
  });

  it('sign-in-start / sign-in-failed are ignored unless signed out', () => {
    const signedIn: AuthState = { status: 'signed-in', user };
    expect(authReducer(signedIn, { type: 'sign-in-start' })).toBe(signedIn);
    expect(authReducer(signedIn, { type: 'sign-in-failed', code: 'auth/popup-blocked' })).toBe(signedIn);
    expect(authReducer(checking, { type: 'sign-in-start' })).toBe(checking);
  });

  it('unavailable SDK → signed-out with the message', () => {
    expect(run(checking, [{ type: 'unavailable', message: 'no sdk' }])).toEqual({ status: 'signed-out', pending: false, error: 'no sdk' });
  });

  it('disabled (fixture mode) never changes', () => {
    const disabled: AuthState = { status: 'disabled' };
    for (const a of [{ type: 'user', user }, { type: 'user', user: null }, { type: 'sign-in-start' }, { type: 'unavailable', message: 'x' }] as AuthAction[]) {
      expect(authReducer(disabled, a)).toBe(disabled);
    }
  });
});

describe('auth errors', () => {
  it('reads the Firebase error code', () => {
    expect(authErrorCode(Object.assign(new Error('Firebase: Error (auth/popup-blocked).'), { code: 'auth/popup-blocked' }))).toBe('auth/popup-blocked');
    expect(authErrorCode(new Error('plain'))).toBe('unknown');
    expect(authErrorCode(undefined)).toBe('unknown');
  });

  it.each([
    ['auth/popup-closed-by-user', undefined],
    ['auth/cancelled-popup-request', undefined],
    ['auth/user-cancelled', undefined],
    ['auth/popup-blocked', /Allow pop-ups/],
    ['auth/unauthorized-domain', /Authorized domains/],
    ['auth/operation-not-allowed', /not enabled/],
    ['auth/network-request-failed', /Network error/],
    ['auth/internal-error', /\(auth\/internal-error\)/],
  ])('%s', (code, expected) => {
    const msg = describeAuthError(code);
    if (expected === undefined) expect(msg).toBeUndefined();
    else expect(msg).toMatch(expected);
  });
});

describe('readerKey', () => {
  it('lower-cases and replaces every "." with ","', () => {
    expect(readerKey('Jane.Doe@Gmail.com')).toBe('jane,doe@gmail,com');
    expect(readerKey('a.b.c@x.y.z')).toBe('a,b,c@x,y,z');
    expect(readerKey('nodots@host')).toBe('nodots@host');
  });
});
