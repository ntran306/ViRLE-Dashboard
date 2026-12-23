// `/surveys` (D4, DEV_TASKS_PLAN §6.2): upload a survey export, manage the datasets, see unmatched IDs and how the
// scores correlate with time, post % and gain per module. Reached from the top-bar icon (not a tab); its own chunk.
import { Download } from 'lucide-react';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { csvBlob, saveBlob } from '../export/download.ts';
import { useExportMeta } from '../export/useExportMeta.ts';
import { toCsv, withVersion } from '../model/csv.ts';
import { SURVEY_SCORES_COLUMNS, surveyScoreRows } from '../model/surveyScores.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters } from '../state/url.ts';
import { CorrelationTable, DatasetsTable, UnmatchedIds } from '../surveys/SurveySections.tsx';
import { useSurveys } from '../surveys/SurveysContext.ts';
import { STORAGE_OFF } from '../surveys/surveyState.ts';
import styles from '../surveys/surveys.module.css';
import { UploadPanel } from '../surveys/UploadPanel.tsx';
import { APP_VERSION } from '../version.ts';

export function SurveysPage() {
  const a = useAnalysis();
  const s = useSurveys();
  const meta = useExportMeta();
  const scoreRows = s.active.length ? surveyScoreRows(s.active) : [];
  const downloadScores = () => saveBlob(meta.fileName('survey_scores', 'csv'), csvBlob(toCsv(...withVersion(SURVEY_SCORES_COLUMNS, scoreRows, APP_VERSION))));

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Surveys: how do questionnaire scores line up with the training?</h1>
        <span className={ui.meta}>
          {s.active.length ? `In use: ${s.active.map((x) => x.instrument).join(', ')}` : 'No dataset in use'} · {describeFilters(a.filters)}
        </span>
        <button type="button" className={styles.button} onClick={downloadScores} disabled={!scoreRows.length} title="One row per participant × score of the datasets in use">
          <Icon icon={Download} />survey_scores.csv
        </button>
      </div>

      {s.mode === 'fixture' ? (
        <p className={ui.notice}>Fixture data: uploads and choices stay in memory in this tab and are <strong>not saved</strong>.</p>
      ) : s.readDenied ? (
        <p className={ui.notice}>{STORAGE_OFF} You can still try an upload: it stays in this browser only and is <strong>not saved</strong>.</p>
      ) : s.status === 'error' ? (
        <div className={`${ui.notice} ${ui.error}`} role="alert"><strong>Can’t load the surveys.</strong> {s.error}</div>
      ) : s.fromCache ? (
        <p className={ui.meta}>Showing the copy kept in this browser; connecting…</p>
      ) : null}

      <section className={styles.section} aria-labelledby="sv-upload">
        <h2 id="sv-upload" className={ui.sectionTitle}>Upload</h2>
        <p className={styles.lead}>
          The file is read in this browser. Only the picked score columns are stored, under the participant ID (trimmed,
          lower case); names, emails and other personal data are never uploaded. Each upload is a new dataset: nothing is overwritten.
        </p>
        <UploadPanel />
      </section>

      <section className={styles.section} aria-labelledby="sv-datasets">
        <h2 id="sv-datasets" className={ui.sectionTitle}>Datasets</h2>
        <DatasetsTable />
      </section>

      <section className={styles.section} aria-labelledby="sv-corr">
        <h2 id="sv-corr" className={ui.sectionTitle}>Do scores go with time, post % or gain?</h2>
        <p className={styles.lead}>
          The participants passing the filters, each module’s earliest run per participant. Pearson r and Spearman ρ;
          “—” below n = 3, grey below {a.config.smallN} participants. Correlation, not cause.
        </p>
        <CorrelationTable />
      </section>

      <section className={styles.section} aria-labelledby="sv-unmatched">
        <h2 id="sv-unmatched" className={ui.sectionTitle}>Unmatched IDs</h2>
        <p className={styles.lead}>Participants now type their study ID in the headset, so a survey matches when it uses the same ID. Sessions recorded before study IDs (User1, User2…) won’t match.</p>
        <UnmatchedIds />
      </section>
    </main>
  );
}
