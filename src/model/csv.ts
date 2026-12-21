// CSV export of the filtered data (PLAN.md §5 /export): one row per record, ids as join keys,
// non-scalar values JSON-encoded. RFC 4180 quoting, CRLF line ends. Pure: the download/BOM lives in the UI.
import { endReason } from './endReason.ts';
import { sessionLabelChips, type LabelData } from './labels.ts';
import type { StudyDecision } from './studyFilter.ts';
import type { Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

/** Study / dev-trial decision per run (Analysis.study); without it every session is exported as study data. */
export type StudyLookup = (runId: string) => StudyDecision;

export type CsvName = 'sessions.csv' | 'module_visits.csv' | 'scene_visits.csv' | 'answers.csv' | 'tasks.csv' | 'metrics.csv' | 'session_notes.csv' | 'session_labels.csv';
/** A researcher note (dashboard/notes/<runId>/<noteId>, D2); the same fields as src/data/dashboardRecords.ts `Note`. */
export interface CsvNote { text: string; by: string; atMs: number }
/**
 * `nowMs`: when the status was computed (Dataset.loadedAtMs), for the B7 end reason; without it a stopped heartbeat
 * always reads as a crash. `notes`: researcher notes by runId, oldest first (none when the notes can't be read).
 */
export interface CsvOptions { nowMs?: number; notes?: ReadonlyMap<string, readonly CsvNote[]>; labels?: LabelData }
export type CsvRow = Record<string, unknown>;

/** Spreadsheet formula prefixes; a string cell starting with one is prefixed with ' so Excel won't evaluate it. */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(v: unknown): string {
  let s: string;
  if (v === null || v === undefined) s = '';
  else if (typeof v === 'string') s = FORMULA_START.test(v) ? `'${v}` : v;
  else if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : '';
  else if (typeof v === 'boolean') s = v ? 'true' : 'false';
  else s = JSON.stringify(v) ?? '';
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(columns: readonly string[], rows: readonly CsvRow[]): string {
  const lines = [columns.map(csvCell).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c])).join(','));
  return lines.join('\r\n') + '\r\n';
}

const iso = (ms: number | undefined): string | undefined => (ms === undefined ? undefined : new Date(ms).toISOString());

export const CSV_COLUMNS: Record<CsvName, readonly string[]> = {
  'sessions.csv': [
    'runId', 'participantId', 'environment', 'status', 'endReason', 'orphan', 'startedUtc', 'endedUtc', 'startedMs', 'endedMs',
    'durationSec', 'pauseCount', 'pausedTotalSec', 'sceneVisits', 'lastScene', ...STUDY_MODULES.map((m) => `${m}_state`),
    'recordedStatus', 'lastActivityUtc', 'm4Version', 'm4Branch', 'missingRows',
    'devTrial', 'flaggedBy', 'flaggedAtUtc', 'statusOriginal', 'statusOverride', 'statusSetBy', 'statusSetAtUtc',
    'endReasonLabel', 'lastHeartbeatUtc', 'notes',
    'build', 'headsetId', 'personalization', 'llmAssistant', 'labels',
    'schemaVersion', 'participantIdSource', 'headsetDevTrial', 'resumeOf', 'site', 'course', 'endRecordedBy', 'eventCount',
    'm4QuestionsVersion', 'buildCode', 'devBuild', 'deviceModel',
  ],
  'module_visits.csv': [
    'runId', 'module', 'state', 'completed', 'completedSource', 'startedUtc', 'endedUtc', 'activeSec', 'wallSec',
    'requiredMissing', 'optionalDone', 'preCorrect', 'preGraded', 'prePct', 'postCorrect', 'postGraded', 'postPct',
    'deltaPct', 'gain', 'replays', 'sceneVisits', 'lastScene', 'm4Version', 'm4Branch',
  ],
  'scene_visits.csv': [
    'sceneVisitId', 'runId', 'groupKey', 'participantId', 'environment', 'seq', 'module', 'scene', 'sceneAttempt',
    'previousAttempt', 'entry', 'rawStatus', 'status', 'endReason', 'startedUtc', 'endedUtc', 'durationSec',
    'lastActivityUtc', 'answers', 'tasks', 'metrics', 'results',
  ],
  'answers.csv': [
    'runId', 'sceneVisitId', 'module', 'scene', 'seq', 'questionId', 'phase', 'questionText', 'choice', 'choiceText',
    'correct', 'graded', 'attempts', 'finalChoice', 'order', 'tSec', 'utc', 'retries', 'attempt', 'tries',
  ],
  'tasks.csv': ['runId', 'sceneVisitId', 'module', 'scene', 'taskId', 'durationSec', 'success', 'attempts', 'order', 'tSec', 'extra', 'errors', 'firstCorrectSec'],
  'metrics.csv': ['runId', 'sceneVisitId', 'module', 'scene', 'key', 'value'],
  'session_notes.csv': ['runId', 'participantId', 'atUtc', 'by', 'text'],
  'session_labels.csv': ['runId', 'participant', 'labelId', 'labelName', 'on', 'by', 'atUtc'],
};

