// "Raw data" menu on Sessions and Modules (was the /export page, PLAN.md §5): the raw-data CSVs of the sessions that pass
// the current filters, built in the browser from src/model/csv.ts. `?export=1` opens it (the old /export redirects).
// The files are built only once the menu is open.
import { Database } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { fmtBytes } from '../lib/format.ts';
import { buildCsvFiles, csvRows, toCsv, withVersion, type CsvName } from '../model/index.ts';
import { participantIdSet, SURVEY_SCORES_COLUMNS, SURVEY_SCORES_CSV, surveyScoreRows } from '../model/surveyScores.ts';
import { csvBlob, saveBlob } from '../export/download.ts';
import { useExportMeta } from '../export/useExportMeta.ts';
import { useLabels } from '../labels/LabelsContext.ts';
import { useNotes } from '../notes/NotesContext.ts';
import { useSurveys } from '../surveys/SurveysContext.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useParam } from '../state/url.ts';
import { APP_VERSION } from '../version.ts';
import styles from './ExportMenu.module.css';
import { Icon } from './Icon.tsx';
import ui from './ui.module.css';
import { usePopoverClose } from './usePopoverClose.ts';

const ABOUT: Record<CsvName, string> = {
  'sessions.csv': 'one row per session (run), with each module’s state',
  'module_visits.csv': 'one row per session × module started: state, times, pre/post scores, gain',
  'scene_visits.csv': 'one row per scene visit (attempt), with counts of its answers, tasks, metrics',
  'answers.csv': 'one row per answer record',
  'tasks.csv': 'one row per task record',
  'metrics.csv': 'one row per metric value (non-scalar values as JSON)',
  'session_notes.csv': 'one row per researcher note (also “; ”-joined in sessions.csv)',
  'session_labels.csv': 'one row per custom label set on a session, on or off (names also “; ”-joined in sessions.csv)',
};
const ALL_NAMES = Object.keys(ABOUT) as CsvName[];
/** Without readable labels (signed out, rules not published) session_labels.csv is left out quietly. */
const NO_LABELS = ALL_NAMES.filter((n) => n !== 'session_labels.csv');

export function ExportMenu() {
  const a = useAnalysis();
  const [param, setParam] = useParam('export');
  const open = param === '1';
  const { notes } = useNotes();
  const lab = useLabels();
  const labels = lab.visible ? lab.data : undefined;
  const NAMES = labels ? ALL_NAMES : NO_LABELS;
  const { active } = useSurveys();
  const built = useMemo(() => {
    if (!open) return null;
    const opts = { nowMs: a.dataset.loadedAtMs, notes, labels };
    return { rows: csvRows(a.sessions, a.study, opts), files: buildCsvFiles(a.sessions, a.study, opts, APP_VERSION) };
  }, [open, a.sessions, a.study, a.dataset.loadedAtMs, notes, labels]);
  // survey_scores.csv (D4): the active datasets' scores of the participants passing the filters; only when one is in use.
  const survey = useMemo(() => {
    if (!open || !active.length) return null;
    const rows = surveyScoreRows(active, participantIdSet(a.sessions));
    return { rows: rows.length, text: toCsv(...withVersion(SURVEY_SCORES_COLUMNS, rows, APP_VERSION)) };
  }, [open, active, a.sessions]);
  const meta = useExportMeta();
  const menu = useRef<HTMLDetailsElement>(null);
  usePopoverClose(menu);
  const save = (n: CsvName) => { if (built) saveBlob(meta.fileName(n.replace(/\.csv$/, ''), 'csv'), csvBlob(built.files[n])); };
  const saveSurvey = () => { if (survey) saveBlob(meta.fileName(SURVEY_SCORES_CSV.replace(/\.csv$/, ''), 'csv'), csvBlob(survey.text)); };
  const total = NAMES.length + (survey ? 1 : 0);

  return (
    <details ref={menu} className={styles.menu} data-popover open={open} onToggle={(e) => setParam(e.currentTarget.open ? '1' : null)}>
      <summary className={styles.trigger} title="The raw-data CSV files of the sessions that pass the filters"><Icon icon={Database} />Raw data</summary>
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
          {survey ? (
            <li className={styles.item}>
              <div>
                <div className={styles.name}>{SURVEY_SCORES_CSV}</div>
                <div className={ui.note}>one row per participant × survey score, datasets in use (D4)</div>
              </div>
              <span className={`${ui.num} ${ui.meta}`}>{`${survey.rows.toLocaleString()} rows · ${fmtBytes(new Blob([survey.text]).size)}`}</span>
              <button type="button" className={styles.button} onClick={saveSurvey}>Download</button>
            </li>
          ) : null}
        </ul>
        <button
          type="button" className={styles.primary}
          onClick={() => { NAMES.forEach((n, i) => setTimeout(() => save(n), i * 300)); if (survey) setTimeout(saveSurvey, NAMES.length * 300); }}
        >
          Download all {total}
        </button>
      </div>
    </details>
  );
}
