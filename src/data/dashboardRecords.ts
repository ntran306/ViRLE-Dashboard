// Shapes, limits and parsers of the dashboard-owned records under dashboard/ (DEV_TASKS_PLAN §7). No Firebase
// imports, so pages and the analysis can use them without loading the SDK. The writers are src/data/notes.ts,
// src/data/frozen.ts and src/data/surveys.ts; database.rules.json enforces the same limits on the server.
// The survey dataset itself (columns, rows) is pure model: src/model/survey.ts.

/** A push id as the SDK makes it (and as the rules require for note, dataset and history keys). */
export const PUSH_ID = /^[-A-Za-z0-9_]{20}$/;
/** Run ids never contain . # $ [ ] or /; a bad id must never become a different path. */
export const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;

// ---- Notes: dashboard/notes/<runId>/<noteId>, write-once (D2) ------------------------------------------------------

export const NOTE_TEXT_MAX = 1000;

export interface NoteRecord {
  /** 1–1000 characters, trimmed by the writer. */
  text: string;
  /** Email of the signed-in reader (the rules check it). */
  by: string;
  /** Server time, epoch ms. */
  atMs: number;
}

export function parseNoteRecord(v: unknown): NoteRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.text !== 'string' || !r.text || typeof r.by !== 'string' || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs)) return null;
  return { text: r.text, by: r.by, atMs: r.atMs };
}

export interface Note extends NoteRecord { id: string }

/** The notes of one run (dashboard/notes/<runId>), oldest first; malformed entries are skipped. */
export function parseNotes(raw: unknown): Note[] {
  if (!raw || typeof raw !== 'object') return [];
  // Push ids sort by creation time.
  return Object.keys(raw).sort().flatMap((id) => {
    const n = parseNoteRecord((raw as Record<string, unknown>)[id]);
    return n ? [{ id, ...n }] : [];
  });
}

/** Every run's notes (dashboard/notes), keyed by runId; runs with no valid note are left out. */
export function parseAllNotes(raw: unknown): Map<string, Note[]> {
  const out = new Map<string, Note[]>();
  if (raw && typeof raw === 'object') {
    for (const [runId, v] of Object.entries(raw)) {
      const notes = parseNotes(v);
      if (notes.length) out.set(runId, notes);
    }
  }
  return out;
}

// ---- Frozen datasets: dashboard/frozen/<YYYY-MM-DD>_<pushId>, write-once (C5) --------------------------------------

/** The rules cap the CSV at this many characters (≈ 2 MB); a CSV today is about 100 KB. */
export const FROZEN_CSV_MAX = 2_000_000;
export const FROZEN_VERSION_MAX = 100;
export const SHA256_HEX = /^[0-9a-f]{64}$/;
export const FROZEN_ID = /^[0-9]{4}-[0-9]{2}-[0-9]{2}_[-A-Za-z0-9_]{20}$/;

export interface FrozenRecord {
  by: string;
  atMs: number;
  /** `__APP_VERSION__` of the build that froze it, e.g. "0.3.0+abfb319 2026-12-11". */
  dashboardVersion: string;
  /** DATA_RULES.md version the analysis followed, e.g. "2026-12-11". */
  rulesVersion: string;
  /** SHA-256 (hex) of the raw snapshot the analysis was built from; the raw JSON itself is not copied. */
  rawSha256: string;
  /** The analysis CSV, byte for byte as exported. */
  analysisCsv: string;
}

export function parseFrozenRecord(v: unknown): FrozenRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const strings = [r.by, r.dashboardVersion, r.rulesVersion, r.rawSha256, r.analysisCsv];
  if (strings.some((s) => typeof s !== 'string') || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs)) return null;
  return {
    by: r.by as string, atMs: r.atMs, dashboardVersion: r.dashboardVersion as string, rulesVersion: r.rulesVersion as string,
    rawSha256: r.rawSha256 as string, analysisCsv: r.analysisCsv as string,
  };
}

export interface Frozen extends FrozenRecord { id: string }

/** dashboard/frozen, newest first (ids start with the date, then a push id). */
export function parseFrozenList(raw: unknown): Frozen[] {
  if (!raw || typeof raw !== 'object') return [];
  return Object.keys(raw).sort().reverse().flatMap((id) => {
    const f = parseFrozenRecord((raw as Record<string, unknown>)[id]);
    return f ? [{ id, ...f }] : [];
  });
}

// ---- Active survey per instrument: dashboard/surveyActive/<instrument> + write-once history (D4) --------------------

/** Instrument names double as keys, e.g. SUS, UEQ, NASA-TLX. */
export const INSTRUMENT = /^[A-Za-z0-9_-]{1,32}$/; // = INSTRUMENT_KEY in src/model/survey.ts (tested)
export const POINTER_NOTE_MAX = 200;

export interface SurveyPointer {
  /** A dataset under dashboard/surveys whose instrument is this key (the rules check it). */
  datasetId: string;
  by: string;
  atMs: number;
  note?: string;
}

export function parseSurveyPointer(v: unknown): SurveyPointer | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.datasetId !== 'string' || typeof r.by !== 'string' || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs)) return null;
  return { datasetId: r.datasetId, by: r.by, atMs: r.atMs, ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}) };
}

/** dashboard/surveyActive, keyed by instrument. */
export function parseSurveyPointers(raw: unknown): Map<string, SurveyPointer> {
  const out = new Map<string, SurveyPointer>();
  if (raw && typeof raw === 'object') {
    for (const [instrument, v] of Object.entries(raw)) {
      const p = parseSurveyPointer(v);
      if (p) out.set(instrument, p);
    }
  }
  return out;
}

/** dashboard/surveyActiveHistory/<instrument>, oldest first. */
export function parseSurveyPointerHistory(raw: unknown): SurveyPointer[] {
  if (!raw || typeof raw !== 'object') return [];
  return Object.keys(raw).sort().flatMap((k) => {
    const p = parseSurveyPointer((raw as Record<string, unknown>)[k]);
    return p ? [p] : [];
  });
}