/**
 * `devTrial` is the label in effect (automatic rule or flag); `flaggedBy` / `flaggedAtUtc` are set only when a
 * manual flag (dashboardFlags/, PLAN.md §12) decided it.
 * `status` is the overall status in effect, after a status override (dashboardStatus/); `statusOriginal` is always
 * what the counting rules give, `statusOverride` the status set by hand (empty when none), `statusSetBy` /
 * `statusSetAtUtc` who set it. Module columns always carry the recorded values (there are no module overrides).
 * `recordedStatus` is the headset's own run status (B4); `m4Version` / `m4Branch` the M4 layout and branch (B3, M4 rows
 * only in module_visits.csv); `missingRows` the scene rows missing for the run (C2).
 * `endReason` is the headset's raw value, `endReasonLabel` the B7 label (endReason.ts: finished, app closed, no end
 * recorded, still running, …). `notes` joins the run's researcher notes with "; " (D2); session_notes.csv has one row
 * per note (no note id: push ids start with "-", which the formula guard would turn into "'-…").
 * `labels` (PLAN §14, `opts.labels`; empty when labels can't be read) joins the names of the session's custom labels
 * with "; " (labels switched on whose def exists, archived ones included, as the chips show them). session_labels.csv
 * has one row per current assignment record of the session (switched on or off; defs that no longer exist are left
 * out), live labels first, by name: labelId (a push id, so it keeps the formula guard's leading '), labelName, on, who
 * set it and when. Labels never change any other column.
 * `build` is the run's app build ("1.0" when not recorded); `headsetId`, `personalization`, `llmAssistant` are
 * empty until Unity A7 sends them.
 * schemaVersion 3 run-row columns (empty on older runs): `participantIdSource` (typed / test_code / none / editor),
 * `headsetDevTrial` (the headset's own mark, not the dashboard flag), `resumeOf`, `site`, `course`, `endRecordedBy`
 * (live / next_launch), `eventCount`, `m4QuestionsVersion` (empty = built-in questions), `buildCode`, `devBuild` (info
 * only), `deviceModel`. answers.csv `attempt` / `tries` (run-wide try numbers, "#1 b ✗; #2 c ✓"), tasks.csv `errors` /
 * `firstCorrectSec` (A4 / A8).
 */
