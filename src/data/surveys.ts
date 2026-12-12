// Survey datasets (D4). One of the writing files listed in src/data/readOnly.test.ts; it writes ONLY surveys:
//   dashboard/surveys/<datasetId>                         a write-once dataset (scores only, no personal data)
//   dashboard/surveyActive/<instrument>                   which dataset is in use, overwritten on change, never deleted
//   dashboard/surveyActiveHistory/<instrument>/<entryId>  a write-once entry per change of the pointer
// An upload writes all three in one root update() (the new dataset becomes the active one); a save writes the
// dataset alone (the Surveys page then offers "Use this dataset"); switching to a dataset writes the pointer +
// history in one root update(). push() is called without a value, only to generate
// ids. Re-uploading never overwrites: it is a new dataset. No set / remove / transactions / onDisconnect;
// database.rules.json refuses anything else (and a pointer to a dataset of another instrument).
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import {
  INSTRUMENT, parseSurveyPointerHistory, parseSurveyPointers, POINTER_NOTE_MAX, PUSH_ID, type SurveyPointer,
} from './dashboardRecords.ts';
import {
  columnKey, parseSurveyDataset, STORABLE_ID, SURVEY_CELL_MAX, SURVEY_LABEL_MAX, SURVEY_MAX_COLUMNS,
  SURVEY_MAX_ROWS, SURVEY_NAME_MAX, type SurveyDataset, type SurveyDatasetDraft,
} from '../model/survey.ts';

export const SURVEYS_PATH = 'dashboard/surveys';
export const SURVEY_ACTIVE_PATH = 'dashboard/surveyActive';
export const SURVEY_ACTIVE_HISTORY_PATH = 'dashboard/surveyActiveHistory';

const ALLOWED_COLUMN_KEYS = new Set(Array.from({ length: SURVEY_MAX_COLUMNS }, (_, i) => columnKey(i)));

/**
 * The dataset record written for `draft` by `email`. Checks every limit the rules check (and the 2,000-row limit,
 * which the rules can't count), so a bad dataset never reaches the server. Build `draft` with buildSurveyDataset().
 */
export function surveyValue(draft: SurveyDatasetDraft, email: string): Record<string, unknown> {
  const { name, instrument, columns, rows } = draft;
  if (!name || name.length > SURVEY_NAME_MAX) throw new Error(`The dataset name must be 1–${SURVEY_NAME_MAX} characters.`);
  if (!INSTRUMENT.test(instrument)) throw new Error(`Not a valid instrument: ${instrument}`);
  const keys = Object.keys(columns);
  if (!keys.length) throw new Error('The dataset has no columns.');
  for (const k of keys) {
    const c = columns[k];
    if (!ALLOWED_COLUMN_KEYS.has(k)) throw new Error(`Not a column key: ${k}`);
    if (!c.label || c.label.length > SURVEY_LABEL_MAX) throw new Error(`Column ${k}: the label must be 1–${SURVEY_LABEL_MAX} characters.`);
    if (c.type !== 'number' && c.type !== 'category') throw new Error(`Column ${k}: not a column type: ${String(c.type)}`);
  }
  const ids = Object.keys(rows);
  if (!ids.length) throw new Error('The dataset has no rows.');
  if (ids.length > SURVEY_MAX_ROWS) throw new Error(`The dataset has ${ids.length} rows; the limit is ${SURVEY_MAX_ROWS}.`);
  for (const id of ids) {
    if (!STORABLE_ID.test(id)) throw new Error(`Not a storable participant ID: ${id}`);
    const cells = Object.entries(rows[id]);
    if (!cells.length) throw new Error(`Participant ${id} has no values.`);
    for (const [k, v] of cells) {
      const type = columns[k]?.type;
      const ok = (type === 'number' && typeof v === 'number' && Number.isFinite(v))
        || (type === 'category' && typeof v === 'string' && v.length >= 1 && v.length <= SURVEY_CELL_MAX);
      if (!ok) throw new Error(`Participant ${id}, column ${k}: the value doesn't fit the column.`);
    }
  }
  return { name, instrument, by: email, atMs: serverTimestamp(), columns, rows };
}

/** The pointer record (dashboard/surveyActive/<instrument> and its history entry). */
export function pointerValue(datasetId: string, email: string, note?: string): Record<string, unknown> {
  if (!PUSH_ID.test(datasetId)) throw new Error(`Not a valid dataset id: ${datasetId}`);
  const n = note?.trim();
  if (n && n.length > POINTER_NOTE_MAX) throw new Error(`The note is longer than ${POINTER_NOTE_MAX} characters.`);
  return { datasetId, by: email, atMs: serverTimestamp(), ...(n ? { note: n } : {}) };
}

/** The three paths of an upload: dataset, pointer, history entry. Throws on an unsafe key. */
export function uploadPaths(datasetId: string, instrument: string, entryId: string): [string, string, string] {
  if (!PUSH_ID.test(datasetId)) throw new Error(`Not a valid dataset id: ${datasetId}`);
  const [activePath, historyPath] = activePaths(instrument, entryId);
  return [`${SURVEYS_PATH}/${datasetId}`, activePath, historyPath];
}

