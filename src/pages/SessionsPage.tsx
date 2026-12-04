import { useData } from '../data/useData.ts';
import { ModuleChip } from '../components/ModuleChip.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { STUDY_MODULES, type Session } from '../model/index.ts';
import styles from './SessionsPage.module.css';

const startFmt = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const minutes = (sec: number | undefined): string => (sec === undefined ? '–' : `${(sec / 60).toFixed(1)} min`);
const replays = (s: Session): number => s.sceneVisits.filter((v) => v.sceneAttempt > 1).length;

/** Bare M0 Sessions list: newest first, one chip per module. Sorting, filters and drill-down come in M3. */
export function SessionsPage() {
  const data = useData();

  if (data.phase === 'loading') return <main className={styles.page}><p className={styles.meta}>Loading{data.source ? ` ${data.source}` : ''}…</p></main>;
  if (data.phase === 'error') {
    return (
      <main className={styles.page}>
        <div className={`${styles.notice} ${styles.error}`} role="alert">
          <strong>Can't load data{data.source ? ` (${data.source})` : ''}.</strong>
          <p>{data.error.message}</p>
        </div>
      </main>
    );
  }

  const { sessions, warnings } = data.dataset;
  return (
    <main className={styles.page}>
      <div className={styles.header}>
        <h1>Sessions</h1>
        <span className={styles.meta}>
          {sessions.length} sessions · {warnings.length} data warning{warnings.length === 1 ? '' : 's'} · {data.source}
        </span>
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Participant</th>
              <th>Start (local)</th>
              <th className={styles.num}>Duration</th>
              <th>Status</th>
              <th>Modules</th>
              <th className={styles.num}>Scene visits</th>
              <th className={styles.num}>Replays</th>
              <th>Env</th>
              <th>Run</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((s) => (
              <tr key={s.runId}>
                <td>{s.participantId}</td>
                <td className={`tabular ${styles.nowrap}`}>{startFmt.format(s.startedMs)}</td>
                <td className={styles.num}>{minutes(s.durationSec)}</td>
                <td><StatusBadge status={s.status} endReason={s.endReason} /></td>
                <td>
                  <span className={styles.chips}>
                    {STUDY_MODULES.map((m) => <ModuleChip key={m} module={m} state={s.modules[m]?.state ?? 'not_started'} />)}
                  </span>
                </td>
                <td className={styles.num}>{s.sceneVisits.length}</td>
                <td className={styles.num}>{replays(s)}</td>
                <td>{s.environment}</td>
                <td className={styles.mono}>{s.runId}{s.orphan ? ' (orphan)' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