export function csvRows(sessions: readonly Session[], study?: StudyLookup, opts: CsvOptions = {}): Record<CsvName, CsvRow[]> {
  const out: Record<CsvName, CsvRow[]> = {
    'sessions.csv': [], 'module_visits.csv': [], 'scene_visits.csv': [], 'answers.csv': [], 'tasks.csv': [], 'metrics.csv': [],
    'session_notes.csv': [], 'session_labels.csv': [],
  };
  const nowMs = opts.nowMs ?? Number.POSITIVE_INFINITY;
  for (const s of sessions) {
    const d = study?.(s.runId);
    const flag = d?.source === 'flag' ? d.flag : undefined;
    const notes = opts.notes?.get(s.runId) ?? [];
    const chips = opts.labels ? sessionLabelChips(s.runId, opts.labels) : [];
    out['sessions.csv'].push({
      runId: s.runId, participantId: s.participantId, environment: s.environment, status: s.status, endReason: s.endReason,
      orphan: s.orphan, startedUtc: iso(s.startedMs), endedUtc: iso(s.endedMs), startedMs: s.startedMs, endedMs: s.endedMs,
      durationSec: s.durationSec, pauseCount: s.pauseCount, pausedTotalSec: s.pausedTotalSec,
      sceneVisits: s.sceneVisits.length, lastScene: s.lastScene,
      ...Object.fromEntries(STUDY_MODULES.map((m) => [`${m}_state`, s.modules[m]?.state ?? 'not_started'])),
      recordedStatus: s.recordedStatus, lastActivityUtc: iso(s.lastActivityMs), m4Version: s.m4Version, m4Branch: s.m4Branch,
      missingRows: s.missingRows,
      devTrial: d ? !d.included : false, flaggedBy: flag?.by, flaggedAtUtc: iso(flag?.atMs),
      statusOriginal: s.override?.statusOriginal ?? s.status,
      statusOverride: s.override ? s.status : undefined,
      statusSetBy: s.override?.by, statusSetAtUtc: iso(s.override?.atMs),
      endReasonLabel: endReason(s, nowMs).label, lastHeartbeatUtc: iso(s.lastHeartbeatMs),
      notes: notes.length ? notes.map((n) => n.text).join('; ') : undefined,
      build: s.build, headsetId: s.headsetId, personalization: s.personalization, llmAssistant: s.llmAssistant,
      labels: chips.length ? chips.map((c) => c.name).join('; ') : undefined,
      schemaVersion: s.schemaVersion, participantIdSource: s.participantIdSource, headsetDevTrial: s.headsetDevTrial,
      resumeOf: s.resumeOf, site: s.site, course: s.course, endRecordedBy: s.endRecordedBy, eventCount: s.eventCount,
      m4QuestionsVersion: s.m4QuestionsVersion, buildCode: s.buildCode, devBuild: s.devBuild, deviceModel: s.deviceModel,
    });
    if (opts.labels) out['session_labels.csv'].push(...labelRows(s, opts.labels));
    for (const n of notes) {
      out['session_notes.csv'].push({ runId: s.runId, participantId: s.participantId, atUtc: iso(n.atMs), by: n.by, text: n.text });
    }
    for (const mv of Object.values(s.modules)) {
      if (!mv) continue;
      out['module_visits.csv'].push({
        runId: mv.runId, module: mv.module, state: mv.state, completed: mv.completed, completedSource: mv.completedSource,
        startedUtc: iso(mv.startedMs), endedUtc: iso(mv.endedMs), activeSec: mv.activeSec, wallSec: mv.wallSec,
        requiredMissing: mv.requiredMissing, optionalDone: mv.optionalDone,
        preCorrect: mv.pre?.correct, preGraded: mv.pre?.graded, prePct: mv.pre?.pct,
        postCorrect: mv.post?.correct, postGraded: mv.post?.graded, postPct: mv.post?.pct,
        deltaPct: mv.deltaPct, gain: mv.gain, replays: mv.replays, sceneVisits: mv.scenes.length, lastScene: mv.lastScene,
        ...(mv.module === 'M4' ? { m4Version: s.m4Version, m4Branch: s.m4Branch } : {}),
      });
    }
    for (const v of s.sceneVisits) {
      out['scene_visits.csv'].push({
        sceneVisitId: v.sceneVisitId, runId: v.runId, groupKey: v.groupKey, participantId: v.participantId,
        environment: v.environment, seq: v.seq, module: v.module, scene: v.scene, sceneAttempt: v.sceneAttempt,
        previousAttempt: v.previousAttempt, entry: v.entry, rawStatus: v.rawStatus, status: v.status, endReason: v.endReason,
        startedUtc: iso(v.startedMs), endedUtc: iso(v.endedMs), durationSec: v.durationSec, lastActivityUtc: iso(v.lastActivityMs),
        answers: v.answers.length, tasks: v.tasks.length, metrics: v.metrics.length, results: v.results,
      });
      for (const a of v.answers) {
        out['answers.csv'].push({
          runId: s.runId, sceneVisitId: a.sceneVisitId, module: a.module, scene: a.scene, seq: a.seq, questionId: a.questionId,
          phase: a.phase, questionText: a.questionText, choice: a.choice, choiceText: a.choiceText, correct: a.correct,
          graded: a.graded, attempts: a.attempts, finalChoice: a.finalChoice, order: a.order, tSec: a.tSec, utc: iso(a.utcMs),
          retries: a.retries.length ? a.retries : undefined,
          attempt: a.attempt,
          tries: a.tries.length ? a.tries.map((x) => `#${x.n} ${x.choice}${x.correct === true ? ' ✓' : x.correct === false ? ' ✗' : ''}`).join('; ') : undefined,
        });
      }
      for (const t of v.tasks) {
        out['tasks.csv'].push({
          runId: s.runId, sceneVisitId: t.sceneVisitId, module: t.module, scene: t.scene, taskId: t.taskId,
          durationSec: t.durationSec, success: t.success, attempts: t.attempts, order: t.order, tSec: t.tSec, extra: t.extra,
          errors: t.errors, firstCorrectSec: t.firstCorrectSec,
        });
      }
      for (const m of v.metrics) {
        out['metrics.csv'].push({ runId: s.runId, sceneVisitId: m.sceneVisitId, module: m.module, scene: m.scene, key: m.key, value: m.value });
      }
    }
  }
  return out;
}

