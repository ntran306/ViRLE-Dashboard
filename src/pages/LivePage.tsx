// `/live` (DEV_TASKS D1): every session in progress right now, its current scene, time in scene, time since the last
// activity, and alerts (src/model/live.ts). The data is already live (onValue); the timers re-render every 15 s.
// Shows every in-progress run, dev trials included (an editor test is exactly what someone watches here), whatever
// the global filters: they are about the study population, this page is about the lab right now.
import { CircleAlert, HeartOff, Timer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { DevTrialMark } from '../components/DevTrialMark.tsx';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { useData } from '../data/useData.ts';
import { fmtClock } from '../lib/format.ts';
import { fmtElapsed, LIVE, liveRows, type LiveAlert, type LiveRow } from '../model/live.ts';
import { reasonsText } from '../model/studyFilter.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';
import styles from './LivePage.module.css';

const ALERT_ICON = { no_activity: CircleAlert, long_scene: Timer } as const;
const SOURCE_WORD = { static: 'data from a file (not live)', connecting: 'connecting…', online: 'live data', offline: 'offline: showing the last data' } as const;

function AlertBadge({ alert }: { alert: LiveAlert }) {
  const icon = alert.kind === 'no_activity' && alert.level === 'red' ? HeartOff : ALERT_ICON[alert.kind];
  return (
    <span className={`${styles.alert} ${alert.level === 'red' ? styles.red : styles.amber}`}>
      <Icon icon={icon} size={14} />{alert.text}
    </span>
  );
}

/** Re-renders every `ms` and returns the current time. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

export function LivePage() {
  const a = useAnalysis();
  const data = useData();
  const to = useLinkTo();
  const tick = useNow(LIVE.tickMs);
  // A new snapshot re-renders too; the clock then is at least the data time.
  const now = Math.max(tick, a.dataset.loadedAtMs);
  const rows = useMemo(() => liveRows(a.allSessions, now, a.config), [a.allSessions, now, a.config]);
  const devReason = (runId: string): string | null => {
    const d = a.study(runId);
    return d.included ? null : reasonsText(d, a.config.studyFilter) || 'flagged';
  };
  const windowMin = Math.round(a.config.staleAfterHours * 60);

  const columns: Column<LiveRow>[] = [
    {
      key: 'participant', label: 'Participant', value: (r) => r.participantId,
      render: (r) => <><DevTrialMark reason={devReason(r.runId)} /><Link to={to(`/sessions/${r.runId}`)} className={ui.textLink}>{r.participantId}</Link></>,
    },
    {
      key: 'scene', label: 'Current scene', value: (r) => r.scene ?? '',
      render: (r) => r.scene ? <><span className={ui.modDot} style={{ background: `var(--mod-${r.module ?? 'unlisted'})` }} />{r.scene}</> : <span className={ui.meta}>between scenes</span>,
    },
    { key: 'inScene', label: 'Time in scene', value: (r) => r.inSceneSec, render: (r) => fmtElapsed(r.inSceneSec), num: true },
    { key: 'since', label: 'Since last activity', value: (r) => r.sinceActivitySec, render: (r) => fmtElapsed(r.sinceActivitySec), num: true },
    {
      key: 'alerts', label: 'Alerts', value: (r) => r.alerts.map((x) => x.text).join('; '),
      render: (r) => r.alerts.length ? <span className={styles.alerts}>{r.alerts.map((x) => <AlertBadge key={x.kind} alert={x} />)}</span> : <span className={ui.meta}>none</span>,
    },
    { key: 'started', label: 'Run started', value: (r) => r.startedMs, render: (r) => <span className="tabular">{fmtClock(r.startedMs)}</span> },
  ];

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Who is in a headset right now?</h1>
        <span className={ui.meta}>
          {rows.length} in progress · {SOURCE_WORD[data.live?.connection ?? 'static']} · timers every {LIVE.tickMs / 1000} s
        </span>
      </div>
      <p className={ui.meta}>
        In progress = no recorded end and activity in the last {windowMin} min. Alerts: no activity for &gt; {LIVE.noActivityMin} min
        (amber; red once the headset sends a heartbeat), more than {LIVE.longSceneMin} min in one scene (red). Dev trials are included and marked.
      </p>
      {rows.length ? (
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.runId} caption="Sessions in progress" sortable={false} rowClassName={(r) => (r.alerts.some((x) => x.level === 'red') ? styles.redRow : undefined)} />
      ) : (
        <p className={styles.empty}>Nobody is in a session right now.</p>
      )}
    </main>
  );
}
