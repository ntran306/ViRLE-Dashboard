// A chart's frame (PLAN.md §5a.1): title as a question, subtitle = filter summary + n, and a Chart / Table toggle
// whose table has one row per mark.
import { useState, type ReactNode } from 'react';
import { DataTable, type Column } from './DataTable.tsx';
import styles from './ui.module.css';

export interface TableSpec<T> { columns: Column<T>[]; rows: readonly T[]; rowKey: (row: T, i: number) => string }

export function ChartCard<T>({ id, title, subtitle, n, table, legend, controls, children, wide }: {
  id: string;
  title: string;
  subtitle?: string;
  n: number;
  table: TableSpec<T>;
  legend?: ReactNode;
  controls?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <section className={`${styles.card} ${wide ? styles.wide : ''}`} aria-labelledby={`${id}-title`} data-chart={id}>
      <header className={styles.cardHead}>
        <div>
          <h2 id={`${id}-title`} className={styles.cardTitle}>{title}</h2>
          <p className={styles.cardSub}>{subtitle ? `${subtitle} · ` : ''}n = {n.toLocaleString()}</p>
        </div>
        <div className={styles.cardTools}>
          {controls}
          <div className={styles.segmented} role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'chart'} onClick={() => setView('chart')}>Chart</button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button>
          </div>
        </div>
      </header>
      {view === 'chart' ? (
        <>
          {legend ? <div className={styles.legend}>{legend}</div> : null}
          {table.rows.length === 0 ? <p className={styles.emptyChart}>No data for the current filters.</p> : children}
        </>
      ) : (
        <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} maxHeight={480} caption={title} />
      )}
    </section>
  );
}

/** Legend swatch + label (identity never by colour alone: the label is always there). */
export function Swatch({ color, label, icon, line }: { color: string; label: string; icon?: string; line?: boolean }) {
  return (
    <span className={styles.swatchItem}>
      <span className={line ? styles.swatchLine : styles.swatch} style={{ background: color }} aria-hidden="true" />
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      {label}
    </span>
  );
}
