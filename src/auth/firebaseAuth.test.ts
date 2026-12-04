import { beforeEach, describe, expect, it, vi } from 'vitest';

const fa = vi.hoisted(() => {
  class GoogleAuthProvider {
    params: Record<string, string> = {};
    setCustomParameters(p: Record<string, string>) { this.params = p; return this; }
  }
  return {
    GoogleAuthProvider,
    onAuthStateChanged: vi.fn<(auth: unknown, cb: (user: unknown) => void) => () => void>(),
    signInWithPopup: vi.fn<(auth: unknown, provider: unknown) => Promise<unknown>>(),
    signOut: vi.fn<(auth: unknown) => Promise<void>>(),
  };
});

vi.mock('firebase/auth', () => fa);

const { createAuthClient } = await import('./firebaseAuth.ts');
const auth = { name: 'fake-auth' } as unknown as Parameters<typeof createAuthClient>[0];

describe('createAuthClient', () => {
  beforeEach(() => {
    fa.onAuthStateChanged.mockReset();
    fa.signInWithPopup.mockReset();
    fa.signOut.mockReset();
  });

  it('watch maps Firebase users to AuthUser and null to null, and returns the unsubscribe', () => {
    const off = vi.fn();
    let emit: (u: unknown) => void = () => {};
    fa.onAuthStateChanged.mockImplementation((_a, cb) => { emit = cb; return off; });
    const seen: unknown[] = [];
    const unwatch = createAuthClient(auth).watch((u) => seen.push(u));
    emit({ uid: 'u1', email: 'a@b.c', emailVerified: true, displayName: 'not copied' });
    emit(null);
    expect(seen).toEqual([{ uid: 'u1', email: 'a@b.c', emailVerified: true }, null]);
    expect(fa.onAuthStateChanged.mock.calls[0][0]).toBe(auth);
    unwatch();
    expect(off).toHaveBeenCalledOnce();
  });

  it('signIn opens the Google pop-up with the account chooser', async () => {
    fa.signInWithPopup.mockResolvedValue({ user: {} });
    await createAuthClient(auth).signIn();
    const [a, provider] = fa.signInWithPopup.mock.calls[0];
    expect(a).toBe(auth);
    expect(provider).toBeInstanceOf(fa.GoogleAuthProvider);
    expect((provider as InstanceType<typeof fa.GoogleAuthProvider>).params).toEqual({ prompt: 'select_account' });
  });

  it('signIn rejects with the Firebase error so the provider can read its code', async () => {
    const err = Object.assign(new Error('Firebase: Error (auth/popup-blocked).'), { code: 'auth/popup-blocked' });
    fa.signInWithPopup.mockRejectedValue(err);
    await expect(createAuthClient(auth).signIn()).rejects.toBe(err);
  });

  it('signOut signs out of this auth instance', async () => {
    fa.signOut.mockResolvedValue(undefined);
    await createAuthClient(auth).signOut();
    expect(fa.signOut).toHaveBeenCalledWith(auth);
  });
});
