// Survey scores next to participants (D4, DEV_TASKS_PLAN §6.2), pure: which datasets are active, their score
// columns, one participant's scores, the "Unmatched IDs" lists and the survey_scores.csv rows. No Firebase, no React.
//
// Only TYPES come from survey.ts: that file loads the CSV parser, which the Sessions page, the session page and the
// flow chart don't need. IDs are matched the same way as there (normalizeParticipantId, a test checks they agree),
// through flow.ts's participantKey, so a placeholder ID ("pending", "unknown") never matches a survey row.
import type { CsvRow } from './csv.ts';
import { normalizeParticipantId, participantKey, type FlowSurveys } from './flow.ts';
import type { SurveyCell, SurveyColumnType, SurveyDataset } from './survey.ts';
import type { Session } from './types.ts';

/** A dataset in use: dashboard/surveyActive/<instrument> points at it. */
export interface ActiveSurvey { datasetId: string; instrument: string; dataset: SurveyDataset }

/** One score column of an active dataset. `id` = "<instrument>.<key>", stable across uploads of the same layout. */
export interface ScoreColumn {
  id: string;
  datasetId: string;
  instrument: string;
  /** c00 … c59. */
  key: string;
  label: string;
  type: SurveyColumnType;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byInstrument = (a: string, b: string): number => cmp(a.toLowerCase(), b.toLowerCase()) || cmp(a, b);

/**
 * The active dataset of each instrument, sorted by instrument. A pointer to a missing dataset, or to one of another
 * instrument (the rules refuse that, but a cached copy may be stale), is skipped.
 */
export function activeSurveys(
  datasets: ReadonlyMap<string, SurveyDataset>,
  pointers: ReadonlyMap<string, { datasetId: string }>,
): ActiveSurvey[] {
  const out: ActiveSurvey[] = [];
  for (const [instrument, p] of pointers) {
    const dataset = datasets.get(p.datasetId);
    if (dataset && dataset.instrument === instrument) out.push({ datasetId: p.datasetId, instrument, dataset });
  }
  return out.sort((a, b) => byInstrument(a.instrument, b.instrument));
}

/** Every column of the active datasets, by instrument then column key. */
export function scoreColumns(active: readonly ActiveSurvey[]): ScoreColumn[] {
  return active.flatMap((a) => Object.keys(a.dataset.columns).sort().map((key) => ({
    id: `${a.instrument}.${key}`, datasetId: a.datasetId, instrument: a.instrument, key,
    label: a.dataset.columns[key].label, type: a.dataset.columns[key].type,
  })));
}

/** The survey row key of a participant ID, or null for a placeholder ID ("pending", "", …). */
export function surveyKey(participantId: string): string | null {
  const k = participantKey({ participantId, runId: '' });
  return k.startsWith('run:') ? null : k;
}

/** One participant's value in one column (undefined: no row, or the cell is blank). */
export function scoreValue(active: readonly ActiveSurvey[], col: ScoreColumn, participantId: string): SurveyCell | undefined {
  const key = surveyKey(participantId);
  if (key === null) return undefined;
  return active.find((a) => a.datasetId === col.datasetId)?.dataset.rows[key]?.[col.key];
}

export interface ParticipantScores {
  instrument: string;
  datasetId: string;
  datasetName: string;
  /** The participant has a row in this dataset. */
  matched: boolean;
  /** Every column of the dataset, in key order; value undefined = blank (or no row). */
  cells: { column: ScoreColumn; value: SurveyCell | undefined }[];
}

/** The "Surveys" block of the session page: one entry per active dataset. */
export function participantScores(active: readonly ActiveSurvey[], participantId: string): ParticipantScores[] {
  const key = surveyKey(participantId);
  const cols = scoreColumns(active);
  return active.map((a) => {
    const row = key === null ? undefined : a.dataset.rows[key];
    return {
      instrument: a.instrument, datasetId: a.datasetId, datasetName: a.dataset.name, matched: Boolean(row),
      cells: cols.filter((c) => c.datasetId === a.datasetId).map((column) => ({ column, value: row?.[column.key] })),
    };
  });
}

/** Distinct survey IDs over the active datasets, sorted: the flow chart's Enrolled ∪ and "Surveys only" note (§5.3). */
export function surveyFlowIds(active: readonly ActiveSurvey[]): FlowSurveys | null {
  if (!active.length) return null;
  const ids = new Set<string>();
  for (const a of active) for (const id of Object.keys(a.dataset.rows)) ids.add(normalizeParticipantId(id));
  return { ids: [...ids].sort(cmp) };
}

export interface SurveyMatch {
  /** Survey IDs that also have a run (any run in the dataset). */
  matched: string[];
  /** Survey IDs with no run at all (normalized, sorted). */
  surveyOnly: string[];
  /** Participants of `study` (normalized, sorted) with no row in the dataset. */
  participantOnly: string[];
}

/**
 * The "Unmatched IDs" lists of one dataset: `all` = every session (a survey ID with any run is matched), `study` = the
 * participants the page is about (the sessions passing the filters). Placeholder IDs are left out on both sides.
 */
export function matchSurveyRows(rows: Readonly<Record<string, unknown>>, all: readonly Session[], study: readonly Session[]): SurveyMatch {
  const keys = (ss: readonly Session[]) => new Set(ss.map((s) => surveyKey(s.participantId)).filter((k): k is string => k !== null));
  const allIds = keys(all);
  const surveyIds = new Set(Object.keys(rows).map(normalizeParticipantId));
  const matched: string[] = [], surveyOnly: string[] = [];
  for (const id of surveyIds) (allIds.has(id) ? matched : surveyOnly).push(id);
  const participantOnly = [...keys(study)].filter((id) => !surveyIds.has(id));
  const natural = new Intl.Collator(undefined, { numeric: true }).compare;
  return { matched: matched.sort(natural), surveyOnly: surveyOnly.sort(natural), participantOnly: participantOnly.sort(natural) };
}

// ---- survey_scores.csv ---------------------------------------------------------------------------------------------

export const SURVEY_SCORES_CSV = 'survey_scores.csv';
export const SURVEY_SCORES_COLUMNS = ['participantId', 'instrument', 'column', 'value'] as const;

/**
 * Long format, one row per participant × score: the active datasets' filled cells, sorted by participant (natural
 * order), instrument, column key. `only` (normalized IDs) keeps those participants, e.g. the ones passing the filters.
 */
export function surveyScoreRows(active: readonly ActiveSurvey[], only?: ReadonlySet<string>): CsvRow[] {
  const natural = new Intl.Collator(undefined, { numeric: true }).compare;
  const out: { id: string; inst: string; key: string; row: CsvRow }[] = [];
  for (const a of active) {
    for (const [rawId, row] of Object.entries(a.dataset.rows)) {
      const id = normalizeParticipantId(rawId);
      if (only && !only.has(id)) continue;
      for (const key of Object.keys(row)) {
        const col = a.dataset.columns[key];
        if (!col) continue;
        out.push({ id, inst: a.instrument, key, row: { participantId: id, instrument: a.instrument, column: col.label, value: row[key] } });
      }
    }
  }
  out.sort((x, y) => natural(x.id, y.id) || byInstrument(x.inst, y.inst) || cmp(x.key, y.key));
  return out.map((o) => o.row);
}

/** The normalized participant IDs of `sessions` (placeholders left out). */
export function participantIdSet(sessions: readonly Session[]): Set<string> {
  const out = new Set<string>();
  for (const s of sessions) {
    const k = surveyKey(s.participantId);
    if (k !== null) out.add(k);
  }
  return out;
}

/** A cell for display: numbers with up to 2 decimals, blanks as "—". */
export function fmtScore(v: SurveyCell | undefined): string {
  if (v === undefined) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  return v;
}
