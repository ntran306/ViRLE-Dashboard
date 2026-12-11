// Survey uploads (D4, DEV_TASKS_PLAN §6.2), pure: CSV parsing, personal-data column detection, participant-ID
// normalization, building the dataset stored at dashboard/surveys/<datasetId>, and the survey ↔ participant join.
// No Firebase, no React. The writer is src/data/surveys.ts; database.rules.json enforces the same limits.
//
// What is stored: only the score columns the uploader picked, under keys c00–c59, and the normalized participant ID
// as the row key. Columns whose header (or values) look like personal data are never stored, whatever is picked;
// free-text columns are off by default.
import Papa from 'papaparse';

export const SURVEY_MAX_ROWS = 2000;
export const SURVEY_MAX_COLUMNS = 60;
/** Longest category value (the rules refuse longer strings). */
export const SURVEY_CELL_MAX = 40;
export const SURVEY_NAME_MAX = 80;
export const SURVEY_LABEL_MAX = 80;
/** A column whose values are all ≤ SURVEY_CELL_MAX long but has more distinct values than this is free text. Tunable. */
export const CATEGORY_MAX_DISTINCT = 20;
/** …or a value with more words than this ("Neither agree nor disagree" = 4 is still a category). Tunable. */
export const CATEGORY_MAX_WORDS = 4;
/** Cells that mean "no answer" and are treated as blank: n/a, NA, NaN, -, ., missing, null, none. */
export const MISSING_VALUE = /^(n\/?a|nan|-|\.|missing|null|none)$/i;
/** Normalized participant IDs that can be stored as keys (the rules check the same pattern). */
export const STORABLE_ID = /^[a-z0-9_-]{1,64}$/;
export const INSTRUMENT_KEY = /^[A-Za-z0-9_-]{1,32}$/;

export type SurveyColumnType = 'number' | 'category';
export type SurveyCell = number | string;
export type SurveyRow = Record<string, SurveyCell>;

/** dashboard/surveys/<datasetId>: what the writer stores (plus by / atMs, added by the writer). */
export interface SurveyDatasetDraft {
  name: string;
  /** e.g. "SUS", "UEQ", "NASA-TLX"; also the key under dashboard/surveyActive. */
  instrument: string;
  /** c00 … c59 → the header it came from and its type. */
  columns: Record<string, { label: string; type: SurveyColumnType }>;
  /** normalized participant ID → { c00: 72.5, c01: "A" }. Blank cells are left out. */
  rows: Record<string, SurveyRow>;
}

export interface SurveyDataset extends SurveyDatasetDraft { by: string; atMs: number }

// ---- CSV -------------------------------------------------------------------------------------------------------------

export interface SurveyCsv {
  /** Trimmed headers; a blank header becomes "Column N", a repeated one "Header (2)". */
  headers: string[];
  /** Data rows, each padded / cut to headers.length, values as written (not trimmed). */
  rows: string[][];
  /** Parse problems, one line each, e.g. "Row 4: Too many fields". */
  errors: string[];
}

