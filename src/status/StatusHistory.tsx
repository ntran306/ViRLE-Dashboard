// One line under the session header: the latest status override ("Set status completed, M4 completed by X on
// <date>"), with the earlier changes behind a toggle. Renders nothing for runs that never had an override.
import { useEffect, useState } from 'react';
import fl from '../flags/flags.module.css';
import { fmtDateTime } from '../lib/format.ts';
import { overrideHistoryText, type StatusOverride } from '../model/statusOverride.ts';
import { useStatusOverrides } from './StatusContext.ts';

const line = (e: StatusOverride) => (
  <>
    {overrideHistoryText(e, fmtDateTime)}
    {e.note ? <> · <span className={fl.quote}>“{e.note}”</span></> : null}
  </>
);

interface Loaded { runId: string; entries: StatusOverride[]; error: string | null }

export function StatusHistory({ runId }: { runId: string }) {
  const { watchHistory, status, readDenied } = useStatusOverrides();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (status !== 'ready') return;
    return watchHistory(runId, (entries) => setLoaded({ runId, entries, error: null }), (error) => setLoaded({ runId, entries: [], error }));
  }, [runId, status, watchHistory]);

  const current = status === 'ready' && loaded?.runId === runId ? loaded : null;
  const entries = current?.entries ?? [];
  const error = current?.error;

  if (readDenied) return null;
  if (error) return <div className={fl.history} role="status">Status history unavailable: {error}</div>;
  if (!entries.length) return null;
  const latest = entries[entries.length - 1];
  const earlier = entries.slice(0, -1).reverse();
  return (
    <div className={fl.history}>
      {line(latest)}
      {earlier.length ? (
        <>
          {' · '}
          <details>
            <summary>{earlier.length} earlier change{earlier.length === 1 ? '' : 's'}</summary>
            <ol>{earlier.map((e, i) => <li key={i}>{line(e)}</li>)}</ol>
          </details>
        </>
      ) : null}
    </div>
  );
}
