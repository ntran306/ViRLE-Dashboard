import { useEffect, useReducer, type ReactNode } from 'react';
import { AccessGate } from '../auth/AccessGate.tsx';
import { useAuth } from '../auth/AuthContext.ts';
import { defaultConfig, normalize } from '../model/index.ts';
import { dataReducer, INITIAL_DATA_STATE } from './dataState.ts';
import { toError } from './errors.ts';
import { createSource, FORCED_VIEWER } from './index.ts';
import { rememberRaw } from './rawSnapshot.ts';
import { DataContext } from './useData.ts';

/**
 * Subscribes to the configured source once reading is allowed (signed in, or fixtures) and normalizes every raw
 * value it delivers. Signing out drops the data. Children render behind AccessGate (sign-in / not-on-list screens).
 */
export function DataProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const [state, dispatch] = useReducer(dataReducer, INITIAL_DATA_STATE);
  // Re-subscribe per signed-in user; null = must not read yet. dev:viewer never loads the sessions (D5).
  const reader = FORCED_VIEWER ? null : auth.status === 'disabled' ? 'fixture' : auth.status === 'signed-in' ? auth.user.uid : null;

  useEffect(() => {
    if (reader === null) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    createSource().then(
      (source) => {
        if (cancelled) return;
        dispatch({ type: 'source', label: source.label, live: source.live });
        unsubscribe = source.subscribe(
          (raw) => {
            if (cancelled) return;
            const now = Date.now();
            const dataset = normalize(raw, defaultConfig, now);
            rememberRaw(dataset, raw);
            dispatch({ type: 'data', dataset, atMs: now });
          },
          (error) => {
            if (!cancelled) dispatch({ type: 'error', error });
          },
          (status) => {
            if (!cancelled) dispatch({ type: 'connected', connected: status.connected, atMs: Date.now() });
          },
        );
      },
      (error: unknown) => {
        if (!cancelled) dispatch({ type: 'error', error: toError(error) });
      },
    );
    return () => {
      cancelled = true;
      unsubscribe?.();
      dispatch({ type: 'reset' });
    };
  }, [reader]);

  return (
    <DataContext.Provider value={state}>
      <AccessGate>{children}</AccessGate>
    </DataContext.Provider>
  );
}
