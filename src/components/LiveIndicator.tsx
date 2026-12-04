import { useData } from '../data/useData.ts';
import { fmtClock } from '../lib/format.ts';
import styles from './Layout.module.css';

/** "Live ●" with the last update time (PLAN.md §5), or the fixture label when there is no live connection. */
export function LiveIndicator() {
  const data = useData();
  const live = data.live;
  if (!live) return null;
  switch (live.connection) {
    case 'static':
      return <span className={styles.live} title="Data from a local file, not the live database">○ {data.source ?? 'fixture'}</span>;
    case 'connecting':
      return <span className={styles.live}>◌ Connecting…</span>;
    case 'online':
      return (
        <span className={styles.live} title="New uploads appear within seconds">
          <span className={styles.liveDot} aria-hidden="true">●</span> Live{live.lastUpdateMs ? ` · updated ${fmtClock(live.lastUpdateMs)}` : ''}
        </span>
      );
    case 'offline':
      return (
        <span className={`${styles.live} ${styles.offline}`} title="Showing the last data received">
          <span aria-hidden="true">⏱</span> Offline since {fmtClock(live.offlineSinceMs)}
        </span>
      );
  }
}
