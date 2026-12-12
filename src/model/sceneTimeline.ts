// B2 scene timeline table (DEV_TASKS_PLAN §2): one row per scene visit, times in America/New_York ("ET", the study
// site) and in UTC. Pure: no React, no Firebase. A visit without `endedAtMs` reads "no exit logged": its exit time and
// minutes are never guessed (not from durationSec, the next visit or the last activity).
import type { EffStatus, ModuleId, Session } from './types.ts';

export const STUDY_TIME_ZONE = 'America/New_York';
export const NO_EXIT = 'no exit logged';

const etParts = new Intl.DateTimeFormat('en-US', {
  timeZone: STUDY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function parts(ms: number): Record<string, string> {
  return Object.fromEntries(etParts.formatToParts(ms).map((p) => [p.type, p.value]));
}

/** "2026-11-30 17:14:53 ET" (EST or EDT, whichever applies on that day). */
export function etDateTime(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} ET`;
}

/** "17:14:53 ET". */
export function etClockSec(ms: number): string {
  const p = parts(ms);
  return `${p.hour}:${p.minute}:${p.second} ET`;
}

/** "17:14 ET". */
export function etClock(ms: number): string {
  const p = parts(ms);
  return `${p.hour}:${p.minute} ET`;
}

/** "2026-11-30" in ET (the day a session ran, at the study site). */
export function etDay(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

export interface TimelineRow {
  sceneVisitId: string;
  /** The visit's scene `seq` (the "#" on the session page). */
  seq: number;
  scene: string; module: ModuleId; attempt: number; entry: string; status: EffStatus;
  enteredMs: number;
  /** Absent: no exit logged. */
  leftMs?: number;
  /** (left − entered) / 60, 1 decimal; null when no exit is logged. */
  minutes: number | null;
  enteredEt: string; leftEt: string;
  enteredUtc: string; leftUtc: string;
}

/** One row per scene visit, in seq order. ET/UTC text of a missing exit is NO_EXIT / "" (UTC stays machine-readable). */
export function sceneTimelineRows(s: Pick<Session, 'sceneVisits'>): TimelineRow[] {
  return s.sceneVisits.map((v): TimelineRow => {
    const left = v.endedMs;
    return {
      sceneVisitId: v.sceneVisitId, seq: v.seq, scene: v.scene, module: v.module, attempt: v.sceneAttempt,
      entry: v.entry.replace(/_/g, ' '), status: v.status,
      enteredMs: v.startedMs,
      ...(left !== undefined ? { leftMs: left } : {}),
      minutes: left !== undefined ? Math.round(Math.max(0, left - v.startedMs) / 6000) / 10 : null,
      enteredEt: etDateTime(v.startedMs), leftEt: left !== undefined ? etDateTime(left) : NO_EXIT,
      enteredUtc: new Date(v.startedMs).toISOString(), leftUtc: left !== undefined ? new Date(left).toISOString() : '',
    };
  });
}

/** CSV columns of the timeline table (one row per scene visit): both ET and UTC. */
export const TIMELINE_CSV_COLUMNS = [
  'runId', 'participantId', 'seq', 'scene', 'module', 'attempt', 'entry', 'status',
  'enteredEt', 'leftEt', 'enteredUtc', 'leftUtc', 'minutes', 'sceneVisitId',
] as const;

export function timelineCsvRows(s: Pick<Session, 'runId' | 'participantId' | 'sceneVisits'>): Record<(typeof TIMELINE_CSV_COLUMNS)[number], unknown>[] {
  return sceneTimelineRows(s).map((r) => ({
    runId: s.runId, participantId: s.participantId, seq: r.seq, scene: r.scene, module: r.module, attempt: r.attempt,
    entry: r.entry, status: r.status, enteredEt: r.enteredEt, leftEt: r.leftEt, enteredUtc: r.enteredUtc, leftUtc: r.leftUtc,
    minutes: r.minutes, sceneVisitId: r.sceneVisitId,
  }));
}
