// The Surveys page's tables (D4): datasets (set active, archive), unmatched IDs, and the correlation table.
import { Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { fmtDateTime } from '../lib/format.ts';
import { FEW } from '../lib/terms.ts';
import { CORR_MEASURES, correlationTable, fmtCorr, type CorrelationRow } from '../model/correlation.ts';
import { matchSurveyRows } from '../model/surveyScores.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useSurveys, type SurveyEntry } from './SurveysContext.ts';
import styles from './surveys.module.css';

// ---- Datasets ------------------------------------------------------------------------------------------------------

export function DatasetsTable() {
  const a = useAnalysis();
  const s = useSurveys();
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const all = useMemo(() => [...s.datasets.values()], [s.datasets]);
  const matched = useMemo(() => new Map(all.map((d) => [d.id, matchSurveyRows(d.rows, a.allSessions, a.allSessions).matched.length])), [all, a.allSessions]);
  const rows = all.filter((d) => showArchived || !s.archived.has(d.id));
  const isActive = (d: SurveyEntry) => s.pointers.get(d.instrument)?.datasetId === d.id;
  const hiddenCount = all.filter((d) => s.archived.has(d.id)).length;

  const use = async (d: SurveyEntry) => {
    setBusy(d.id);
    setError(null);
    try { await s.setActive(d.instrument, d.id); } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setBusy(null); }
  };

  const columns: Column<SurveyEntry>[] = [
    { key: 'name', label: 'Name', value: (d) => d.name, render: (d) => <>{d.name}{d.saved ? null : <span className={styles.notSaved} title="Kept in this browser only">not saved</span>}</> },
    { key: 'instrument', label: 'Instrument', value: (d) => d.instrument },
    { key: 'rows', label: 'Rows', value: (d) => Object.keys(d.rows).length, num: true },
    { key: 'matched', label: 'Matched IDs', title: 'Survey IDs with at least one run in the data (any run, whatever the filters)', value: (d) => matched.get(d.id) ?? 0, num: true },
    { key: 'columns', label: 'Columns', value: (d) => Object.values(d.columns).map((c) => c.label).join(', ') },
    { key: 'by', label: 'By', value: (d) => d.by },
    { key: 'date', label: 'Uploaded', value: (d) => d.atMs, render: (d) => <span className="tabular" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(d.atMs)}</span> },
    {
      key: 'active', label: 'Active', value: (d) => (isActive(d) ? 1 : 0), csv: (d) => (isActive(d) ? 'yes' : ''),
      render: (d) => (isActive(d) ? <span className={styles.inUse}><Icon icon={Check} size={14} />In use</span> : (
        <button type="button" className={`${styles.button} ${styles.small}`} disabled={busy !== null} onClick={() => void use(d)} title={`Use this dataset for ${d.instrument}`}>Use</button>
      )),
    },
    {
      key: 'archive', label: '', csv: (d) => (s.archived.has(d.id) ? 'hidden' : ''),
      render: (d) => (s.archived.has(d.id) ? (
        <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => s.setArchived(d.id, false)}>Show again</button>
      ) : (
        <button
          type="button" className={`${styles.button} ${styles.small}`} disabled={isActive(d)} onClick={() => s.setArchived(d.id, true)}
          title={isActive(d) ? 'In use: make another dataset active first' : 'Hide this dataset in this browser (nothing is deleted)'}
        >Archive</button>
      )),
    },
  ];

  return (
    <>
      <div className={styles.toolbar}>
        <label><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.currentTarget.checked)} />Show archived ({hiddenCount})</label>
        <span>Archive hides a dataset in this browser; nothing is ever deleted.</span>
      </div>
      <DataTable
        columns={columns} rows={rows} rowKey={(d) => d.id} initialSort={{ key: 'date', dir: -1 }} caption="Survey datasets"
        download={{ id: 'survey_datasets', title: 'Survey datasets' }} empty="No survey dataset yet: upload one above."
      />
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </>
  );
}

// ---- Unmatched -------------------------------------------------------------------------------------------------------

function IdList({ ids }: { ids: readonly string[] }) {
  return ids.length ? <p className={styles.idList}>{ids.join(', ')}</p> : <p className={`${styles.idList} ${styles.none}`}>None</p>;
}

export function UnmatchedIds() {
  const a = useAnalysis();
  const { active } = useSurveys();
  const lists = useMemo(() => active.map((s) => ({ s, m: matchSurveyRows(s.dataset.rows, a.allSessions, a.sessions) })), [active, a.allSessions, a.sessions]);
  if (!lists.length) return <p className={ui.meta}>No dataset is in use yet.</p>;
  return (
    <div className={styles.steps}>
      {lists.map(({ s, m }) => (
        <div key={s.datasetId}>
          <h3 className={ui.subTitle}>{s.instrument} · {s.dataset.name}</h3>
          <div className={styles.unmatched}>
            <div>
              <strong>In the survey, no session ({m.surveyOnly.length})</strong>
              <IdList ids={m.surveyOnly} />
            </div>
            <div>
              <strong>Participants (current filters) with no survey row ({m.participantOnly.length})</strong>
              <IdList ids={m.participantOnly} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Correlations ----------------------------------------------------------------------------------------------------

const MEASURE_LABEL = Object.fromEntries(CORR_MEASURES.map((m) => [m.key, m.label]));

export function CorrelationTable() {
  const a = useAnalysis();
  const { active } = useSurveys();
  const rows = useMemo(() => correlationTable(a.sessions, active, a.config.smallN), [a.sessions, active, a.config.smallN]);
  const multi = new Set(rows.map((r) => r.column.instrument)).size > 1;
  if (!active.length) return <p className={ui.meta}>No dataset is in use yet.</p>;
  if (!rows.length) return <p className={ui.meta}>The datasets in use have no number columns.</p>;
  const small = (r: CorrelationRow) => r.small;
  const columns: Column<CorrelationRow>[] = [
    { key: 'measure', label: 'Measure', value: (r) => MEASURE_LABEL[r.measure], title: CORR_MEASURES.map((m) => `${m.label}: ${m.title}`).join('\n') },
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'score', label: 'Survey score', value: (r) => (multi ? `${r.column.instrument} · ${r.column.label}` : r.column.label) },
    {
      key: 'n', label: 'n', num: true, small, value: (r) => r.n, title: `Participants with both values; fewer than ${a.config.smallN} are greyed: read with care`,
      render: (r) => (r.small ? <span title={FEW}>{r.n} (few)</span> : r.n),
    },
    { key: 'r', label: 'Pearson r', num: true, small, value: (r) => r.r, render: (r) => fmtCorr(r.r), csv: (r) => r.r, title: 'Linear correlation; — when n < 3 or a side has no spread' },
    { key: 'rho', label: 'Spearman ρ', num: true, small, value: (r) => r.rho, render: (r) => fmtCorr(r.rho), csv: (r) => r.rho, title: 'Rank correlation (ties share their mean rank); — when n < 3' },
  ];
  return (
    <DataTable
      columns={columns} rows={rows} rowKey={(r) => `${r.measure}-${r.module}-${r.column.id}`} caption="Survey score correlations"
      download={{ id: 'survey_correlations', title: 'Survey score correlations' }} maxHeight={520}
    />
  );
}