/** Parses a survey export (comma, semicolon or tab separated; a UTF-8 BOM is ignored). The first row is the header. */
export function parseSurveyCsv(text: string): SurveyCsv {
  const res = Papa.parse<string[]>(text.replace(/^﻿/, ''), { header: false, skipEmptyLines: 'greedy' });
  const [head = [], ...body] = res.data;
  const seen = new Map<string, number>();
  const headers = head.map((h, i) => {
    const base = h.trim() || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
  const rows = body.map((r) => headers.map((_, i) => r[i] ?? ''));
  const errors = res.errors
    .filter((e) => e.code !== 'UndetectableDelimiter')
    .map((e) => (e.row === undefined ? e.message : `Row ${e.row + 1}: ${e.message}`));
  // Array mode doesn't check field counts; a short row is padded and a long one cut, so say so.
  body.forEach((r, i) => {
    if (r.length !== headers.length) errors.push(`Row ${i + 1}: ${r.length} fields, expected ${headers.length}`);
  });
  return { headers, rows, errors };
}

/** A number as people type it in a survey export: "72.5", "-3", "1e3", " 40 ". Anything else is NaN. */
export function parseSurveyNumber(raw: string): number {
  const t = raw.trim();
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

// ---- Personal data ---------------------------------------------------------------------------------------------------

export type PiiReason = 'name' | 'email' | 'phone' | 'address' | 'ip' | 'birth';

/** Header words that mark a column as personal data. Checked on the header split into lower-case words. */
const PII_HEADER: [PiiReason, RegExp][] = [
  ['email', /\be ?mail\b|\bemails?\b/],
  ['ip', /\bip\b|\bipv[46]\b/],
  ['phone', /\b(phone|telephone|tel|mobile|cell ?phone)\b/],
  ['birth', /\bbirth|\bdob\b|\bbirthday\b|\bborn\b/],
  ['address', /\baddress\b|\bstreet\b|\bzip\b|\bpostal\b|\bpostcode\b|\blatitude\b|\blongitude\b|\blocation ?(latitude|longitude)\b/],
  ['name', /\b(first ?|last ?|full ?|user ?|sur)?name\b/],
];

/** Splits "IPAddress", "first_name", "E-mail" into "ip address", "first name", "e mail". */
function headerWords(header: string): string {
  return header
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Why a header marks personal data, or null. */
export function piiHeaderReason(header: string): PiiReason | null {
  const words = headerWords(header);
  for (const [reason, re] of PII_HEADER) if (re.test(words)) return reason;
  return null;
}

const EMAIL_VALUE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IPV4_VALUE = /^(\d{1,3}\.){3}\d{1,3}$/;

/** Personal data found in the values of a column whose header looked harmless (an email or IP address in any cell). */
export function piiValueReason(values: readonly string[]): PiiReason | null {
  for (const v of values) {
    const t = v.trim();
    if (EMAIL_VALUE.test(t)) return 'email';
    if (IPV4_VALUE.test(t)) return 'ip';
  }
  return null;
}

// ---- Columns ---------------------------------------------------------------------------------------------------------

export type ColumnKind = 'number' | 'category' | 'text' | 'empty';

export interface SurveyColumnInfo {
  index: number;
  header: string;
  /**
   * number: every filled cell is a number; category: short codes (≤ 40 chars, ≤ 20 distinct, ≤ 4 words);
   * text: anything else (free text). Blank and "n/a"-style cells don't count.
   */
  kind: ColumnKind;
  /** Personal data: never uploaded, not even as the ID column. */
  pii: PiiReason | null;
  filled: number;
  distinct: number;
  /** Longest filled value, in characters. */
  maxLength: number;
  /** Ticked when the upload dialog opens: numbers that are not personal data. Free text is never ticked. */
  defaultSelected: boolean;
  /** Whether it can be ticked at all: not personal data, not empty, and every value fits a cell. */
  selectable: boolean;
}

export function profileColumns(csv: SurveyCsv): SurveyColumnInfo[] {
  return csv.headers.map((header, index) => {
    const values = csv.rows.map((r) => r[index].trim()).filter((v) => v !== '' && !MISSING_VALUE.test(v));
    const distinct = new Set(values).size;
    const maxLength = values.reduce((m, v) => Math.max(m, v.length), 0);
    const kind: ColumnKind = values.length === 0 ? 'empty'
      : values.every((v) => Number.isFinite(parseSurveyNumber(v))) ? 'number'
        : maxLength <= SURVEY_CELL_MAX && distinct <= CATEGORY_MAX_DISTINCT
          && values.every((v) => v.split(/\s+/).length <= CATEGORY_MAX_WORDS) ? 'category' : 'text';
    const pii = piiHeaderReason(header) ?? piiValueReason(values);
    const selectable = !pii && kind !== 'empty' && maxLength <= SURVEY_CELL_MAX;
    return { index, header, kind, pii, filled: values.length, distinct, maxLength, defaultSelected: selectable && kind === 'number', selectable };
  });
}

/** The column most likely to hold the participant ID: a header like "Participant ID", "PID", "ID", "User". */
export function guessIdColumn(columns: readonly SurveyColumnInfo[]): number | null {
  const score = (h: string): number => {
    const w = headerWords(h);
    if (/\bparticipant ?(id|number|no|code)\b/.test(w)) return 4;
    if (/\b(pid|subject ?id|user ?id)\b/.test(w)) return 3;
    if (/^(id|participant|subject|user)$/.test(w)) return 2;
    return 0;
  };
  let best: SurveyColumnInfo | null = null;
  for (const c of columns) if (!c.pii && score(c.header) > 0 && (!best || score(c.header) > score(best.header))) best = c;
  return best ? best.index : null;
}

// ---- Participant IDs -------------------------------------------------------------------------------------------------

/** Trimmed, Unicode-compatible, case-folded; leading zeros are kept ("0013" stays "0013", "User13" → "user13"). */
export function normalizeParticipantId(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase();
}

/** c00 … c59. */
export const columnKey = (i: number): string => `c${String(i).padStart(2, '0')}`;

// ---- Building the dataset --------------------------------------------------------------------------------------------

export interface SurveyColumnChoice {
  /** Index into SurveyCsv.headers. */
  index: number;
  type: SurveyColumnType;
  /** Defaults to the header, cut to 80 characters. */
  label?: string;
}

export interface SurveyBuildInput {
  csv: SurveyCsv;
  /** Index of the participant ID column. */
  idColumn: number;
  columns: readonly SurveyColumnChoice[];
  name: string;
  instrument: string;
}

export interface SurveyBuildReport {
  /** Rows with a blank ID (row numbers, 1 = the first data row). */
  blankIds: number[];
  /** IDs that can't be stored (characters other than a–z, 0–9, _ and -, or longer than 64), as written. */
  invalidIds: string[];
  /** IDs that appear more than once (normalized); the first row is kept. */
  duplicateIds: string[];
  /** Rows with no stored cell at all (every picked column blank or dropped). */
  emptyRows: string[];
  /** Cells left out: a non-number in a number column, or a category longer than 40 characters. */
  droppedCells: { id: string; column: string; value: string }[];
}

export interface SurveyBuild { dataset: SurveyDatasetDraft; report: SurveyBuildReport }

/**
 * The dataset to store for `input`. Throws (with a message for the uploader) on anything the rules would refuse or
 * that must never be uploaded: a personal-data column or ID column, more than 60 columns or 2,000 rows, a bad name or
 * instrument. Cell-level problems don't throw; they are listed in the report.
 */
export function buildSurveyDataset(input: SurveyBuildInput): SurveyBuild {
  const { csv, idColumn } = input;
  const name = input.name.trim();
  const instrument = input.instrument.trim();
  if (!name || name.length > SURVEY_NAME_MAX) throw new Error(`The dataset name must be 1–${SURVEY_NAME_MAX} characters.`);
  if (!INSTRUMENT_KEY.test(instrument)) throw new Error('The instrument must be 1–32 letters, digits, - or _ (e.g. SUS, NASA-TLX).');
  if (!(idColumn in csv.headers)) throw new Error('Pick the participant ID column.');
  if (!input.columns.length) throw new Error('Pick at least one score column.');
  if (input.columns.length > SURVEY_MAX_COLUMNS) throw new Error(`Pick at most ${SURVEY_MAX_COLUMNS} columns.`);
  if (csv.rows.length > SURVEY_MAX_ROWS) throw new Error(`The file has ${csv.rows.length} rows; the limit is ${SURVEY_MAX_ROWS}.`);
  const profile = profileColumns(csv);
  const idPii = profile[idColumn].pii;
  if (idPii) throw new Error(`"${csv.headers[idColumn]}" looks like personal data (${idPii}) and can't be the ID column.`);
  const seenIdx = new Set<number>();
  const columns: SurveyDatasetDraft['columns'] = {};
  const picked = input.columns.map((c, i) => {
    const info = profile[c.index];
    if (!info) throw new Error(`No column ${c.index + 1}.`);
    if (c.index === idColumn) throw new Error('The ID column is the row key; don\'t pick it as a score column.');
    if (seenIdx.has(c.index)) throw new Error(`"${info.header}" is picked twice.`);
    seenIdx.add(c.index);
    if (info.pii) throw new Error(`"${info.header}" looks like personal data (${info.pii}) and is never uploaded.`);
    if (c.type !== 'number' && c.type !== 'category') throw new Error(`Not a column type: ${String(c.type)}`);
    const label = (c.label ?? info.header).trim().slice(0, SURVEY_LABEL_MAX) || info.header.slice(0, SURVEY_LABEL_MAX);
    const key = columnKey(i);
    columns[key] = { label, type: c.type };
    return { key, index: c.index, type: c.type, header: info.header };
  });

  const report: SurveyBuildReport = { blankIds: [], invalidIds: [], duplicateIds: [], emptyRows: [], droppedCells: [] };
  const rows: Record<string, SurveyRow> = {};
  const seenIds = new Set<string>();
  csv.rows.forEach((r, n) => {
    const raw = r[idColumn];
    const id = normalizeParticipantId(raw);
    if (!id) { report.blankIds.push(n + 1); return; }
    if (!STORABLE_ID.test(id)) { report.invalidIds.push(raw.trim()); return; }
    if (seenIds.has(id)) { if (!report.duplicateIds.includes(id)) report.duplicateIds.push(id); return; }
    seenIds.add(id);
    const row: SurveyRow = {};
    for (const p of picked) {
      const value = r[p.index].trim();
      if (!value || MISSING_VALUE.test(value)) continue;
      if (p.type === 'number') {
        const num = parseSurveyNumber(value);
        if (Number.isFinite(num)) row[p.key] = num;
        else report.droppedCells.push({ id, column: p.header, value });
      } else if (value.length <= SURVEY_CELL_MAX) row[p.key] = value;
      else report.droppedCells.push({ id, column: p.header, value: `${value.slice(0, SURVEY_CELL_MAX)}…` });
    }
    if (Object.keys(row).length) rows[id] = row;
    else report.emptyRows.push(id);
  });
  if (!Object.keys(rows).length) throw new Error('No row has a valid participant ID and at least one value.');
  return { dataset: { name, instrument, columns, rows }, report };
}

/** A stored dataset, or null when it is malformed. Cells of an unknown column or the wrong type are dropped. */
export function parseSurveyDataset(v: unknown): SurveyDataset | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.name !== 'string' || typeof r.instrument !== 'string' || typeof r.by !== 'string'
    || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs) || !r.columns || typeof r.columns !== 'object' || !r.rows || typeof r.rows !== 'object') return null;
  const columns: SurveyDatasetDraft['columns'] = {};
  for (const [k, c] of Object.entries(r.columns as Record<string, unknown>)) {
    const col = c as Record<string, unknown> | null;
    if (col && typeof col.label === 'string' && (col.type === 'number' || col.type === 'category')) columns[k] = { label: col.label, type: col.type };
  }
  const rows: Record<string, SurveyRow> = {};
  for (const [id, raw] of Object.entries(r.rows as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const row: SurveyRow = {};
    for (const [k, cell] of Object.entries(raw)) {
      const t = columns[k]?.type;
      if ((t === 'number' && typeof cell === 'number') || (t === 'category' && typeof cell === 'string')) row[k] = cell;
    }
    rows[id] = row;
  }
  return { name: r.name, instrument: r.instrument, by: r.by, atMs: r.atMs, columns, rows };
}

// ---- Join with participants ------------------------------------------------------------------------------------------

export interface SurveyJoin<T> {
  /** One entry per normalized ID found on both sides, sorted by ID; `participants` keeps every run of that ID. */
  matched: { id: string; row: SurveyRow; participants: T[] }[];
  /** Survey IDs with no participant (normalized), sorted. */
  surveyOnly: string[];
  /** Participant IDs with no survey row (normalized), sorted. */
  participantOnly: string[];
}

/**
 * Joins survey rows (keyed by normalized ID) to participants (sessions, runs, …) on the normalized participant ID.
 * Both unmatched sides are returned for the "Unmatched IDs" list.
 */
export function joinSurvey<T>(rows: Readonly<Record<string, SurveyRow>>, participants: readonly T[], idOf: (p: T) => string): SurveyJoin<T> {
  const byId = new Map<string, T[]>();
  for (const p of participants) {
    const id = normalizeParticipantId(idOf(p));
    if (!id) continue;
    const list = byId.get(id);
    if (list) list.push(p);
    else byId.set(id, [p]);
  }
  const surveyIds = Object.keys(rows).map((k) => [k, normalizeParticipantId(k)] as const);
  const surveyNorm = new Set(surveyIds.map(([, n]) => n));
  const matched: SurveyJoin<T>['matched'] = [];
  const surveyOnly: string[] = [];
  for (const [key, id] of surveyIds) {
    const ps = byId.get(id);
    if (ps) matched.push({ id, row: rows[key], participants: ps });
    else surveyOnly.push(id);
  }
  const participantOnly = [...byId.keys()].filter((id) => !surveyNorm.has(id));
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  matched.sort((a, b) => cmp(a.id, b.id));
  return { matched, surveyOnly: surveyOnly.sort(cmp), participantOnly: participantOnly.sort(cmp) };
}
