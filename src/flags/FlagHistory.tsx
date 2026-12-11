// One line under the session header: the latest flag change ("Flagged as dev trial by X on <date>"), with the
// earlier changes behind a toggle. Renders nothing for runs that were never flagged.
import { History } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import type { FlagRecord } from '../data/flagRecord.ts';
import { fmtDateTime } from '../lib/format.ts';
import { useFlags } from './FlagsContext.ts';
import { historyText } from './flagState.ts';
import styles from './flags.module.css';

const line = (e: FlagRecord) => (
  <>
    {historyText(e, fmtDateTime)}
    {e.note ? <> · <span className={styles.quote}>“{e.note}”</span></> : null}
  </>
);

interface Loaded { runId: string; entries: FlagRecord[]; error: string | null }

export function FlagHistory({ runId }: { runId: string }) {
  const { watchHistory, status, readDenied } = useFlags();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (status !== 'ready') return;
    return watchHistory(runId, (entries) => setLoaded({ runId, entries, error: null }), (error) => setLoaded({ runId, entries: [], error }));
  }, [runId, status, watchHistory]);

  const current = status === 'ready' && loaded?.runId === runId ? loaded : null;
  const entries = current?.entries ?? [];
  const error = current?.error;

  if (readDenied) return null;
  if (error) return <div className={styles.history} role="status">Flag history unavailable: {error}</div>;
  if (!entries.length) return null;
  const latest = entries[entries.length - 1];
  const earlier = entries.slice(0, -1).reverse();
  return (
    <div className={styles.history}>
      <Icon icon={History} size={14} className={styles.historyIcon} />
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
