import { createContext, useContext } from 'react';
import type { FlagsMode, FlagsStatus } from '../flags/flagState.ts';
import type { FlowSurveys } from '../model/flow.ts';
import type { SurveyDataset, SurveyDatasetDraft } from '../model/survey.ts';
import type { ActiveSurvey } from '../model/surveyScores.ts';

/** A dataset as the page shows it. `saved` = in the database; false = kept in this browser only. */
export interface SurveyEntry extends SurveyDataset { id: string; saved: boolean }
export interface SurveyActivePointer { datasetId: string; by: string; atMs: number; saved: boolean }

export interface SurveysValue {
  /** firebase = dashboard/surveys in the database; fixture = memory in this tab, never saved. */
  mode: FlagsMode;
  status: FlagsStatus;
  error?: string;
  /** Reading dashboard/surveys was refused: the rules aren't published. Uploads stay in this browser ("not saved"). */
  readDenied: boolean;
  /** Where a new upload goes: the database, or this browser only (fixtures, or rules not published). */
  storage: 'database' | 'browser';
  /** The data shown is the browser's cached copy; the live read hasn't answered yet. */
  fromCache: boolean;
  /** Every dataset (database + this browser), keyed by id. */
  datasets: ReadonlyMap<string, SurveyEntry>;
  /** The dataset in use per instrument (this browser's choice wins for a browser-only dataset). */
  pointers: ReadonlyMap<string, SurveyActivePointer>;
  /** The active datasets, by instrument: what the scores, the correlation table and the flow chart use. */
  active: readonly ActiveSurvey[];
  /** The active datasets' participant IDs for flowCounts(), null when none is active. */
  flowIds: FlowSurveys | null;
  /** Datasets hidden in this browser (Archive). */
  archived: ReadonlySet<string>;
  email: string | null;
  /** Stores a new dataset (write-once) without making it active. Resolves with its id. */
  save(draft: SurveyDatasetDraft): Promise<string>;
  /** Makes a dataset the one in use for its instrument. */
  setActive(instrument: string, datasetId: string): Promise<void>;
  /** Hides (or shows again) a dataset in this browser. Nothing is deleted. */
  setArchived(datasetId: string, archived: boolean): void;
}

const NONE = new Map<string, never>();
const off: SurveysValue = {
  mode: 'firebase', status: 'off', readDenied: false, storage: 'browser', fromCache: false, datasets: NONE, pointers: NONE,
  active: [], flowIds: null, archived: new Set(), email: null,
  save: () => Promise.reject(new Error('Sign in to upload a survey.')),
  setActive: () => Promise.reject(new Error('Sign in to change the active survey.')),
  setArchived: () => {},
};

export const SurveysContext = createContext<SurveysValue>(off);

export function useSurveys(): SurveysValue {
  return useContext(SurveysContext);
}
