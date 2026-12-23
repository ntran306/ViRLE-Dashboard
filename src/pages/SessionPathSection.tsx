// The three views of one session's scene visits: the path, the clock-time timeline and the table (`?view=`). All three
// stay mounted, the hidden ones without height, so "Export all" always has every one of them.
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { SessionPathChart } from '../charts/sessionPath.tsx';
import { Timeline } from '../charts/session.tsx';
import { Switcher } from '../components/Switcher.tsx';
import ui from '../components/ui.module.css';
import { fadeIn } from '../lib/motion.ts';
import type { Session } from '../model/index.ts';
import { personRuns } from '../model/sessionPath.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo, useParam } from '../state/url.ts';
import { SceneTimelineTable } from './SceneTimelineTable.tsx';
import styles from './SessionDetailPage.module.css';

const VIEWS = [{ key: 'path', label: 'Path' }, { key: 'timeline', label: 'Timeline' }, { key: 'table', label: 'Table' }];
const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

export function SessionPathSection({ session, onPick }: { session: Session; onPick: (seq: number) => void }) {
  const a = useAnalysis();
  const to = useLinkTo();
  const [param, setView] = useParam('view');
  const view = VIEWS.some((v) => v.key === param) ? param : 'path';
  // The person's other runs, dev trials left out (this one always stays in its own list).
  const runs = useMemo(
    () => personRuns(a.dataset.sessions, session.participantId).filter((s) => s.runId === session.runId || a.study(s.runId).included),
    [a, session],
  );
  const pane = (key: string, child: ReactNode) => <Pane key={key} on={view === key}>{child}</Pane>;
  return (
    <div className={styles.pathSection}>
      <div className={styles.pathSwitches}>
        <Switcher variant="segmented" label="View of the scene visits" choices={VIEWS} active={view} onPick={(k) => setView(k === 'path' ? null : k)} />
        {runs.length > 1 ? (
          <Switcher
            label="Runs of this person" active={session.runId}
            choices={runs.map((r, i) => ({ key: r.runId, to: to(`/sessions/${r.runId}`), label: `Run ${i + 1}, ${day.format(r.startedMs)}${r.resumeOf ? ', continued' : ''}` }))}
          />
        ) : null}
      </div>
      {pane('path', <SessionPathChart key={session.runId} session={session} config={a.config} onPick={onPick} />)}
      {pane('timeline', <Timeline session={session} onPick={onPick} />)}
      {pane('table', <SceneTimelineTable session={session} onPick={onPick} />)}
    </div>
  );
}

function Pane({ on, children }: { on: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(on);
  useLayoutEffect(() => {
    if (on && !was.current) fadeIn(ref.current);
    was.current = on;
  }, [on]);
  return <div ref={ref} className={on ? undefined : ui.chartAway} aria-hidden={!on || undefined} inert={!on}>{children}</div>;
}
