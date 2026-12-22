import { Wifi, WifiOff } from 'lucide-react';
import { useData } from '../data/useData.ts';
import { fmtClock } from '../lib/format.ts';
import { Icon } from './Icon.tsx';
import styles from './Layout.module.css';

/** "Live" (Wifi icon) with the last update time (PLAN.md §5), WifiOff when the connection drops, or the data
 *  source's name when the data comes from a file (no connection, so no icon). */
export function LiveIndicator() {
  const data = useData();
  const live = data.live;
  if (!live) return null;
  switch (live.connection) {
    case 'static':
      return <span className={styles.live} title="Data from a local file, not the live database">{data.source ?? 'fixture'}</span>;
    case 'connecting':
      return <span className={styles.live}><Icon icon={Wifi} size={14} /> Connecting…</span>;
    case 'online':
      return (
        <span className={styles.live} title={`New uploads appear within seconds${live.lastUpdateMs ? ` · updated ${fmtClock(live.lastUpdateMs)}` : ''}`}>
          <span className={styles.liveDot}><Icon icon={Wifi} size={14} /></span> Live
          {live.lastUpdateMs ? <span className={styles.updated}>· updated {fmtClock(live.lastUpdateMs)}</span> : null}
        </span>
      );
    case 'offline':
      return (
        <span className={`${styles.live} ${styles.offline}`} title="Showing the last data received">
          <span className={styles.liveDot}><Icon icon={WifiOff} size={14} /></span> Offline since {fmtClock(live.offlineSinceMs)}
        </span>
      );
  }
}
