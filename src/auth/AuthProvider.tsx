import { useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { USE_FIXTURES } from '../data/index.ts';
import { toError } from '../data/errors.ts';
import { AuthContext, type AuthContextValue } from './AuthContext.ts';
import { authErrorCode, authReducer, type AuthState } from './authState.ts';
import type { AuthClient } from './firebaseAuth.ts';

async function loadAuthClient(): Promise<AuthClient> {
  const [{ getFirebase }, { createAuthClient }] = await Promise.all([import('../data/firebase.ts'), import('./firebaseAuth.ts')]);
  return createAuthClient(getFirebase().auth);
}

const INITIAL: AuthState = USE_FIXTURES ? { status: 'disabled' } : { status: 'checking' };

/** Google sign-in via Firebase Auth. With VITE_DATA_SOURCE=fixture it stays `disabled` and loads nothing. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(authReducer, INITIAL);
  const client = useRef<AuthClient | null>(null);

  useEffect(() => {
    if (USE_FIXTURES) return;
    let cancelled = false;
    let unwatch: (() => void) | undefined;
    loadAuthClient().then(
      (c) => {
        if (cancelled) return;
        client.current = c;
        unwatch = c.watch((user) => dispatch({ type: 'user', user }));
      },
      (err: unknown) => {
        if (!cancelled) dispatch({ type: 'unavailable', message: `Couldn't start Firebase: ${toError(err).message}` });
      },
    );
    return () => {
      cancelled = true;
      unwatch?.();
    };
  }, []);

  const signIn = useCallback(async () => {
    if (!client.current) return;
    dispatch({ type: 'sign-in-start' });
    try {
      await client.current.signIn();
    } catch (err) {
      dispatch({ type: 'sign-in-failed', code: authErrorCode(err) });
    }
  }, []);

  const signOut = useCallback(async () => {
    await client.current?.signOut();
  }, []);

  const value = useMemo<AuthContextValue>(() => ({ ...state, signIn, signOut }), [state, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
