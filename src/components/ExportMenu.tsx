// "Export CSV" menu on Sessions and Modules (was the /export page, PLAN.md §5): the six CSVs of the sessions that pass
// the current filters, built in the browser from src/model/csv.ts. `?export=1` opens it (the old /export redirects).
// The files are built only once the menu is open.
import { useMemo, useRef, useState } from 'react';
import { fmtBytes } from '../lib/format.ts';
import { buildCsvFiles, csvRows, type CsvName } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useParam } from '../state/url.ts';
import styles from './ExportMenu.module.css';
import ui from './ui.module.css';
import { usePopoverClose } from './usePopoverClose.ts';

const ABOUT: Record<CsvName, string> = {
  'sessions.csv': 'one row per session (run), with each module’s state',
  'module_visits.csv': 'one row per session × module started: state, times, pre/post scores, gain',
  'scene_visits.csv': 'one row per scene visit (attempt), with counts of its answers, tasks, metrics',
  'answers.csv': 'one row per answer record',
  'tasks.csv': 'one row per task record',
  'metrics.csv': 'one row per metric value (non-scalar values as JSON)',
};
const NAMES = Object.keys(ABOUT) as CsvName[];

function download(name: string, text: string): void {
  // UTF-8 BOM so Excel reads non-ASCII text correctly.
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportMenu() {
  const a = useAnalysis();
  const [param, setParam] = useParam('export');
  const open = param === '1';
  const built = useMemo(() => (open ? { rows: csvRows(a.sessions, a.study), files: buildCsvFiles(a.sessions, a.study) } : null), [open, a.sessions, a.study]);
  const [stamp] = useState(() => new Date().toISOString().slice(0, 10));
  const menu = useRef<HTMLDetailsElement>(null);
  usePopoverClose(menu);
  const save = (n: CsvName) => { if (built) download(`virle_${stamp}_${n}`, built.files[n]); };

  return (
    <details ref={menu} className={styles.menu} data-popover open={open} onToggle={(e) => setParam(e.currentTarget.open ? '1' : null)}>
      <summary className={styles.trigger}>Export CSV</summary>
      <div className={styles.panel}>
        <p className={ui.note}>
          The {a.sessions.length.toLocaleString()} sessions that pass the current filters. Per-participant study data: keep the files inside the team.
        </p>
        <ul className={styles.list}>
          {NAMES.map((n) => (
            <li key={n} className={styles.item}>
              <div>
                <div className={styles.name}>{n}</div>
                <div className={ui.note}>{ABOUT[n]}</div>
              </div>
              <span className={`${ui.num} ${ui.meta}`}>
                {built ? `${built.rows[n].length.toLocaleString()} rows · ${fmtBytes(new Blob([built.files[n]]).size)}` : ''}
              </span>
              <button type="button" className={styles.button} onClick={() => save(n)}>Download</button>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.primary} onClick={() => NAMES.forEach((n, i) => setTimeout(() => save(n), i * 300))}>
          Download all 6
        </button>
      </div>
    </details>
  );
}
