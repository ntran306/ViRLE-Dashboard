// B9 analysis export: one CSV row per participant × module (M0–M4), the columns of DEV_TASKS §4.6, so the team can
// match the study data to surveys by participant ID. Pure: no React, no Firebase, no clock (the caller passes the
// dashboard version and the data time). The rules are written down in DATA_RULES.md ("Analysis export").
//
//   participant_id     Session.participantId, trimmed (the typed study ID once Unity A1 sends it)
//   run_ids            the participant's run ids, oldest first, ";"-joined
//   module             M0..M4: every participant gets all five rows, even for modules never started
//   completed          yes / no: the module is complete in any of the participant's runs (counting rules; a status
//                      override changes only the overall status, never a module)
//   active_minutes     Σ scene-visit durationSec in the module over the participant's runs / 60, 1 decimal; empty when
//                      the module has no visit. Pauses are NOT subtracted: the headset records them per run only
//                      (pauseCount, pausedTotalSec, no times), so they can't be put in a module, and scene durations
//                      are wall time (they include any pause inside the scene).
//   pre_first_pct      first-attempt pre-test % (B6: per question the lowest-seq visit, its first answer), from the
//   post_first_pct     participant's earliest run with a graded answer in that phase; 1 decimal; empty when none.
//                      Both filled = the participant is in the module's paired set.
//   m4_branch          M4 rows only, from the latest run that reached M4 (B3)
//   m4_version
//   end_reason         latest run: finished / new_participant / app_closed / headset_off (the recorded endReason), else
//                      still_running (computed status in progress, B4) or no_end_recorded (B7)
//   build              distinct run values, oldest run first, ";"-joined: build falls back to "1.0" (DEFAULT_BUILD);
//   headset_id         headset_id, personalization (yes/no) and llm_assistant (yes/no) stay empty when not recorded
//   personalization    (Unity A7)
//   llm_assistant
//   dashboard_version  the build of the dashboard that wrote the file (C5)
//   data_snapshot_utc  when the data was read (live: the last update), ISO 8601 UTC
//   m1_trade, m3_task, m4_scenario
//                      what they played at the module's choice, on that module's row, oldest run first and ";"-joined
//                      ("Drywall + Laborers" in one run; "Drywall (not finished)"); empty when they didn't get there
//   scene_repeats      visits to a scene of the module they had already opened in the same run
//   question_retries   graded questions of the module they answered more than once in one visit
import { endReason } from './endReason.ts';
import { toCsv, type CsvRow } from './csv.ts';
import { localDate } from './exportMeta.ts';
import { defaultConfig } from './config.ts';
import { choicesOf, pathOf, repeatsOf } from './sessionPath.ts';
import type { ModulesConfig, Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export const ANALYSIS_COLUMNS = [
  'participant_id', 'run_ids', 'module', 'completed', 'active_minutes', 'pre_first_pct', 'post_first_pct',
  'm4_branch', 'm4_version', 'end_reason', 'build', 'headset_id', 'personalization', 'llm_assistant',
  'dashboard_version', 'data_snapshot_utc', 'm1_trade', 'm3_task', 'm4_scenario', 'scene_repeats', 'question_retries',
] as const;

export type AnalysisColumn = (typeof ANALYSIS_COLUMNS)[number];
export type AnalysisRow = Record<AnalysisColumn, string | number | null>;

export interface AnalysisExportInput {
  /** The sessions to export (the caller picks the population: study only by default). */
  sessions: readonly Session[];
  dashboardVersion: string;
  /** When the data was read, epoch ms. */
  snapshotMs: number;
  config?: ModulesConfig;
}

/**
 * B7 end reason as a code, from the one end-reason rule the session page uses (`endReason` in endReason.ts), so the
 * export and the page always agree. `nowMs` = the data time (the same clock the status was computed with).
 * finished / new_participant / app_closed / headset_off → that value; any other recorded value → as sent;
 * running → still_running; crash → crash (only with heartbeat data, Unity A5); no end → no_end_recorded.
 */
export function endReasonCode(s: Session, nowMs: number): string {
  const e = endReason(s, nowMs);
  switch (e.kind) {
    case 'running': return 'still_running';
    case 'no_end': return 'no_end_recorded';
    case 'other': return s.endReason?.trim() ?? 'other';
    default: return e.kind;
  }
}

const round1 = (v: number): number => Math.round(v * 10) / 10;
const yesNo = (v: boolean | undefined): string | null => (v === undefined ? null : v ? 'yes' : 'no');
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' });

/** Distinct non-empty values in order, ";"-joined; null when none. */
function distinct(values: readonly (string | null | undefined)[]): string | null {
  const out = [...new Set(values.filter((v): v is string => v !== null && v !== undefined && v !== ''))];
  return out.length ? out.join(';') : null;
}

/** Sessions grouped by trimmed participant ID, each group oldest run first; groups in natural ID order (User2 < User10). */
export function groupByParticipant(sessions: readonly Session[]): [string, Session[]][] {
  const groups = new Map<string, Session[]>();
  for (const s of sessions) {
    const id = s.participantId.trim() || 'unknown';
    const list = groups.get(id);
    if (list) list.push(s); else groups.set(id, [s]);
  }
  for (const list of groups.values()) list.sort((a, b) => a.startedMs - b.startedMs || cmp(a.runId, b.runId));
  return [...groups].sort(([a], [b]) => collator.compare(a, b) || cmp(a, b));
}

export function analysisRows(input: AnalysisExportInput): AnalysisRow[] {
  const snapshot = new Date(input.snapshotMs).toISOString();
  const config = input.config ?? defaultConfig;
  const rows: AnalysisRow[] = [];
  for (const [participant, runs] of groupByParticipant(input.sessions)) {
    const latest = runs[runs.length - 1];
    const common = {
      participant_id: participant,
      run_ids: runs.map((s) => s.runId).join(';'),
      end_reason: endReasonCode(latest, input.snapshotMs),
      build: distinct(runs.map((s) => s.build)),
      headset_id: distinct(runs.map((s) => s.headsetId)),
      personalization: distinct(runs.map((s) => yesNo(s.personalization))),
      llm_assistant: distinct(runs.map((s) => yesNo(s.llmAssistant))),
      dashboard_version: input.dashboardVersion,
      data_snapshot_utc: snapshot,
    };
    const paths = runs.map((s) => pathOf(s, config));
    const picks = paths.map(choicesOf), repeats = paths.map(repeatsOf);
    for (const m of STUDY_MODULES) {
      const total = (key: 'scenes' | 'questions') => (visits.length ? repeats.reduce((n, r) => n + (r[m]?.[key] ?? 0), 0) : null);
      const visits = runs.flatMap((s) => (s.modules[m] ? [s.modules[m]] : []));
      const firstPre = visits.find((v) => v.pre?.pct != null)?.pre?.pct;
      const firstPost = visits.find((v) => v.post?.pct != null)?.post?.pct;
      const m4Run = m === 'M4' ? [...runs].reverse().find((s) => s.modules.M4) : undefined;
      rows.push({
        ...common,
        module: m,
        completed: visits.some((v) => v.completed) ? 'yes' : 'no',
        active_minutes: visits.length ? round1(visits.reduce((sum, v) => sum + v.activeSec, 0) / 60) : null,
        pre_first_pct: firstPre != null ? round1(firstPre) : null,
        post_first_pct: firstPost != null ? round1(firstPost) : null,
        m4_branch: m4Run?.m4Branch ?? null,
        m4_version: m4Run?.m4Version ?? null,
        m1_trade: m === 'M1' ? distinct(picks.map((p) => p.m1)) : null,
        m3_task: m === 'M3' ? distinct(picks.map((p) => p.m3)) : null,
        m4_scenario: m === 'M4' ? distinct(picks.map((p) => p.m4)) : null,
        scene_repeats: total('scenes'),
        question_retries: total('questions'),
      });
    }
  }
  return rows;
}

/** The analysis CSV text (no BOM: the download adds it, like every other CSV). */
export function analysisCsv(input: AnalysisExportInput): string {
  return toCsv(ANALYSIS_COLUMNS, analysisRows(input) as unknown as CsvRow[]);
}

/** `virle_analysis_<YYYY-MM-DD>_<study|all>.csv`, the date in local time like every export. */
export function analysisFileName(dateMs: number, dev: boolean): string {
  return `virle_analysis_${localDate(dateMs)}_${dev ? 'all' : 'study'}.csv`;
}

/** A frozen dataset's CSV, downloaded again: `virle_analysis_frozen_<id>.csv`. */
export function frozenFileName(id: string): string {
  return `virle_analysis_frozen_${id.replace(/[^A-Za-z0-9_-]/g, '-')}.csv`;
}

/**
 * JSON with every object's keys sorted (arrays keep their order), for a hash that doesn't depend on key order:
 * rawSha256 of a frozen dataset = SHA-256 of stableJson(the raw `virle` snapshot). Same value rules as JSON.stringify
 * (undefined / functions dropped in objects, null in arrays; non-finite numbers → null).
 */
export function stableJson(v: unknown): string {
  return JSON.stringify(sortKeys(v)) ?? 'null';
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v === null || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) out[k] = sortKeys((v as Record<string, unknown>)[k]);
  return out;
}
