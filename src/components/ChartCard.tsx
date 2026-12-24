// A chart's frame (PLAN.md §5a.1): title as a question, subtitle = filter summary + n, a Chart / Table toggle whose
// table has one row per mark, and a Download menu (PNG / SVG of the chart with its legend, CSV of the table rows).
// The chart stays mounted (invisible) while the table shows, so it can still be exported at its real width.
import { ChartColumn, Inbox, Table2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useChartExport } from '../export/chartExport.ts';
import { tableCsv } from '../export/tableCsv.ts';
import { fadeIn } from '../lib/motion.ts';
import { focusColor } from '../lib/plotFocus.ts';
import { describeFilters, useFilters } from '../state/url.ts';
import { DataTable, type Column } from './DataTable.tsx';
import { DownloadMenu } from './DownloadMenu.tsx';
import { Icon, type LucideIcon } from './Icon.tsx';
import styles from './ui.module.css';

export interface TableSpec<T> { columns: Column<T>[]; rows: readonly T[]; rowKey: (row: T, i: number) => string; rowClassName?: (row: T) => string | undefined }

/** What a chart's n counts, always printed with it: "n = 192 answers". */
export type CountUnit = 'session' | 'participant' | 'answer' | 'answer pair' | 'scene visit' | 'module visit' | 'task attempt' | 'value' | 'warning' | 'question' | 'question with a cost' | 'rating';
const countOf = (n: number, unit: CountUnit): string => `n = ${n.toLocaleString()} ${n === 1 ? unit : unit === 'question with a cost' ? 'questions with a cost' : `${unit}s`}`;

export function ChartCard<T>({ id, title, subtitle, n, nUnit, table, legend, controls, children, wide, csv = true }: {
  id: string;
  title: string;
  subtitle?: string;
  n: number;
  nUnit: CountUnit;
  table: TableSpec<T>;
  legend?: ReactNode;
  controls?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  /** False: PNG / SVG only, no CSV item (the viewer summary page, D5). */
  csv?: boolean;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [filters] = useFilters();
  const frame = useRef<HTMLElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // The image caption already lists the filters; keep only what the subtitle adds ("numeric, 10 bins").
  const common = describeFilters(filters);
  const extra = subtitle?.startsWith(common) ? subtitle.slice(common.length).replace(/^ · /, '') : subtitle;
  const empty = table.rows.length === 0;
  const allDownloads = useChartExport({
    id, title, note: [extra, countOf(n, nUnit)].filter(Boolean).join(' · '), hasData: !empty,
    parts: [legendRef, body], frame, csv: () => tableCsv(table.columns, table.rows),
  });
  const downloads = csv ? allDownloads : allDownloads.filter((d) => d.key !== 'csv');
  const away = view === 'table';
  // Chart ↔ table: the view switched to fades in over 150 ms (lib/motion.ts); not on first render.
  const tableBox = useRef<HTMLDivElement>(null);
  const shown = useRef(view);
  useLayoutEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    fadeIn(view === 'table' ? tableBox.current : body.current?.parentElement ?? null);
  }, [view]);

  return (
    <section ref={frame} className={`${styles.card} ${wide ? styles.wide : ''}`} aria-labelledby={`${id}-title`} data-chart={id} data-view={view}>
      <header className={styles.cardHead}>
        <div>
          <h2 id={`${id}-title`} className={styles.cardTitle}>{title}</h2>
          <p className={styles.cardSub}>{subtitle ? `${subtitle} · ` : ''}{countOf(n, nUnit)}</p>
        </div>
        <div className={styles.cardTools}>
          {controls}
          {/* One toggle per chart: the table has one row per mark (§5a.1). */}
          {/* Icon-only, the same 28 px button as Download beside it; its name and tooltip say which view it opens. */}
          <button
            type="button" className={styles.viewToggle} aria-pressed={away} onClick={() => setView(away ? 'chart' : 'table')}
            aria-label={away ? 'Show chart' : 'Show table'} title={away ? 'Show chart' : 'Show table (one row per mark)'}
          >
            <Icon icon={away ? ChartColumn : Table2} />
          </button>
          <DownloadMenu what={`“${title}”`} items={downloads} />
        </div>
      </header>
      <div className={away ? styles.chartAway : undefined} aria-hidden={away || undefined} inert={away}>
        {legend ? (
          <div
            ref={legendRef} className={styles.legend}
            onPointerOver={(e) => focusColor(body.current, (e.target as Element).closest<HTMLElement>('[data-swatch]')?.dataset.swatch ?? null)}
            onPointerLeave={() => focusColor(body.current, null)}
          >
            {legend}
          </div>
        ) : null}
        <div ref={body}>
          {empty ? <p className={styles.emptyChart}><Icon icon={Inbox} />No data for the current filters.</p> : children}
        </div>
      </div>
      {away ? (
        <div ref={tableBox}>
          <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} rowClassName={table.rowClassName} maxHeight={480} caption={title} animate={false} />
        </div>
      ) : null}
    </section>
  );
}

/** Legend swatch + label (identity never by colour alone: the label is always there). Pointing at it keeps the marks of
 *  that colour lit in the card's charts. */
/** `icon`: a Lucide icon when the legend explains HTML marks drawn with that icon; a text glyph (✓ ⏏ ⏱) when it
 *  explains Plot text marks, which keep their glyphs. */
/** What the grey marks mean, shown only when the chart has some: `counts` are the numbers behind its marks. */
export function FewSwatch({ counts, smallN, unit }: { counts: readonly number[]; smallN: number; unit: string }) {
  return counts.some((n) => n > 0 && n < smallN) ? <Swatch color="var(--small-n-fill)" label={`fewer than ${smallN} ${unit}`} /> : null;
}

export function Swatch({ color, label, icon, line, title }: { color: string; label: string; icon?: string | LucideIcon; line?: boolean; title?: string }) {
  return (
    <span className={styles.swatchItem} data-swatch={color} title={title}>
      <span className={line ? styles.swatchLine : styles.swatch} style={{ background: color }} aria-hidden="true" />
      {typeof icon === 'string' ? <span aria-hidden="true">{icon}</span> : icon ? <Icon icon={icon} size={14} /> : null}
      {label}
    </span>
  );
}
