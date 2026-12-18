// One line under the session header: the latest custom-label change ("Added Pilot by X on <date>"), earlier changes
// behind a toggle. Renders nothing while labels are hidden or the session has no label history.
import { History } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import fl from '../flags/flags.module.css';
import { fmtDateTime } from '../lib/format.ts';
import { labelName, type LabelAssignHistory, type LabelDefs } from '../model/labels.ts';
import { useLabels } from './LabelsContext.ts';

const line = (e: LabelAssignHistory, defs: LabelDefs) => (
  <>
    {e.on ? 'Added label' : 'Removed label'} “{labelName(e.labelId, defs)}” by {e.by} on {fmtDateTime(e.atMs)}
    {e.note ? <> · <span className={fl.quote}>“{e.note}”</span></> : null}
  </>
);

interface Loaded { runId: string; entries: LabelAssignHistory[]; error: string | null }

export function LabelHistory({ runId }: { runId: string }) {
  const { watchHistory, visible, data } = useLabels();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!visible) return;
    return watchHistory(runId, (entries) => setLoaded({ runId, entries, error: null }), (error) => setLoaded({ runId, entries: [], error }));
  }, [runId, visible, watchHistory]);

  const current = visible && loaded?.runId === runId ? loaded : null;
  const entries = current?.entries ?? [];
  if (!visible || current?.error || !entries.length) return null;
  const latest = entries[entries.length - 1];
  const earlier = entries.slice(0, -1).reverse();
  return (
    <div className={fl.history}>
      <Icon icon={History} size={14} className={fl.historyIcon} />
      {line(latest, data.defs)}
      {earlier.length ? (
        <>
          {' · '}
          <details>
            <summary>{earlier.length} earlier label change{earlier.length === 1 ? '' : 's'}</summary>
            <ol>{earlier.map((e, i) => <li key={i}>{line(e, data.defs)}</li>)}</ol>
          </details>
        </>
      ) : null}
    </div>
  );
}
