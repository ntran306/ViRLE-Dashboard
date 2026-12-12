// Pure helpers behind the survey provider (D4): merging the database copy with what this browser keeps, error text,
// the browser-only ids and the archive list. No React, no Firebase.
import { isPermissionDenied } from '../flags/flagState.ts';
import type { SurveyDataset } from '../model/survey.ts';
import type { CachedPointer } from './surveyCache.ts';
import type { SurveyActivePointer, SurveyEntry } from './SurveysContext.ts';

export interface SurveySide { datasets: ReadonlyMap<string, SurveyDataset>; pointers: ReadonlyMap<string, CachedPointer> }
export const EMPTY_SIDE: SurveySide = { datasets: new Map(), pointers: new Map() };

/** What the page shows when the database read was refused. */
export const STORAGE_OFF = 'Survey storage isn’t switched on yet (database rules not published).';

/**
 * Database datasets (saved) and browser-only ones (not saved), by id; the active pointer per instrument, where this
 * browser's choice wins (it can point at a browser-only dataset, which the database can't).
 */
export function mergeSurveys(server: SurveySide | null, local: SurveySide): { datasets: Map<string, SurveyEntry>; pointers: Map<string, SurveyActivePointer> } {
  const datasets = new Map<string, SurveyEntry>();
  for (const [id, d] of server?.datasets ?? []) datasets.set(id, { ...d, id, saved: true });
  for (const [id, d] of local.datasets) if (!datasets.has(id)) datasets.set(id, { ...d, id, saved: false });
  const pointers = new Map<string, SurveyActivePointer>();
  for (const [inst, p] of server?.pointers ?? []) pointers.set(inst, { datasetId: p.datasetId, by: p.by, atMs: p.atMs, saved: true });
  for (const [inst, p] of local.pointers) if (datasets.has(p.datasetId)) pointers.set(inst, { datasetId: p.datasetId, by: p.by, atMs: p.atMs, saved: false });
  return { datasets, pointers };
}

/** A readable message for a failed survey read or write. */
export function surveysErrorMessage(err: unknown): string {
  if (isPermissionDenied(err)) return `The database refused this (permission denied). ${STORAGE_OFF}`;
  const message = err instanceof Error ? err.message : String(err);
  return message || 'Unknown error.';
}

let seq = 0;
/** Id of a browser-only dataset: never a push id (20 characters), so it can't be sent as a database pointer. */
export const localDatasetId = (nowMs: number): string => `local-${nowMs.toString(36)}-${seq++}`;
export const isLocalId = (id: string): boolean => id.startsWith('local-');

const ARCHIVE_KEY = 'virle.surveyArchived';

/** Datasets hidden in this browser (localStorage). */
export function readArchived(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(ARCHIVE_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeArchived(ids: ReadonlySet<string>): void {
  try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify([...ids])); } catch { /* private mode: this tab only */ }
}
