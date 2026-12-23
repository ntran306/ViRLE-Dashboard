// Plain sortable table: the "Table" view of every chart and the list tables on each page. A table with `download`
// gets a CSV button (the rows as shown, in the shown order) and joins the page's "Export all".
// Motion (src/lib/motion.ts): rows fade in on first render and on filter changes; a sort slides rows to their new
// places (≤ 100 rows); a clickable row shows its pressed state for 80 ms; cells flash when live data changes them;
// a column's `bar` fill grows on first show. Sort state is always in aria-sort, never in the motion alone.
import { Inbox } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { tableCsv } from '../export/tableCsv.ts';
import { flipRows, MOTION, pressThen, reducedMotion, rowTops } from '../lib/motion.ts';
import { FEW } from '../lib/terms.ts';
import { CsvButton } from './CsvButton.tsx';
import { Icon } from './Icon.tsx';
import styles from './ui.module.css';
import { useCellFlash, useFilterKey, useRowsIn } from './useTableMotion.ts';

export interface Column<T> {
  key: string;
  label: string;
  /** Cell content; defaults to String(value(row)). */
  render?: (row: T) => ReactNode;
  /** Sort / plain value. Columns without one are not sortable. */
  value?: (row: T) => string | number | null | undefined;
  num?: boolean;
  /** Greyed cell with a "small n" title when true (§4.3). */
  small?: (row: T) => boolean;
  /** Header tooltip: the exact definition of a plain-language label (lib/terms.ts). */
  title?: string;
  /** CSV cell when neither the value nor the rendered text fits (see export/tableCsv.ts). */
  csv?: (row: T) => string | number | boolean | null | undefined;
  /** 0–100: a thin bar beside the number (completion, accuracy), so the column can be scanned. */
  bar?: (row: T) => number | null | undefined;
}

const natural = new Intl.Collator(undefined, { numeric: true }).compare;
/** Long tables without their own height scroll inside the frame, so the header row stays in view. */
const LONG_TABLE = 30;
const CELL = '\u0001';

export function DataTable<T>({ columns, rows, rowKey, onRowClick, initialSort, maxHeight, caption, rowClassName, sortable = true, download, empty, animate = true }: {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T, i: number) => string;
  onRowClick?: (row: T) => void;
  initialSort?: { key: string; dir: 1 | -1 };
  maxHeight?: number | string;
  caption?: string;
  rowClassName?: (row: T) => string | undefined;
  /** false = plain headers (short tables where sorting adds nothing). */
  sortable?: boolean;
  /** CSV download: the file's chart id (virle_<page>_<id>_…csv) and its title in "Export all". */
  download?: { id: string; title: string };
  /** Text of the empty table. */
  empty?: string;
  /** false = no entry animation (a chart's table view fades in as a whole instead). */
  animate?: boolean;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const body = useRef<HTMLTableSectionElement>(null);
  const flipFrom = useRef<Map<string, number> | null>(null);
  const filterKey = useFilterKey();
  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    if (!sort || !col?.value) return rows;
    const get = col.value;
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;            // empty last either way
      if (y === null || y === undefined) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : natural(String(x), String(y))) * sort.dir;
    });
  }, [rows, columns, sort]);
  const keys = useMemo(() => sorted.map((r, i) => rowKey(r, i)), [sorted, rowKey]);

  useRowsIn(body, 'tr[data-row]', filterKey, { enabled: animate, bars: true });
  useCellFlash(body, () => {
    const m = new Map<string, string>();
    sorted.forEach((r, i) => {
      for (const c of columns) if (c.value) m.set(`${keys[i]}${CELL}${c.key}`, String(c.value(r) ?? ''));
    });
    return m;
  }, filterKey);

  // Sort: measure before, slide after (FLIP).
  const sortBy = useCallback((next: { key: string; dir: 1 | -1 }) => {
    if (body.current && sorted.length <= MOTION.sortFlipMaxRows && !reducedMotion()) flipFrom.current = rowTops(body.current);
    setSort(next);
  }, [sorted.length]);
  useLayoutEffect(() => {
    const from = flipFrom.current;
    flipFrom.current = null;
    if (from && body.current) flipRows(body.current, from);
  }, [sort]);

  const height = maxHeight ?? (rows.length > LONG_TABLE ? 'calc(100vh - 200px)' : undefined);
  return (
    <>
      {download ? <CsvButton id={download.id} title={download.title} csv={() => tableCsv(columns, sorted)} rows={sorted.length} /> : null}
    <div className={styles.tableWrap} style={height ? { maxHeight: height, overflowY: 'auto' } : undefined}>
      <table className={styles.table}>
        {caption ? <caption className={styles.srOnly}>{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              const dir = active ? sort.dir : 0;
              return (
                <th key={c.key} className={c.num ? styles.num : undefined} title={c.title} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  {c.value && sortable ? (
                    <button
                      type="button"
                      className={styles.sortButton} data-sorted={dir !== 0 || undefined}
                      title={dir === 0 ? c.title : `${c.title ? `${c.title}\n` : ''}Sorted ${dir === 1 ? 'ascending' : 'descending'} · click to reverse`}
                      onClick={() => sortBy(active ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.num ? -1 : 1 })}
                    >
                      {c.label}
                    </button>
                  ) : c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody ref={body}>
          {sorted.map((r, i) => (
            <tr
              key={keys[i]}
              data-row={keys[i]}
              className={[onRowClick ? styles.clickRow : '', rowClassName?.(r) ?? ''].join(' ').trim() || undefined}
              onClick={onRowClick ? (e) => {
                if ((e.target as HTMLElement).closest('a,button,summary')) return;
                pressThen(e.currentTarget, () => onRowClick(r));
              } : undefined}
            >
              {columns.map((c) => {
                const small = c.small?.(r) ?? false;
                const bar = c.bar?.(r);
                const content = c.render ? c.render(r) : String(c.value?.(r) ?? '–');
                return (
                  <td
                    key={c.key}
                    data-cell={c.value ? `${keys[i]}${CELL}${c.key}` : undefined}
                    className={[c.num ? styles.num : '', small ? styles.smallN : ''].join(' ').trim() || undefined}
                    title={small ? FEW : undefined}
                  >
                    {bar === null || bar === undefined ? content : (
                      <span className={styles.barCell}>
                        <span className={styles.meter} aria-hidden="true">
                          <span data-bar className={styles.meterFill} style={{ width: `${Math.max(0, Math.min(100, bar))}%` }} />
                        </span>
                        {content}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          {sorted.length === 0 ? (
            <tr><td colSpan={columns.length} className={styles.empty}><span className={styles.withIcon}><Icon icon={Inbox} />{empty ?? 'No rows match the current filters.'}</span></td></tr>
          ) : null}
        </tbody>
      </table>
    </div>
    </>
  );
}
