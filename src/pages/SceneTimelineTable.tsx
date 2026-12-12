// B2 scene timeline table, under V21 on the session page: one row per scene visit, entered / left in America/New_York
// ("ET"); a visit without an exit time reads "no exit logged" (never guessed). Its CSV (the table's CSV button, also in
// "Export all") has one row per visit with both ET and UTC times (src/model/sceneTimeline.ts).
import { Clock } from 'lucide-react';
import { useMemo } from 'react';
import { CsvButton } from '../components/CsvButton.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import ui from '../components/ui.module.css';
import { fmtMin } from '../lib/format.ts';
import { toCsv, type Session } from '../model/index.ts';
import { etClockSec, NO_EXIT, sceneTimelineRows, TIMELINE_CSV_COLUMNS, timelineCsvRows, type TimelineRow } from '../model/sceneTimeline.ts';
import styles from './SessionDetailPage.module.css';

export function SceneTimelineTable({ session, onPick }: { session: Session; onPick: (seq: number) => void }) {
  const rows = useMemo(() => sceneTimelineRows(session), [session]);
  const open = rows.filter((r) => r.leftMs === undefined).length;
  const columns: Column<TimelineRow>[] = [
    { key: 'seq', label: '#', value: (r) => r.seq, num: true },
    { key: 'scene', label: 'Scene', value: (r) => r.scene },
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'attempt', label: 'Attempt', value: (r) => r.attempt, num: true },
    { key: 'entered', label: 'Entered (ET)', value: (r) => r.enteredMs, render: (r) => <span className="tabular" title={r.enteredEt}>{etClockSec(r.enteredMs)}</span> },
    {
      key: 'left', label: 'Left (ET)', value: (r) => r.leftMs,
      render: (r) => (r.leftMs === undefined ? <span className={styles.noExit}>{NO_EXIT}</span> : <span className="tabular" title={r.leftEt}>{etClockSec(r.leftMs)}</span>),
    },
    { key: 'minutes', label: 'Minutes', value: (r) => r.minutes, render: (r) => fmtMin(r.minutes), num: true },
    { key: 'entry', label: 'Entry', value: (r) => r.entry },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <section className={ui.card} aria-labelledby="timeline-table-title">
      <header className={ui.cardHead}>
        <div>
          <h2 id="timeline-table-title" className={ui.cardTitle}><Icon icon={Clock} size={14} /> When did each scene start and end?</h2>
          <p className={ui.cardSub}>
            {session.participantId} · times in America/New_York (ET) · one row per scene visit · n = {rows.length}
            {open ? ` · ${open} with no exit logged` : ''} · click a row to open its tables · CSV has ET and UTC
          </p>
        </div>
        <CsvButton id="timeline" title={`${session.participantId}: scene timeline`} rows={rows.length} csv={() => toCsv(TIMELINE_CSV_COLUMNS, timelineCsvRows(session))} />
      </header>
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.sceneVisitId} initialSort={{ key: 'seq', dir: 1 }} onRowClick={(r) => onPick(r.seq)} caption="Scene timeline" />
    </section>
  );
}
