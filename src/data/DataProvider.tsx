import { useEffect, useState, type ReactNode } from 'react';
import { defaultConfig, normalize } from '../model/index.ts';
import { createSource } from './index.ts';
import { DataContext, type DataState } from './useData.ts';

/** Subscribes to the configured source and normalizes every raw value it delivers. */
export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DataState>({ phase: 'loading' });

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    createSource().then((source) => {
      if (cancelled) return;
      setState({ phase: 'loading', source: source.label });
      unsubscribe = source.subscribe(
        (raw) => setState({ phase: 'ready', source: source.label, dataset: normalize(raw, defaultConfig, Date.now()) }),
        (error) => setState({ phase: 'error', source: source.label, error }),
      );
    }, (error: unknown) => setState({ phase: 'error', error: error instanceof Error ? error : new Error(String(error)) }));
    return () => { cancelled = true; unsubscribe?.(); };
  }, []);

  return <DataContext.Provider value={state}>{children}</DataContext.Provider>;
}
