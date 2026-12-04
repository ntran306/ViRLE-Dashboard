// `/export` (PLAN.md §5): the six CSVs of the filtered data, built in the browser from src/model/csv.ts.
import { useMemo, useState } from 'react';
import ui from '../components/ui.module.css';
import { fmtBytes } from '../lib/format.ts';
import { buildCsvFiles, csvRows, type CsvName } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters } from '../state/url.ts';
import styles from './ExportPage.module.css';

const ABOUT: Record<CsvName, string> = {
  'sessions.csv': 'one row per session (run), with each module’s state',
  'module_visits.csv': 'one row per session × module started: state, times, pre/post scores, gain',
  'scene_visits.csv': 'one row per scene visit (attempt), with counts of its answers, tasks, metrics',
  'answers.csv': 'one row per answer record',
  'tasks.csv': 'one row per task record',
  'metrics.csv': 'one row per metric value (non-scalar values as JSON)',
};

function download(name: string, text: string): void {
  // UTF-8 BOM so Excel reads non-ASCII text correctly.
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportPage() {
  const a = useAnalysis();
  const rows = useMemo(() => csvRows(a.sessions), [a.sessions]);
  const files = useMemo(() => buildCsvFiles(a.sessions), [a.sessions]);
  const names = Object.keys(files) as CsvName[];
  const [stamp] = useState(() => new Date().toISOString().slice(0, 10));
  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Export</h1>
        <span className={ui.meta}>{describeFilters(a.filters)} · {a.sessions.length} sessions · ids are join keys</span>
      </div>
      <p className={ui.meta}>CSV files of the sessions that pass the current filters. They contain per-participant study data: keep them inside the team.</p>
      <div className={styles.list}>
        {names.map((n) => (
          <div key={n} className={styles.item}>
            <div>
              <div className={styles.name}>{n}</div>
              <div className={ui.meta}>{ABOUT[n]}</div>
            </div>
            <div className={`${ui.num} ${ui.meta}`}>{rows[n].length.toLocaleString()} rows · {fmtBytes(new Blob([files[n]]).size)}</div>
            <button type="button" className={styles.button} onClick={() => download(`virle_${stamp}_${n}`, files[n])}>Download</button>
          </div>
        ))}
      </div>
      <button type="button" className={styles.button} onClick={() => names.forEach((n, i) => setTimeout(() => download(`virle_${stamp}_${n}`, files[n]), i * 300))}>
        Download all 6
      </button>
    </main>
  );
}
