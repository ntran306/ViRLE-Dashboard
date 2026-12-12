// Survey upload (D4): pick a CSV → preview → choose the ID and score columns → name + instrument → Save (write-once)
// → offer "Use this dataset for <instrument>". Parsing and checks are the model's (survey.ts, surveyUpload.ts);
// personal-data columns are locked off with the reason, free text is off by default, and the file never leaves the
// browser: only the built dataset (picked scores under normalized IDs) is saved.
import { Lock, Upload } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { buildSurveyDataset, parseSurveyCsv, type SurveyBuild, type SurveyColumnType, type SurveyCsv } from '../model/survey.ts';
import { matchSurveyRows } from '../model/surveyScores.ts';
import {
  canBeId, columnChoices, datasetNameFromFile, INSTRUMENT_SUGGESTIONS, lockReason, pickNote, PREVIEW_ROWS, setupUpload,
  type ColumnPick, type UploadSetup,
} from '../model/surveyUpload.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useSurveys } from './SurveysContext.ts';
import styles from './surveys.module.css';

/** Bigger files are refused before reading (2,000 rows × 60 short columns is far below this). */
const MAX_FILE_BYTES = 5_000_000;

interface Loaded { fileName: string; csv: SurveyCsv; setup: UploadSetup }
interface Saved { id: string; name: string; instrument: string; rows: number; saved: boolean; activated: boolean }

