import { strFromU8, unzipSync } from 'fflate';

export const signals = [
  ['PI', 'Pulse waveform'], ['EA', 'Electrodermal activity'], ['T1', 'Skin temperature'],
  ['AX', 'Movement X'], ['AY', 'Movement Y'], ['AZ', 'Movement Z'],
] as const;
export const ratings = [
  ['mentalDemandRating', 'Mental demand'], ['physicalDemandRating', 'Physical demand'], ['frustrationRating', 'Frustration'],
] as const;
export const maxReviewBytes = 2 * 1024 * 1024;
export const maxBundleBytes = 128 * 1024 * 1024;

type ReviewRow = {
  workloadCheckInId: string; runId?: string; moduleId: string; stepId: string; referenceAtUtc: string;
  status: 'review' | 'ready_for_review' | 'unanswered' | 'skipped';
  sensorWindowStartUtc?: string; sensorWindowEndUtc?: string; flags: string[];
  coverage: Partial<Record<(typeof signals)[number][0], number>>;
} & Partial<Record<(typeof ratings)[number][0], number>>;
export interface Review {
  participantId: string; studySessionId: string; baselineUsable: boolean | null; checkIns: ReviewRow[];
}
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const stamp = (value: unknown): value is string => typeof value === 'string'
  && /(?:Z|\+00:00)$/.test(value) && Number.isFinite(Date.parse(value));
const statuses = ['review', 'ready_for_review', 'unanswered', 'skipped'] as const;

export function parseReview(input: unknown): Review {
  if (!object(input) || typeof input.participantId !== 'string' || !input.participantId
      || typeof input.studySessionId !== 'string' || !input.studySessionId
      || typeof input.baselineUsable !== 'boolean' || input.windowSeconds !== 60 || !Array.isArray(input.checkIns)) {
    throw new Error('Choose an EmotiBit workload review JSON with session IDs and 60-second windows.');
  }
  const ids = new Set<string>();
  const checkIns = input.checkIns.map((row: unknown): ReviewRow => {
    if (!object(row) || typeof row.workloadCheckInId !== 'string' || ids.has(row.workloadCheckInId)
        || typeof row.moduleId !== 'string' || typeof row.stepId !== 'string' || !stamp(row.referenceAtUtc)
        || !statuses.includes(row.status as ReviewRow['status'])) throw new Error('Invalid or repeated workload check-in.');
    ids.add(row.workloadCheckInId);
    const status = row.status as ReviewRow['status'];
    const flags = Array.isArray(row.flags) ? row.flags.filter((flag): flag is string => typeof flag === 'string') : [];
    const result: ReviewRow = { workloadCheckInId: row.workloadCheckInId, moduleId: row.moduleId, stepId: row.stepId,
      referenceAtUtc: row.referenceAtUtc, status, flags, coverage: {} };
    if (typeof row.runId === 'string' && row.runId) result.runId = row.runId;
    if (status === 'unanswered' || status === 'skipped') return result;
    if (!stamp(row.sensorWindowStartUtc) || !stamp(row.sensorWindowEndUtc)
        || Date.parse(row.sensorWindowEndUtc) !== Date.parse(row.referenceAtUtc)
        || Date.parse(row.sensorWindowEndUtc) - Date.parse(row.sensorWindowStartUtc) !== 60_000
        || !Array.isArray(row.flags) || row.flags.length !== flags.length || (status === 'ready_for_review' && (flags.length || !input.baselineUsable))) {
      throw new Error('The review contains an invalid sensor window or quality status.');
    }
    result.sensorWindowStartUtc = row.sensorWindowStartUtc;
    result.sensorWindowEndUtc = row.sensorWindowEndUtc;
    for (const [key] of ratings) {
      const value = row[key];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10) throw new Error('Invalid workload rating.');
      result[key] = value;
    }
    if (object(row.coverage)) for (const [key] of signals) {
      const value = row.coverage[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) result.coverage[key] = value;
    }
    if (status === 'ready_for_review' && signals.some(([key]) => (result.coverage[key] ?? 0) < 0.8)) {
      throw new Error('A passed window must include coverage for all required signals.');
    }
    return result;
  });
  return { participantId: input.participantId, studySessionId: input.studySessionId, baselineUsable: input.baselineUsable, checkIns };
}

export interface PhysiologyRun {
  participantId: string;
  runId: string;
  studySessionId?: string;
}

export function matchesRun(record: { participantId: unknown; studySessionId: unknown }, run: PhysiologyRun): boolean {
  return record.participantId === run.participantId && record.studySessionId === (run.studySessionId ?? run.runId);
}

/** The compact report takes its run identity from the bundle's manifest. */
export function parseReviewBundle(bytes: Uint8Array): Review {
  const names = new Set<string>();
  const files = unzipSync(bytes, { filter: ({ name, originalSize }) => {
    if (name !== 'manifest.json' && name !== 'workload_review.json') return false;
    if (names.has(name)) throw new Error('The session ZIP contains duplicate review files.');
    names.add(name);
    if (originalSize > maxReviewBytes) throw new Error('Session review metadata is too large.');
    return true;
  } });
  if (!files['manifest.json'] || !files['workload_review.json']) {
    throw new Error('The session ZIP must contain manifest.json and workload_review.json.');
  }
  const manifest: unknown = JSON.parse(strFromU8(files['manifest.json']));
  const report: unknown = JSON.parse(strFromU8(files['workload_review.json']));
  if (!object(manifest) || manifest.schemaVersion !== 1 || manifest.complete !== true || manifest.truncatedTail === true
      || !object(manifest.context) || typeof manifest.context.participantId !== 'string'
      || typeof manifest.context.studySessionId !== 'string') throw new Error('Choose a completed EmotiBit session ZIP with session IDs.');
  const { participantId, studySessionId } = manifest.context;
  if (!object(report) || (report.status !== 'reviewed' && report.status !== 'no_check_ins')) {
    throw new Error('The workload review is unavailable. Check the recording export on the EmotiBit dashboard.');
  }
  if (report.status === 'no_check_ins') return { participantId, studySessionId, baselineUsable: null, checkIns: [] };
  if ((report.participantId !== undefined && report.participantId !== participantId)
      || (report.studySessionId !== undefined && report.studySessionId !== studySessionId)) {
    throw new Error('The review IDs disagree with the session manifest.');
  }
  return parseReview({ windowSeconds: 60, ...report, participantId, studySessionId });
}
