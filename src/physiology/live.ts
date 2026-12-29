import { matchesRun, signals, type PhysiologyRun } from './review.ts';

const MAX_AGE_MS = 15_000;
const CLOCK_MARGIN_MS = 2_000;

export type ReplayState = 'ready' | 'warming_up' | 'poor_quality' | 'disconnected' | 'stale' | 'mismatch' | 'invalid' | 'unreachable';
export interface ReplayView {
  state: ReplayState;
  observedAt?: string;
  baselineReady?: boolean;
  heartRate?: number;
  eda?: number;
  temperature?: number;
  coverage?: Partial<Record<(typeof signals)[number][0], number>>;
}

const numeric = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const timestamp = (value: unknown): number =>
  typeof value === 'string' && /(?:Z|\+00:00)$/.test(value) ? Date.parse(value) : NaN;
const fresh = (sample: number, now: number) => Number.isFinite(sample) && now - sample <= MAX_AGE_MS
  && now - sample >= -CLOCK_MARGIN_MS;

export function liveView(packet: Record<string, unknown>, run: PhysiologyRun, now: number): ReplayView {
  if (packet.schemaVersion !== 3 || packet.mode !== 'live_emotibit' || packet.source !== 'replay'
      || packet.physiologyEnabled !== false || packet.feedbackEligible !== false) return { state: 'invalid' };
  if (packet.studyActive !== true || !matchesRun({ participantId: packet.participantId,
    studySessionId: packet.studySessionId }, run) || (typeof packet.runId === 'string' && packet.runId && packet.runId !== run.runId)) {
    return { state: 'mismatch' };
  }
  if (!fresh(timestamp(packet.servedAtUtc), now)) return { state: 'stale' };
  const status = packet.status;
  if (status === 'disconnected') return { state: packet.sensorDiagnostic === 'stale_samples' ? 'stale' : 'disconnected' };
  if (status !== 'ready' && status !== 'poor_quality' && status !== 'warming_up') return { state: 'invalid' };
  const observed = timestamp(packet.observedAtUtc);
  if (!fresh(observed, now)) return { state: 'stale' };
  if (status !== 'warming_up') {
    const windowEnd = timestamp(packet.sourceWindowEndUtc);
    if (!fresh(windowEnd, now) || windowEnd > observed + CLOCK_MARGIN_MS) return { state: 'stale' };
  }
  const coverage: ReplayView['coverage'] = {};
  if (status !== 'warming_up' && packet.coverage && typeof packet.coverage === 'object') {
    const raw = packet.coverage as Record<string, unknown>;
    for (const [key] of signals) {
      const value = numeric(raw[key]);
      if (value !== undefined && value >= 0 && value <= 1) coverage[key] = value;
    }
  }
  const result: ReplayView = { state: status, observedAt: new Date(observed).toISOString(),
    baselineReady: packet.baselineReady === true, coverage };
  const heartRate = numeric(packet.heartRateBpm), eda = numeric(packet.edaValue), temperature = numeric(packet.skinTemperature);
  if (packet.hasHeartRate === true && heartRate !== undefined && heartRate > 0) result.heartRate = heartRate;
  if (packet.hasEda === true && eda !== undefined && eda >= 0) result.eda = eda;
  if (packet.hasSkinTemperature === true && temperature !== undefined) result.temperature = temperature;
  return result;
}
