// What "Freeze dataset" (C5) writes, built without Firebase: the analysis CSV of every study session (the B9 export,
// no other filters), the SHA-256 of the raw snapshot in a stable key order, and the versions. The writer is
// src/data/frozen.ts (loaded only when the freeze is saved, so a fixture build never loads Firebase).
import type { FreezeInput } from '../data/frozen.ts';
import { analysisCsv, groupByParticipant, stableJson, STUDY_MODULES, type Session } from '../model/index.ts';

/** SHA-256 of `text` (UTF-8) as 64 lower-case hex digits (Web Crypto; same as sha256Hex in src/data/frozen.ts). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface FreezeSource {
  /** The study sessions (status overrides and flags applied), before any other filter. */
  sessions: readonly Session[];
  /** The raw `virle` value the sessions were normalized from. */
  raw: unknown;
  snapshotMs: number;
  dashboardVersion: string;
  rulesVersion: string;
}

export interface FreezePlan extends FreezeInput { participants: number; rows: number }

export async function buildFreezeInput(src: FreezeSource): Promise<FreezePlan> {
  const csv = analysisCsv({ sessions: src.sessions, dashboardVersion: src.dashboardVersion, snapshotMs: src.snapshotMs });
  const participants = groupByParticipant(src.sessions).length;
  return {
    dashboardVersion: src.dashboardVersion,
    rulesVersion: src.rulesVersion,
    rawSha256: await sha256Hex(stableJson(src.raw)),
    analysisCsv: csv,
    participants,
    rows: participants * STUDY_MODULES.length,
  };
}
