// CSV export of the filtered data (PLAN.md §5 /export): one row per record, ids as join keys,
// non-scalar values JSON-encoded. RFC 4180 quoting, CRLF line ends. Pure: the download/BOM lives in the UI.
import type { StudyDecision } from './studyFilter.ts';
import type { Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

/** Study / dev-trial decision per run (Analysis.study); without it every session is exported as study data. */
export type StudyLookup = (runId: string) => StudyDecision;

export type CsvName = 'sessions.csv' | 'module_visits.csv' | 'scene_visits.csv' | 'answers.csv' | 'tasks.csv' | 'metrics.csv';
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
    'devTrial', 'flaggedBy', 'flaggedAtUtc', 'statusOriginal', 'statusOverride', 'statusSetBy', 'statusSetAtUtc',
  ],
  'module_visits.csv': [
    'runId', 'module', 'state', 'completed', 'completedSource', 'startedUtc', 'endedUtc', 'activeSec', 'wallSec',
    'requiredMissing', 'optionalDone', 'preCorrect', 'preGraded', 'prePct', 'postCorrect', 'postGraded', 'postPct',
    'deltaPct', 'gain', 'replays', 'sceneVisits', 'lastScene', 'stateOriginal', 'stateOverride',
  ],
  'scene_visits.csv': [
    'sceneVisitId', 'runId', 'groupKey', 'participantId', 'environment', 'seq', 'module', 'scene', 'sceneAttempt',
    'previousAttempt', 'entry', 'rawStatus', 'status', 'endReason', 'startedUtc', 'endedUtc', 'durationSec',
    'lastActivityUtc', 'answers', 'tasks', 'metrics', 'results',
  ],
  'answers.csv': [
    'runId', 'sceneVisitId', 'module', 'scene', 'seq', 'questionId', 'phase', 'questionText', 'choice', 'choiceText',
    'correct', 'graded', 'attempts', 'finalChoice', 'order', 'tSec', 'utc', 'retries',
  ],
  'tasks.csv': ['runId', 'sceneVisitId', 'module', 'scene', 'taskId', 'durationSec', 'success', 'attempts', 'order', 'tSec', 'extra'],
  'metrics.csv': ['runId', 'sceneVisitId', 'module', 'scene', 'key', 'value'],
};

/**
 * `devTrial` is the label in effect (automatic rule or flag); `flaggedBy` / `flaggedAtUtc` are set only when a
 * manual flag (dashboardFlags/, PLAN.md §12) decided it.
 * `status`, `<M>_state` and module `state` / `completed` are the values in effect, after a status override
 * (dashboardStatus/); `statusOriginal` / `stateOriginal` are always what the headset data gives, `statusOverride` /
 * `stateOverride` the value set by hand (empty when none), `statusSetBy` / `statusSetAtUtc` who set the override.
 */
export function csvRows(sessions: readonly Session[], study?: StudyLookup): Record<CsvName, CsvRow[]> {
  const out: Record<CsvName, CsvRow[]> = {
    'sessions.csv': [], 'module_visits.csv': [], 'scene_visits.csv': [], 'answers.csv': [], 'tasks.csv': [], 'metrics.csv': [],
  };
  for (const s of sessions) {
    const d = study?.(s.runId);
    const flag = d?.source === 'flag' ? d.flag : undefined;
    out['sessions.csv'].push({
      runId: s.runId, participantId: s.participantId, environment: s.environment, status: s.status, endReason: s.endReason,
      orphan: s.orphan, startedUtc: iso(s.startedMs), endedUtc: iso(s.endedMs), startedMs: s.startedMs, endedMs: s.endedMs,
      durationSec: s.durationSec, pauseCount: s.pauseCount, pausedTotalSec: s.pausedTotalSec,
      sceneVisits: s.sceneVisits.length, lastScene: s.lastScene,
      ...Object.fromEntries(STUDY_MODULES.map((m) => [`${m}_state`, s.modules[m]?.state ?? 'not_started'])),
      devTrial: d ? !d.included : false, flaggedBy: flag?.by, flaggedAtUtc: iso(flag?.atMs),
      statusOriginal: s.override?.statusOriginal ?? s.status,
      statusOverride: s.override?.statusOriginal !== undefined ? s.status : undefined,
      statusSetBy: s.override?.by, statusSetAtUtc: iso(s.override?.atMs),
    });
    for (const mv of Object.values(s.modules)) {
      if (!mv) continue;
      out['module_visits.csv'].push({
        runId: mv.runId, module: mv.module, state: mv.state, completed: mv.completed, completedSource: mv.completedSource,
        startedUtc: iso(mv.startedMs), endedUtc: iso(mv.endedMs), activeSec: mv.activeSec, wallSec: mv.wallSec,
        requiredMissing: mv.requiredMissing, optionalDone: mv.optionalDone,
        preCorrect: mv.pre?.correct, preGraded: mv.pre?.graded, prePct: mv.pre?.pct,
        postCorrect: mv.post?.correct, postGraded: mv.post?.graded, postPct: mv.post?.pct,
        deltaPct: mv.deltaPct, gain: mv.gain, replays: mv.replays, sceneVisits: mv.scenes.length, lastScene: mv.lastScene,
        stateOriginal: mv.override?.stateOriginal ?? mv.state, stateOverride: mv.override ? mv.state : undefined,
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
        });
      }
      for (const t of v.tasks) {
        out['tasks.csv'].push({
          runId: s.runId, sceneVisitId: t.sceneVisitId, module: t.module, scene: t.scene, taskId: t.taskId,
          durationSec: t.durationSec, success: t.success, attempts: t.attempts, order: t.order, tSec: t.tSec, extra: t.extra,
        });
      }
      for (const m of v.metrics) {
        out['metrics.csv'].push({ runId: s.runId, sceneVisitId: m.sceneVisitId, module: m.module, scene: m.scene, key: m.key, value: m.value });
      }
    }
  }
  return out;
}

/** The six export files as CSV text. */
export function buildCsvFiles(sessions: readonly Session[], study?: StudyLookup): Record<CsvName, string> {
  const rows = csvRows(sessions, study);
  const files = {} as Record<CsvName, string>;
  for (const name of Object.keys(CSV_COLUMNS) as CsvName[]) files[name] = toCsv(CSV_COLUMNS[name], rows[name]);
  return files;
}
