// A one-shot async read bound to a key (run id, participant id): loads when `enabled`, again when the key changes.
import { useEffect, useState } from 'react';

export type OnDemand<T> = { state: 'idle' } | { state: 'loading' } | { state: 'error'; error: string } | { state: 'ready'; value: T };

export function useOnDemand<T>(key: string, enabled: boolean, load: (key: string) => Promise<T>): OnDemand<T> {
  const [result, setResult] = useState<{ key: string; value: OnDemand<T> }>({ key: '', value: { state: 'idle' } });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    load(key).then(
      (value) => { if (live) setResult({ key, value: { state: 'ready', value } }); },
      (e: unknown) => { if (live) setResult({ key, value: { state: 'error', error: e instanceof Error ? e.message : String(e) } }); },
    );
    return () => { live = false; };
  }, [key, enabled, load]);
  if (!enabled) return { state: 'idle' };
  return result.key === key ? result.value : { state: 'loading' };
}
