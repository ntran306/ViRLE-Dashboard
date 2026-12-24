// schemaVersion 3 event log and participant index (PLAN §15 #6–7, §15.2 #1, §15.3 #3). Pure: no React, no Firebase.
// Both are loaded on demand (src/data/events.ts), never through the live virle/ listener.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * Keyed children of a Firebase value. The "000001", "000002"… keys of `virleEvents/<runId>` (and the "1", "2"… keys of
 * `tries`) may come back from `val()` as an ARRAY (index 0 null, holes null) or as a sparse object: both read the same.
 */
export function keyedChildren(v: unknown): [string, unknown][] {
  if (Array.isArray(v)) return v.flatMap((x, i): [string, unknown][] => (x === null || x === undefined ? [] : [[String(i), x]]));
  return isObj(v) ? Object.entries(v) : [];
}

export interface EventRec {
  /** The key's number (= `seq` when the headset wrote it right). */
  seq: number;
  event: string;
  module?: string; scene?: string; sceneRow?: string; sceneAttempt?: number;
  /** Headset clock and Firebase server time, epoch ms. */
  headsetMs?: number; serverMs?: number;
  participantId?: string;
  /** App build that wrote the event. */
  build?: string;
  data: Obj;
}

/** `virleEvents/<runId>` → events sorted by seq. Entries that are not objects or have no numeric key are dropped. */
export function parseEvents(raw: unknown): EventRec[] {
  return keyedChildren(raw).flatMap(([key, v]): EventRec[] => {
    const seq = /^\d+$/.test(key) ? Number(key) : num(isObj(v) ? v.seq : undefined);
    if (!isObj(v) || seq === undefined) return [];
    return [{
      seq,
      event: str(v.event) ?? 'unknown',
      ...(str(v.module) ? { module: str(v.module) } : {}),
      ...(str(v.scene) ? { scene: str(v.scene) } : {}),
      ...(str(v.sceneRow) ? { sceneRow: str(v.sceneRow) } : {}),
      ...(num(v.sceneAttempt) !== undefined ? { sceneAttempt: num(v.sceneAttempt) } : {}),
      ...(num(v.headsetMs) !== undefined ? { headsetMs: num(v.headsetMs) } : {}),
      ...(num(v.serverMs) !== undefined ? { serverMs: num(v.serverMs) } : {}),
      ...(str(v.participantId) ? { participantId: str(v.participantId) } : {}),
      ...(str(v.build) ? { build: str(v.build) } : {}),
      data: isObj(v.data) ? v.data : {},
    }];
  }).sort((a, b) => a.seq - b.seq);
}

export interface EventGaps {
  /** The highest seq expected: max(run-row eventCount, highest seq seen). */
  expected: number;
  have: number;
  /** Seqs 1..expected with no event (C2 gap check). */
  missing: number[];
}

/** C2 for events: which seqs between 1 and max(eventCount, highest seen) never arrived. */
export function eventGaps(events: readonly EventRec[], eventCount?: number): EventGaps {
  const seen = new Set(events.map((e) => e.seq));
  const expected = Math.max(eventCount ?? 0, ...events.map((e) => e.seq), 0);
  const missing: number[] = [];
  for (let q = 1; q <= expected; q++) if (!seen.has(q)) missing.push(q);
  return { expected, have: seen.size, missing };
}

/** "3, 7–9, 12": a compact list of seq numbers. */
export function seqRanges(seqs: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < seqs.length; i++) {
    let j = i;
    while (j + 1 < seqs.length && seqs[j + 1] === seqs[j] + 1) j++;
    out.push(j > i ? `${seqs[i]}–${seqs[j]}` : String(seqs[i]));
    i = j;
  }
  return out.join(', ');
}

/** One `virleParticipants/<id>/runs/<runId>` entry. */
export interface IndexEntry {
  runId: string; startedMs?: number; resumeOf?: string; devTrial?: boolean;
  build?: string; headsetId?: string; site?: string;
}

/** `virleParticipants/<id>` (or its `runs` child) → index entries sorted by start, then runId. */
export function parseParticipantIndex(raw: unknown): IndexEntry[] {
  const runs = isObj(raw) && 'runs' in raw ? raw.runs : raw;
  return keyedChildren(runs).flatMap(([runId, v]): IndexEntry[] => {
    if (!isObj(v)) return [];
    return [{
      runId,
      ...(num(v.startedAtMs) !== undefined ? { startedMs: num(v.startedAtMs) } : {}),
      ...(str(v.resumeOf) ? { resumeOf: str(v.resumeOf) } : {}),
      ...(typeof v.devTrial === 'boolean' ? { devTrial: v.devTrial } : {}),
      ...(str(v.build) ? { build: str(v.build) } : {}),
      ...(str(v.headsetId) ? { headsetId: str(v.headsetId) } : {}),
      ...(str(v.site) ? { site: str(v.site) } : {}),
    }];
  }).sort((a, b) => (a.startedMs ?? 0) - (b.startedMs ?? 0) || (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0));
}

/** A 6-digit study ID SNNNNC: site 1–8 + 4-digit serial + Luhn check digit over the first 5 (PLAN §15.3 #1, #6). */
export function isValidStudyId(id: string): boolean {
  if (!/^[1-8][0-9]{5}$/.test(id)) return false;
  return luhnCheckDigit(id.slice(0, 5)) === Number(id[5]);
}

/** Standard mod-10 Luhn check digit of a digit string (double every second digit from the rightmost one). */
export function luhnCheckDigit(payload: string): number {
  let sum = 0;
  for (let i = 0; i < payload.length; i++) {
    let d = Number(payload[payload.length - 1 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

/** Researcher and test codes (never real study IDs: both fail the site rule). */
export const TEST_CODE = '999999';
export const RESEARCHER_CODE = '000000';
