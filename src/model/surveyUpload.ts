// The upload dialog's choices (D4), pure: which columns can be picked and why not, what is ticked when a file opens,
// and the column choices handed to buildSurveyDataset. The page (src/pages/SurveysPage.tsx) only renders these.
import {
  guessIdColumn, profileColumns, SURVEY_CELL_MAX, type PiiReason, type SurveyColumnChoice, type SurveyColumnInfo,
  type SurveyColumnType, type SurveyCsv,
} from './survey.ts';

/** Suggestions for the instrument field (free text; the key must be 1–32 letters, digits, - or _). */
export const INSTRUMENT_SUGGESTIONS = ['SUS', 'UEQ', 'IMI', 'presence', 'NASA-TLX', 'Leppink', 'SAM'] as const;

/** Rows shown in the preview table. */
export const PREVIEW_ROWS = 10;

const PII_LABEL: Record<PiiReason, string> = {
  name: 'a name', email: 'an email address', phone: 'a phone number', address: 'an address or location', ip: 'an IP address', birth: 'a date of birth',
};

/** Why a column can never be picked (as a score or as the ID), or null when it can. */
export function lockReason(c: SurveyColumnInfo): string | null {
  if (c.pii) return `Personal data (looks like ${PII_LABEL[c.pii]}): never uploaded`;
  if (c.kind === 'empty') return 'Empty column';
  if (c.maxLength > SURVEY_CELL_MAX) return `Free text: values longer than ${SURVEY_CELL_MAX} characters can't be stored`;
  return null;
}

/** A note on a column that can be picked but isn't by default. */
export function pickNote(c: SurveyColumnInfo): string | null {
  if (lockReason(c)) return null;
  if (c.kind === 'text') return 'Free text: off by default';
  if (c.kind === 'category') return 'Short codes, stored as text';
  return null;
}

export interface ColumnPick {
  index: number;
  use: boolean;
  type: SurveyColumnType;
}

export interface UploadSetup {
  profile: SurveyColumnInfo[];
  /** Best guess at the participant ID column (null: the uploader picks one). */
  idColumn: number | null;
  /** One per CSV column, in file order. */
  picks: ColumnPick[];
}

/** What the dialog shows when a file opens: numbers ticked, free text and personal data off, the ID guessed. */
export function setupUpload(csv: SurveyCsv): UploadSetup {
  const profile = profileColumns(csv);
  const idColumn = guessIdColumn(profile);
  const picks = profile.map((c) => ({
    index: c.index,
    use: c.defaultSelected && c.index !== idColumn,
    type: (c.kind === 'number' ? 'number' : 'category') as SurveyColumnType,
  }));
  return { profile, idColumn, picks };
}

/** Whether a column can be the ID column: not personal data, not empty. */
export const canBeId = (c: SurveyColumnInfo): boolean => !c.pii && c.kind !== 'empty';

/**
 * The column choices for buildSurveyDataset: the ticked columns that can be picked, minus the ID column. A locked
 * column is never passed on, whatever its tick says (the model refuses personal data too).
 */
export function columnChoices(setup: UploadSetup, picks: readonly ColumnPick[], idColumn: number | null): SurveyColumnChoice[] {
  return picks.flatMap((p) => {
    const info = setup.profile[p.index];
    if (!p.use || p.index === idColumn || !info || lockReason(info)) return [];
    // A number type only fits a number column; anything else is stored as a category.
    return [{ index: p.index, type: info.kind === 'number' ? p.type : 'category' }];
  });
}

/** A default dataset name from the file name: "SUS wave 1.csv" → "SUS wave 1". */
export function datasetNameFromFile(fileName: string): string {
  return fileName.replace(/\.(csv|tsv|txt)$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 80);
}