/** session_labels.csv rows of one session: every assignment record whose def exists, on ones first, then by name. */
function labelRows(s: Session, labels: LabelData): CsvRow[] {
  const m = labels.assigns.get(s.runId);
  if (!m) return [];
  const rows: { on: boolean; name: string; row: CsvRow }[] = [];
  for (const [labelId, a] of m) {
    const d = labels.defs.get(labelId);
    if (!d) continue;
    rows.push({ on: a.on, name: d.name, row: { runId: s.runId, participant: s.participantId, labelId, labelName: d.name, on: a.on, by: a.by, atUtc: iso(a.atMs) } });
  }
  return rows.sort((x, y) => Number(y.on) - Number(x.on) || x.name.localeCompare(y.name, undefined, { sensitivity: 'base', numeric: true })).map((r) => r.row);
}

/** Last column of every CSV the dashboard writes (C5): the dashboard build that wrote it. */
export const VERSION_COLUMN = 'dashboard_version';

/** `columns` and `rows` with a last `dashboard_version` column holding `version` on every row. */
export function withVersion(columns: readonly string[], rows: readonly CsvRow[], version: string): [string[], CsvRow[]] {
  return [[...columns, VERSION_COLUMN], rows.map((r) => ({ ...r, [VERSION_COLUMN]: version }))];
}

/** The export files as CSV text; with `dashboardVersion`, each gets a last `dashboard_version` column. */
export function buildCsvFiles(sessions: readonly Session[], study?: StudyLookup, opts?: CsvOptions, dashboardVersion?: string): Record<CsvName, string> {
  const rows = csvRows(sessions, study, opts);
  const files = {} as Record<CsvName, string>;
  for (const name of Object.keys(CSV_COLUMNS) as CsvName[]) {
    files[name] = dashboardVersion === undefined
      ? toCsv(CSV_COLUMNS[name], rows[name])
      : toCsv(...withVersion(CSV_COLUMNS[name], rows[name], dashboardVersion));
  }
  return files;
}
