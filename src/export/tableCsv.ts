// A DataTable / chart Table view as CSV: the same columns (header = column label) and rows, written by the model's
// toCsv (RFC 4180, formula-safe). Cell value per column:
//   csv(row) if the column has one
//   numeric columns: the number (57.3, not "57 %"; at most 4 decimals), empty when missing
//   otherwise: the rendered text when it is plain text (dates as shown), else the column's value
import type { ReactNode } from 'react';
import { toCsv, withVersion, type CsvRow } from '../model/index.ts';
import { APP_VERSION } from '../version.ts';

export interface CsvColumn<T> {
  key: string;
  label: string;
  num?: boolean;
  value?: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  csv?: (row: T) => string | number | boolean | null | undefined;
}

/** Means and percentages to 4 decimals: 99.4764, not 99.47643979057591. */
const tidy = (v: number): number => (Number.isInteger(v) ? v : Math.round(v * 1e4) / 1e4);

export function cellValue<T>(c: CsvColumn<T>, row: T): unknown {
  if (c.csv) return c.csv(row);
  const v = c.value?.(row);
  if (c.num && (typeof v === 'number' || v === null || v === undefined)) return typeof v === 'number' ? tidy(v) : null;
  if (c.render) {
    const shown = c.render(row);
    if (typeof shown === 'string' || typeof shown === 'number') return shown === '–' ? null : shown;
  }
  return v ?? null;
}

/** The table as CSV, plus a last `dashboard_version` column (C5: every export carries the dashboard version). */
export function tableCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[], version: string = APP_VERSION): string {
  // Header labels must be unique to key the rows; repeat labels get their column key appended.
  const seen = new Set<string>();
  const heads = columns.map((c) => {
    const h = seen.has(c.label) ? `${c.label} (${c.key})` : c.label;
    seen.add(h);
    return h;
  });
  const out: CsvRow[] = rows.map((r) => Object.fromEntries(columns.map((c, i) => [heads[i], cellValue(c, r)])));
  return toCsv(...withVersion(heads, out, version));
}