export function UploadPanel() {
  const a = useAnalysis();
  const surveys = useSurveys();
  const inputId = useId();
  const listId = useId();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [idColumn, setIdColumn] = useState<number | null>(null);
  const [picks, setPicks] = useState<ColumnPick[]>([]);
  const [name, setName] = useState('');
  const [instrument, setInstrument] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);

  const open = async (file: File | undefined) => {
    setFileError(null);
    setSaveError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) { setFileError(`The file is ${(file.size / 1e6).toFixed(1)} MB; the limit is 5 MB.`); return; }
    try {
      const csv = parseSurveyCsv(await file.text());
      if (!csv.headers.length || !csv.rows.length) { setFileError('The file has no header row or no data rows.'); return; }
      const setup = setupUpload(csv);
      setLoaded({ fileName: file.name, csv, setup });
      setIdColumn(setup.idColumn);
      setPicks(setup.picks);
      setName(datasetNameFromFile(file.name));
      setSaved(null);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : String(err));
    }
  };

  const built = useMemo((): { build?: SurveyBuild; error?: string } => {
    if (!loaded) return {};
    if (idColumn === null) return { error: 'Pick the participant ID column.' };
    try {
      return { build: buildSurveyDataset({ csv: loaded.csv, idColumn, columns: columnChoices(loaded.setup, picks, idColumn), name: name || 'Untitled', instrument }) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }, [loaded, idColumn, picks, name, instrument]);
  const match = useMemo(() => (built.build ? matchSurveyRows(built.build.dataset.rows, a.allSessions, a.sessions) : null), [built.build, a.allSessions, a.sessions]);

  const setPick = (index: number, change: Partial<ColumnPick>) => setPicks((ps) => ps.map((p) => (p.index === index ? { ...p, ...change } : p)));

  const onSave = async () => {
    if (!built.build || !name.trim()) return;
    setBusy(true);
    setSaveError(null);
    try {
      const d = built.build.dataset;
      const id = await surveys.save(d);
      setSaved({ id, name: d.name, instrument: d.instrument, rows: Object.keys(d.rows).length, saved: surveys.storage === 'database', activated: false });
      setLoaded(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onUse = async () => {
    if (!saved) return;
    setBusy(true);
    setSaveError(null);
    try {
      await surveys.setActive(saved.instrument, saved.id);
      setSaved({ ...saved, activated: true });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // The ID of the just-saved dataset can take a moment to arrive through the live read; "Use" waits for it.
  const savedArrived = saved ? surveys.datasets.has(saved.id) : false;
  const alreadyActive = saved ? surveys.pointers.get(saved.instrument)?.datasetId === saved.id : false;
  const previewRows = loaded ? loaded.csv.rows.slice(0, PREVIEW_ROWS) : [];
  const lockedOf = (i: number) => (loaded ? lockReason(loaded.setup.profile[i]) : null);

  return (
    <div>
      <div className={styles.drop}>
        <Icon icon={Upload} />
        <label htmlFor={inputId}>Survey export (CSV, comma / semicolon / tab separated):</label>
        <input id={inputId} type="file" accept=".csv,.tsv,.txt,text/csv" onChange={(e) => { void open(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
        {surveys.storage === 'browser' ? <span className={styles.notSaved} title="Kept in this browser only">not saved</span> : null}
      </div>
      {fileError ? <p className={styles.error} role="alert">{fileError}</p> : null}

      {saved ? (
        <div className={styles.ok} role="status">
          <span>
            {saved.saved ? 'Saved' : 'Kept in this browser'} “{saved.name}”: {saved.instrument}, {saved.rows.toLocaleString()} participants.
            {saved.saved ? '' : ' Not saved to the database.'}
          </span>
          {saved.activated || alreadyActive ? (
            <span className={styles.inUse}>In use for {saved.instrument}</span>
          ) : (
            <button type="button" className={styles.primary} onClick={() => void onUse()} disabled={busy || !savedArrived}>
              Use this dataset for {saved.instrument}
            </button>
          )}
        </div>
      ) : null}

      {loaded ? (
        <div className={styles.steps}>
          <section className={styles.step} aria-labelledby={`${inputId}-cols`}>
            <h3 id={`${inputId}-cols`}><span className={styles.stepNum}>1</span>Columns in {loaded.fileName}</h3>
            <p className={styles.hint}>
              Pick the participant ID column and the score columns to store. Personal data is never uploaded;
              free text is off by default. {loaded.csv.errors.length ? `${loaded.csv.errors.length} parse problem(s): ${loaded.csv.errors.slice(0, 3).join('; ')}` : ''}
            </p>
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr><th className={styles.cellPick}>ID</th><th className={styles.cellPick}>Store</th><th>Column</th><th>Looks like</th><th className={ui.num}>Filled</th><th>Stored as</th><th /></tr>
                </thead>
                <tbody>
                  {loaded.setup.profile.map((c) => {
                    const lock = lockReason(c);
                    const pick = picks[c.index];
                    const isId = idColumn === c.index;
                    return (
                      <tr key={c.index} className={lock ? styles.locked : undefined}>
                        <td className={styles.cellPick}>
                          <input
                            type="radio" name={`${inputId}-id`} checked={isId} disabled={!canBeId(c)}
                            aria-label={`${c.header} is the participant ID`} onChange={() => { setIdColumn(c.index); setPick(c.index, { use: false }); }}
                          />
                        </td>
                        <td className={styles.cellPick}>
                          <input
                            type="checkbox" checked={!lock && !isId && pick.use} disabled={Boolean(lock) || isId}
                            aria-label={`Store ${c.header}`} onChange={(e) => setPick(c.index, { use: e.currentTarget.checked })}
                          />
                        </td>
                        <td>{c.header}</td>
                        <td>{c.kind === 'text' ? 'free text' : c.kind}</td>
                        <td className={ui.num}>{c.filled}</td>
                        <td>
                          {lock || isId ? '–' : c.kind === 'number' ? (
                            <select className={styles.select} value={pick.type} aria-label={`Type of ${c.header}`} onChange={(e) => setPick(c.index, { type: e.currentTarget.value as SurveyColumnType })}>
                              <option value="number">number</option>
                              <option value="category">category</option>
                            </select>
                          ) : 'category (text)'}
                        </td>
                        <td>
                          {lock ? <span className={styles.lockReason}><Icon icon={Lock} size={14} />{lock}</span>
                            : isId ? <span className={styles.hint}>Participant ID (row key)</span>
                              : <span className={styles.hint}>{pickNote(c) ?? ''}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.step} aria-labelledby={`${inputId}-prev`}>
            <h3 id={`${inputId}-prev`}><span className={styles.stepNum}>2</span>First {previewRows.length} of {loaded.csv.rows.length.toLocaleString()} rows</h3>
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead><tr>{loaded.csv.headers.map((h, i) => <th key={i}>{h}{lockedOf(i) ? <Icon icon={Lock} size={14} className={styles.hint} /> : null}</th>)}</tr></thead>
                <tbody>
                  {previewRows.map((r, n) => (
                    <tr key={n}>{r.map((v, i) => <td key={i}>{loaded.setup.profile[i].pii ? <span className={styles.masked} title="Personal data: hidden, never uploaded">•••</span> : v}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.step} aria-labelledby={`${inputId}-save`}>
            <h3 id={`${inputId}-save`}><span className={styles.stepNum}>3</span>Name and save</h3>
            <div className={styles.fields}>
              <label className={styles.field}>
                <span>Dataset name</span>
                <input value={name} maxLength={80} onChange={(e) => setName(e.currentTarget.value)} />
              </label>
              <label className={styles.field}>
                <span>Instrument</span>
                <input value={instrument} list={listId} maxLength={32} placeholder="e.g. SUS" onChange={(e) => setInstrument(e.currentTarget.value)} />
                <datalist id={listId}>{INSTRUMENT_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
              </label>
              <button type="button" className={styles.primary} onClick={() => void onSave()} disabled={busy || !built.build || !name.trim()}>
                {surveys.storage === 'database' ? 'Save dataset' : 'Keep in this browser'}
              </button>
            </div>
            {built.error ? (
              !instrument.trim() && /instrument/i.test(built.error)
                ? <p className={styles.hint}>Type the instrument (e.g. SUS) to save.</p>
                : <p className={styles.error}>{built.error}</p>
            ) : null}
            {built.build && match ? <BuildSummary build={built.build} match={match} /> : null}
          </section>
        </div>
      ) : null}
      {saveError ? <p className={styles.error} role="alert">{saveError}</p> : null}
    </div>
  );
}

function BuildSummary({ build, match }: { build: SurveyBuild; match: ReturnType<typeof matchSurveyRows> }) {
  const { report, dataset } = build;
  const rows = Object.keys(dataset.rows).length;
  const cols = Object.keys(dataset.columns).length;
  const items = [
    `${rows.toLocaleString()} participant${rows === 1 ? '' : 's'} × ${cols} column${cols === 1 ? '' : 's'} will be stored (${Object.values(dataset.columns).map((c) => c.label).join(', ')}).`,
    `${match.matched.length} ID${match.matched.length === 1 ? '' : 's'} match a session; ${match.surveyOnly.length} ${match.surveyOnly.length === 1 ? 'has' : 'have'} no session${match.surveyOnly.length ? ` (${match.surveyOnly.slice(0, 5).join(', ')}${match.surveyOnly.length > 5 ? ', …' : ''})` : ''}.`,
    report.blankIds.length ? `${report.blankIds.length} row(s) with a blank ID skipped (rows ${report.blankIds.slice(0, 5).join(', ')}).` : '',
    report.invalidIds.length ? `${report.invalidIds.length} ID(s) can't be stored (only a–z, 0–9, _ and -): ${report.invalidIds.slice(0, 5).join(', ')}.` : '',
    report.duplicateIds.length ? `${report.duplicateIds.length} repeated ID(s), first row kept: ${report.duplicateIds.slice(0, 5).join(', ')}.` : '',
    report.emptyRows.length ? `${report.emptyRows.length} row(s) with no value in the picked columns skipped.` : '',
    report.droppedCells.length ? `${report.droppedCells.length} cell(s) left out (not a number, or longer than 40 characters), e.g. ${report.droppedCells.slice(0, 3).map((c) => `${c.id} · ${c.column}`).join('; ')}.` : '',
  ].filter(Boolean);
  return <ul className={styles.summary}>{items.map((t) => <li key={t}>{t}</li>)}</ul>;
}
