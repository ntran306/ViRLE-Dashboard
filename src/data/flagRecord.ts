// The flag record shape (PLAN.md §12.2), parsing and display text. No Firebase imports, so pages and the analysis
// can use it without loading the SDK.
import type { DevTrialFlag } from '../model/studyFilter.ts';

/** Why a run is excluded (C3). Only with `devTrial: true`; the rules refuse any other value. */
export const FLAG_REASONS = ['dev_trial', 'pilot', 'withdrew', 'duplicate'] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

export const isFlagReason = (v: unknown): v is FlagReason => (FLAG_REASONS as readonly unknown[]).includes(v);

/** dashboardFlags/<runId> and each dashboardFlagHistory/<runId>/<entryId>. */
export interface FlagRecord extends DevTrialFlag {
  devTrial: boolean;
  /** Email of the signed-in reader who set it (the rules check it). */
  by: string;
  /** Server time, epoch ms. */
  atMs: number;
  /** ≤ 200 characters. */
  note?: string;
  /** Exclusion reason; only on dev-trial flags. Flags written before 2026-12-11 have none. */
  reason?: FlagReason;
}

export const NOTE_MAX = 200;

/** A valid record, or null (missing fields, wrong types). */
export function parseFlagRecord(v: unknown): FlagRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.devTrial !== 'boolean' || typeof r.by !== 'string' || typeof r.atMs !== 'number' || !Number.isFinite(r.atMs)) return null;
  return {
    devTrial: r.devTrial, by: r.by, atMs: r.atMs,
    ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}),
    ...(r.devTrial && isFlagReason(r.reason) ? { reason: r.reason } : {}),
  };
}