/** The one path of a save without activating: the dataset. Throws on an unsafe key. */
export function datasetPaths(datasetId: string): [string] {
  if (!PUSH_ID.test(datasetId)) throw new Error(`Not a valid dataset id: ${datasetId}`);
  return [`${SURVEYS_PATH}/${datasetId}`];
}

/** The two paths of a pointer change: pointer, history entry. Throws on an unsafe key. */
export function activePaths(instrument: string, entryId: string): [string, string] {
  if (!INSTRUMENT.test(instrument)) throw new Error(`Not a valid instrument: ${instrument}`);
  if (!PUSH_ID.test(entryId)) throw new Error(`Not a valid history id: ${entryId}`);
  return [`${SURVEY_ACTIVE_PATH}/${instrument}`, `${SURVEY_ACTIVE_HISTORY_PATH}/${instrument}/${entryId}`];
}

/**
 * Stores `draft` as a new dataset and makes it the active one for its instrument, as the signed-in `email`, in one
 * atomic update. Resolves with the new dataset id; rejects with the server's error, and then nothing was written.
 */
export async function uploadSurvey(db: Database, draft: SurveyDatasetDraft, email: string, note?: string): Promise<string> {
  if (!email) throw new Error('Sign in to upload a survey.');
  const value = surveyValue(draft, email);
  const datasetId = push(ref(db, SURVEYS_PATH)).key;
  const entryId = push(ref(db, `${SURVEY_ACTIVE_HISTORY_PATH}/${draft.instrument}`)).key;
  if (!datasetId || !entryId) throw new Error('Could not create a dataset id.');
  const [datasetPath, activePath, historyPath] = uploadPaths(datasetId, draft.instrument, entryId);
  const pointer = pointerValue(datasetId, email, note);
  await update(ref(db), { [datasetPath]: value, [activePath]: pointer, [historyPath]: pointer });
  return datasetId;
}

/**
 * Stores `draft` as a new dataset WITHOUT making it active (the active one for its instrument stays as it is), as the
 * signed-in `email`. Resolves with the new dataset id; rejects with the server's error, and then nothing was written.
 */
export async function saveSurvey(db: Database, draft: SurveyDatasetDraft, email: string): Promise<string> {
  if (!email) throw new Error('Sign in to upload a survey.');
  const value = surveyValue(draft, email);
  const datasetId = push(ref(db, SURVEYS_PATH)).key;
  if (!datasetId) throw new Error('Could not create a dataset id.');
  const [datasetPath] = datasetPaths(datasetId);
  await update(ref(db), { [datasetPath]: value });
  return datasetId;
}

/** Makes an existing dataset of `instrument` the active one (e.g. back to an older upload). */
export async function setActiveSurvey(db: Database, instrument: string, datasetId: string, email: string, note?: string): Promise<void> {
  if (!email) throw new Error('Sign in to change the active survey.');
  if (!INSTRUMENT.test(instrument)) throw new Error(`Not a valid instrument: ${instrument}`);
  const pointer = pointerValue(datasetId, email, note);
  const entryId = push(ref(db, `${SURVEY_ACTIVE_HISTORY_PATH}/${instrument}`)).key;
  if (!entryId) throw new Error('Could not create a history id.');
  const [activePath, historyPath] = activePaths(instrument, entryId);
  await update(ref(db), { [activePath]: pointer, [historyPath]: pointer });
}

/** Live map of every dataset, keyed by dataset id. Malformed datasets are skipped. */
export function subscribeSurveys(db: Database, onSurveys: (s: Map<string, SurveyDataset>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, SURVEYS_PATH), (snap) => onSurveys(parseSurveys(snap.val())), onError);
}

/** Live map of the active dataset per instrument. */
export function subscribeActiveSurveys(db: Database, onActive: (p: Map<string, SurveyPointer>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, SURVEY_ACTIVE_PATH), (snap) => onActive(parseSurveyPointers(snap.val())), onError);
}

/** Live history of one instrument's pointer, oldest first. */
export function subscribeActiveSurveyHistory(db: Database, instrument: string, onHistory: (h: SurveyPointer[]) => void, onError: (err: Error) => void): () => void {
  if (!INSTRUMENT.test(instrument)) {
    onHistory([]);
    return () => {};
  }
  return onValue(ref(db, `${SURVEY_ACTIVE_HISTORY_PATH}/${instrument}`), (snap) => onHistory(parseSurveyPointerHistory(snap.val())), onError);
}

export function parseSurveys(raw: unknown): Map<string, SurveyDataset> {
  const out = new Map<string, SurveyDataset>();
  if (raw && typeof raw === 'object') {
    for (const [id, v] of Object.entries(raw)) {
      const d = parseSurveyDataset(v);
      if (d) out.set(id, d);
    }
  }
  return out;
}
