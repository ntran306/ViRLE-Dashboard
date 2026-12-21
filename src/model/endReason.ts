// B7 end reason (DEV_TASKS_PLAN §4.5): how a session ended, from the run row's `endReason` and its activity. Pure: no
// React, no Firebase. Never guesses: "headset off" only when the headset says so, "crash" only with heartbeat data
// (`lastHeartbeatAtMs`, Unity A5); every run without either reads "no end recorded" (or "still running").
import type { Session } from './types.ts';

export type EndKind = 'finished' | 'new_participant' | 'app_closed' | 'headset_off' | 'crash' | 'no_end' | 'running' | 'other';

export interface EndInfo {
  kind: EndKind;
  /** "finished", "app closed", … ("other": the headset's own value, `_` read as spaces). */
  label: string;
  /** The time shown with it: the last heartbeat when the run has heartbeat data, else the last activity. */
  lastMs?: number;
  lastSource: 'heartbeat' | 'activity';
  /** schemaVersion 3 `endRecordedBy`: "live" (the app wrote it as it ended) or "next_launch" (written at the next start). */
  recordedBy?: 'live' | 'next_launch';
}

/** A heartbeat older than this (and no end recorded) reads as a crash. Tunable; the headset beats every 30 s. */
export const HEARTBEAT_STOP_MS = 2 * 60_000;

const RECORDED: Record<string, { kind: EndKind; label: string }> = {
  finished: { kind: 'finished', label: 'finished' },
  new_participant: { kind: 'new_participant', label: 'new participant' },
  app_closed: { kind: 'app_closed', label: 'app closed' },
  headset_off: { kind: 'headset_off', label: 'headset off / asleep' },
  // schemaVersion 3: the next launch found the run open with no pause / off / quit after its last heartbeat.
  crash: { kind: 'crash', label: 'crash' },
};

export const END_LABELS: Record<Exclude<EndKind, 'other'>, string> = {
  finished: 'finished', new_participant: 'new participant', app_closed: 'app closed', headset_off: 'headset off / asleep',
  crash: 'crash', no_end: 'no end recorded', running: 'still running',
};

export type EndReasonInput = Pick<Session, 'endReason' | 'status' | 'override' | 'lastActivityMs' | 'lastHeartbeatMs'> & Partial<Pick<Session, 'endRecordedBy'>>;

/** "crash (recorded at next launch)": the label with who recorded it, when that is next_launch. */
export function endLabel(e: EndInfo): string {
  return e.recordedBy === 'next_launch' ? `${e.label} (recorded at next launch)` : e.label;
}

/**
 * First match wins. `nowMs` = the time the status was computed (Dataset.loadedAtMs), so both agree.
 *
 * | # | Condition                                                                 | kind            |
 * |---|---------------------------------------------------------------------------|-----------------|
 * | 1 | run `endReason` is finished / new_participant / app_closed / headset_off / crash | that      |
 * | 2 | run `endReason` is any other non-empty value                              | other (as sent) |
 * | 3 | `lastHeartbeatMs` and nowMs − lastHeartbeatMs ≤ HEARTBEAT_STOP_MS          | running         |
 * | 4 | `lastHeartbeatMs` (stopped > 2 min, no end recorded)                      | crash           |
 * | 5 | computed status (before any override) is `in_progress` (B4)               | running         |
 * | 6 | otherwise (no end, no heartbeat data: every run before A5)                | no_end          |
 *
 * With heartbeat data the heartbeat decides (rules 3–4), even inside B4's 30-minute activity window; without it, only
 * the B4 status can say "still running". The end reason is read from the RUN row only: the open scene row of a crashed
 * run stays `app_closed` (§15.2 #2). Rules 1–2 also carry `endRecordedBy` (live / next_launch) as `recordedBy`.
 */
export function endReason(s: EndReasonInput, nowMs: number): EndInfo {
  const hb = s.lastHeartbeatMs;
  const last = hb !== undefined
    ? { lastMs: hb, lastSource: 'heartbeat' as const }
    : { ...(s.lastActivityMs !== undefined ? { lastMs: s.lastActivityMs } : {}), lastSource: 'activity' as const };
  const raw = s.endReason?.trim();
  if (raw) {
    const known = RECORDED[raw];
    const rb = s.endRecordedBy;
    const by: Pick<EndInfo, 'recordedBy'> = rb === 'live' || rb === 'next_launch' ? { recordedBy: rb } : {};
    return known ? { ...known, ...last, ...by } : { kind: 'other', label: raw.replace(/_/g, ' '), ...last, ...by };
  }
  if (hb !== undefined) {
    return nowMs - hb <= HEARTBEAT_STOP_MS
      ? { kind: 'running', label: END_LABELS.running, ...last }
      : { kind: 'crash', label: END_LABELS.crash, ...last };
  }
  const computed = s.override?.statusOriginal ?? s.status;
  if (computed === 'in_progress') return { kind: 'running', label: END_LABELS.running, ...last };
  return { kind: 'no_end', label: END_LABELS.no_end, ...last };
}
