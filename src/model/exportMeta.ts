// Names and captions of exported charts and tables (PNG, SVG, CSV, the Overview zip). Pure: no DOM, no React.
//   file name  virle_<page>_<chartId>_<YYYY-MM-DD>_<study|all>.<ext>   e.g. virle_overview_v6_2026-12-04_study.png
//   caption    "Study only · Headsets only · 2026-11-30 to 2026-12-04 · Status: completed · Search: “User1”"
//   stamp      "Data as of 2026-12-04 08:35"
// Dates are local time, like the filters (YYYY-MM-DD local).
import type { SessionStatus } from './types.ts';

export type ExportExt = 'png' | 'svg' | 'csv' | 'zip' | 'txt';

/** The filters an export follows: the global filters plus the dev-trial toggle. */
export interface ExportFilters {
  dev: boolean;
  env: 'device' | 'all';
  from?: string;
  to?: string;
  status?: readonly SessionStatus[];
  q?: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** YYYY-MM-DD in local time. */
export function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD HH:mm in local time. */
export function localDateTime(ms: number): string {
  const d = new Date(ms);
  return `${localDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Lower-case ASCII letters, digits and '-' only, so the name is safe on every OS ("V19-Grip Force" → "v19-grip-force"). */
export function exportSlug(s: string): string {
  const out = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return out || 'x';
}

/** Page part of a file name from the router path (without the base path). */
export function exportPageName(pathname: string): string {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return 'overview';
  const session = /^\/sessions\/(.+)$/.exec(p);
  if (session) return `session-${exportSlug(decodeURIComponent(session[1]))}`;
  const module = /^\/modules\/(.+)$/.exec(p);
  if (module) return `module-${exportSlug(decodeURIComponent(module[1]))}`;
  return exportSlug(p);
}

export function exportFileName(o: { page: string; chartId: string; dateMs: number; dev: boolean; ext: ExportExt }): string {
  return `virle_${exportSlug(o.page)}_${exportSlug(o.chartId)}_${localDate(o.dateMs)}_${o.dev ? 'all' : 'study'}.${o.ext}`;
}

const STATUS_TEXT: Record<SessionStatus, string> = {
  completed: 'completed', quit_early: 'quit early', in_progress: 'in progress', stale: 'stale', unknown: 'unknown',
};

/** One line: the population first, then every active filter in the filter bar's order. */
export function exportCaption(f: ExportFilters): string {
  const parts = [f.dev ? 'Including dev trials' : 'Study only'];
  if (f.env === 'device') parts.push('Headsets only');
  if (f.from && f.to) parts.push(f.from === f.to ? f.from : `${f.from} to ${f.to}`);
  else if (f.from) parts.push(`from ${f.from}`);
  else if (f.to) parts.push(`until ${f.to}`);
  if (f.status?.length) parts.push(`Status: ${f.status.map((s) => STATUS_TEXT[s]).join(', ')}`);
  const q = f.q?.trim();
  if (q) parts.push(`Search: “${q}”`);
  return parts.join(' · ');
}

export function exportStamp(datasetMs: number): string {
  return `Data as of ${localDateTime(datasetMs)}`;
}

export interface ExportReadmeInput {
  page: string;
  filters: ExportFilters;
  datasetMs: number;
  exportedMs: number;
  source: string;
  counts: { shown: number; study: number; dev: number };
  /** The dashboard build (C5) and the DATA_RULES.md version the numbers follow. */
  dashboardVersion: string;
  rulesVersion: string;
  /** "Labels: any of Pilot" when a custom-label filter is applied (PLAN §14); omitted otherwise. */
  labelFilter?: string;
  /** File name and what it holds, in zip order. */
  files: readonly { name: string; title: string }[];
}

/** README.txt of an "Export all" zip: what was exported, under which filters, from which data. */
export function exportReadme(r: ExportReadmeInput): string {
  const lines = [
    `ViRLE dashboard export: ${r.page}`,
    '',
    `Exported:  ${localDateTime(r.exportedMs)} (local time)`,
    `Data:      ${r.source}, ${exportStamp(r.datasetMs).toLowerCase()} (local time)`,
    `Filters:   ${[exportCaption(r.filters), r.labelFilter].filter(Boolean).join(' · ')}`,
    `Sessions:  ${r.counts.shown} shown · ${r.counts.study} study sessions · ${r.counts.dev} dev trials ${r.filters.dev ? 'included' : 'hidden'}`,
    `Dashboard: ${r.dashboardVersion}`,
    `Rules:     DATA_RULES.md version ${r.rulesVersion}`,
    '',
    'Files (CSV: UTF-8 with BOM, one row per row of the chart\'s table view plus a last dashboard_version column; PNG: 2x):',
    ...r.files.map((f) => `  ${f.name}  ${f.title}`),
    '',
    'Per-participant study data: keep these files inside the team.',
  ];
  return lines.join('\r\n') + '\r\n';
}
