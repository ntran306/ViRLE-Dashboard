// Plain sortable table: the "Table" view of every chart and the list tables on each page. A table with `download`
// gets a CSV button (the rows as shown, in the shown order) and joins the page's "Export all".
import { useMemo, useState, type ReactNode } from 'react';
import { tableCsv } from '../export/tableCsv.ts';
import { CsvButton } from './CsvButton.tsx';
import styles from './ui.module.css';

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
  /** CSV cell when neither the value nor the rendered text fits (see export/tableCsv.ts). */
  csv?: (row: T) => string | number | boolean | null | undefined;
}

const natural = new Intl.Collator(undefined, { numeric: true }).compare;

export function DataTable<T>({ columns, rows, rowKey, onRowClick, initialSort, maxHeight, caption, rowClassName, sortable = true, download }: {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T, i: number) => string;
  onRowClick?: (row: T) => void;
  initialSort?: { key: string; dir: 1 | -1 };
  maxHeight?: number;
  caption?: string;
  rowClassName?: (row: T) => string | undefined;
  /** false = plain headers (short tables where sorting adds nothing). */
  sortable?: boolean;
  /** CSV download: the file's chart id (virle_<page>_<id>_…csv) and its title in "Export all". */
  download?: { id: string; title: string };
}) {
  const [sort, setSort] = useState(initialSort ?? null);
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

  return (
    <>
      {download ? <CsvButton id={download.id} title={download.title} csv={() => tableCsv(columns, sorted)} rows={sorted.length} /> : null}
    <div className={styles.tableWrap} style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}>
      <table className={styles.table}>
        {caption ? <caption className={styles.srOnly}>{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th key={c.key} className={c.num ? styles.num : undefined} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  {c.value && sortable ? (
                    <button
                      type="button"
                      className={styles.sortButton}
                      onClick={() => setSort(active ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.num ? -1 : 1 })}
                    >
                      {c.label}<span aria-hidden="true">{active ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</span>
                    </button>
                  ) : c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr
              key={rowKey(r, i)}
              className={[onRowClick ? styles.clickRow : '', rowClassName?.(r) ?? ''].join(' ').trim() || undefined}
              onClick={onRowClick ? (e) => { if (!(e.target as HTMLElement).closest('a,button,summary')) onRowClick(r); } : undefined}
            >
              {columns.map((c) => {
                const small = c.small?.(r) ?? false;
                return (
                  <td
                    key={c.key}
                    className={[c.num ? styles.num : '', small ? styles.smallN : ''].join(' ').trim() || undefined}
                    title={small ? 'small n' : undefined}
                  >
                    {c.render ? c.render(r) : String(c.value?.(r) ?? '–')}
                  </td>
                );
              })}
            </tr>
          ))}
          {sorted.length === 0 ? (
            <tr><td colSpan={columns.length} className={styles.empty}>No rows for the current filters.</td></tr>
          ) : null}
        </tbody>
      </table>
    </div>
    </>
  );
}
