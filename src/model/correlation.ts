// Survey score × training measure correlations (D4, DEV_TASKS_PLAN §6.2), pure.
//
// | Measure  | Per participant and module (the participant's EARLIEST run that has a visit in the module)            |
// |----------|--------------------------------------------------------------------------------------------------------|
// | minutes  | activeSec / 60 (Σ scene-visit durations in the module)                                                 |
// | post     | post-test % (null when the module has no graded post answer)                                           |
// | gain     | normalized gain (post − pre) / (100 − pre), only when the module is in the paired set P (B6)           |
//
// × every NUMBER column of the active survey datasets. For each pair: n = participants with both values, Pearson r,
// Spearman ρ (Pearson on average ranks, so ties are handled). r and ρ are null when n < MIN_CORR_N or a side has no
// variance; `small` when n < smallN (modules.json). Before A1 a participant is a run (one ID per run).
import { isPaired, pearson } from './aggregate.ts';
import { participantKey } from './flow.ts';
import type { ActiveSurvey, ScoreColumn } from './surveyScores.ts';
import { scoreColumns } from './surveyScores.ts';
import type { ModuleVisit, Session } from './types.ts';
import { STUDY_MODULES } from './types.ts';

/** Below this n no r / ρ is shown ("—"). Not tunable: with 2 points r is always ±1. */
export const MIN_CORR_N = 3;

/** Average ranks (1-based); tied values share the mean of their ranks. */
export function ranks(v: readonly number[]): number[] {
  const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(v.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k][1]] = r;
    i = j + 1;
  }
  return out;
}

/** Spearman's ρ: Pearson on average ranks. Null when n < 2 or a side is constant. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  if (x.length !== y.length || x.length < 2) return null;
  return pearson(ranks(x), ranks(y));
}

export interface Correlation { n: number; r: number | null; rho: number | null }

/** r and ρ of paired values; null below MIN_CORR_N or with no variance. Non-finite pairs are dropped first. */
export function correlate(pairs: readonly (readonly [number, number])[]): Correlation {
  const ok = pairs.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  const x = ok.map((p) => p[0]), y = ok.map((p) => p[1]);
  const n = ok.length;
  if (n < MIN_CORR_N) return { n, r: null, rho: null };
  return { n, r: pearson(x, y), rho: spearman(x, y) };
}

export type CorrMeasure = 'minutes' | 'post' | 'gain';
export const CORR_MEASURES: { key: CorrMeasure; label: string; title: string }[] = [
  { key: 'minutes', label: 'Minutes in module', title: 'Active minutes: the sum of the module’s scene-visit durations' },
  { key: 'post', label: 'Post %', title: 'Post-test score, % correct of the graded post-test answers' },
  { key: 'gain', label: 'Gain', title: 'Normalized learning gain (post − pre) / (100 − pre), paired participants only (B6)' },
];

const MEASURE: Record<CorrMeasure, (mv: ModuleVisit) => number | null> = {
  minutes: (mv) => mv.activeSec / 60,
  post: (mv) => mv.post?.pct ?? null,
  gain: (mv) => (isPaired(mv) ? mv.gain : null),
};

export interface CorrelationRow extends Correlation {
  measure: CorrMeasure;
  module: (typeof STUDY_MODULES)[number];
  column: ScoreColumn;
  /** n < smallN: read with care (greyed, "small n"). */
  small: boolean;
}

/**
 * Every (measure × module) × number score column, in measure, module, column order. `sessions` = the participants
 * to use (the analysis's filtered sessions); a participant with several runs uses, per module, its earliest run that
 * visited the module.
 */
export function correlationTable(sessions: readonly Session[], active: readonly ActiveSurvey[], smallN: number): CorrelationRow[] {
  const cols = scoreColumns(active).filter((c) => c.type === 'number');
  if (!cols.length) return [];
  // participant → module → the module visit of the earliest run that has one.
  const visits = new Map<string, Map<string, ModuleVisit>>();
  const sorted = [...sessions].sort((a, b) => a.startedMs - b.startedMs);
  for (const s of sorted) {
    const key = participantKey(s);
    if (key.startsWith('run:')) continue;
    let mods = visits.get(key);
    if (!mods) visits.set(key, (mods = new Map()));
    for (const m of STUDY_MODULES) {
      const mv = s.modules[m];
      if (mv && !mods.has(m)) mods.set(m, mv);
    }
  }
  const rowsOf = new Map(active.map((a) => [a.datasetId, a.dataset.rows]));
  const out: CorrelationRow[] = [];
  for (const { key: measure } of CORR_MEASURES) {
    for (const module of STUDY_MODULES) {
      for (const column of cols) {
        const rows = rowsOf.get(column.datasetId) ?? {};
        const pairs: [number, number][] = [];
        for (const [id, mods] of visits) {
          const mv = mods.get(module);
          const score = rows[id]?.[column.key];
          if (!mv || typeof score !== 'number') continue;
          const v = MEASURE[measure](mv);
          if (v !== null) pairs.push([v, score]);
        }
        const c = correlate(pairs);
        out.push({ measure, module, column, ...c, small: c.n < smallN });
      }
    }
  }
  return out;
}

/** r / ρ for display: 2 decimals with a real minus sign, "—" when null. */
export function fmtCorr(v: number | null): string {
  if (v === null) return '—';
  const s = Math.abs(v).toFixed(2);
  return v < 0 && s !== '0.00' ? `−${s}` : s;
}
