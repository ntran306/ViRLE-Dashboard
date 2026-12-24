import type { CsvColumn } from '../export/tableCsv.ts';
import { costUsd, questionCost, reasonOf, type TutorQuestion, type TutorSummary } from '../model/index.ts';
import { failurePct, usdCell } from './tutorText.ts';

/** One row per question, fields as the headset sent them. `request_id` finds the answer in the laptop's own CSV. */
export const QUESTION_CSV: CsvColumn<TutorQuestion>[] = [
  { key: 'runId', label: 'runId', value: (q) => q.runId },
  { key: 'n', label: 'n', value: (q) => q.n, num: true },
  { key: 'endedUtc', label: 'endedUtc', value: (q) => (q.tMs === undefined ? null : new Date(q.tMs).toISOString()) },
  { key: 'module', label: 'module', value: (q) => q.module },
  { key: 'scene', label: 'scene', value: (q) => q.scene },
  { key: 'mode', label: 'mode', value: (q) => q.mode },
  { key: 'concept', label: 'concept', value: (q) => q.concept },
  { key: 'trigger', label: 'trigger', value: (q) => q.trigger },
  { key: 'reason', label: 'reason', value: (q) => reasonOf(q) },
  { key: 'answer_kind', label: 'answer_kind', value: (q) => q.answerKind },
  { key: 'shown', label: 'shown', value: (q) => q.shown },
  { key: 'status', label: 'status', value: (q) => q.status },
  { key: 'endedBy', label: 'endedBy', value: (q) => q.endedBy },
  { key: 'citations', label: 'citations', value: (q) => q.citations, num: true },
  { key: 'latencyMs', label: 'latencyMs', value: (q) => q.latencyMs, num: true },
  { key: 'heldMs', label: 'heldMs', value: (q) => q.heldMs, num: true },
  { key: 'voiceWaitMs', label: 'voiceWaitMs', value: (q) => q.voiceWaitMs, num: true },
  { key: 'spokenMs', label: 'spokenMs', value: (q) => q.spokenMs, num: true },
  { key: 'helpful', label: 'helpful', value: (q) => q.helpful },
  { key: 'clear', label: 'clear', value: (q) => q.clear },
  { key: 'confidence', label: 'confidence', value: (q) => q.confidence, num: true },
  { key: 'model', label: 'model', value: (q) => q.usage?.model || null },
  { key: 'model_calls', label: 'model_calls', value: (q) => q.usage?.calls, num: true },
  { key: 'tokens_in', label: 'tokens_in', value: (q) => q.usage?.tokIn, num: true },
  { key: 'tokens_out', label: 'tokens_out', value: (q) => q.usage?.tokOut, num: true },
  { key: 'tokens_cached', label: 'tokens_cached', value: (q) => q.usage?.tokCached, num: true },
  { key: 'cost_state', label: 'cost_state', value: (q) => questionCost(q).state },
  { key: 'cost_usd_est', label: 'cost_usd_est', csv: (q) => usdCell(questionCost(q).usd) },
  { key: 'price_checked', label: 'price_checked', value: (q) => questionCost(q).price?.checked },
  { key: 'request_id', label: 'request_id', value: (q) => q.requestId },
  { key: 'app_build', label: 'app_build', value: (q) => q.build },
];

const num = (label: string, value: (s: TutorSummary) => number | undefined): CsvColumn<TutorSummary> => ({ key: label, label, value, num: true });
/** One row per module or scene: every count in a column of its own. */
export const SUMMARY_CSV: CsvColumn<TutorSummary>[] = [
  { key: 'module', label: 'module', value: (s) => s.module },
  { key: 'scene', label: 'scene', value: (s) => s.scene },
  num('questions', (s) => s.questions), num('answered', (s) => s.answered), num('skipped', (s) => s.skipped), num('declined', (s) => s.refused), num('abandoned', (s) => s.abandoned),
  num('failed', (s) => s.failed), num('failure_denominator', (s) => s.failureDenominator), num('failure_pct', failurePct), num('unknown', (s) => s.unknown),
  num('response_avg_ms', (s) => s.latencyAvgMs), num('response_median_ms', (s) => s.latencyMedianMs), num('response_p90_ms', (s) => s.latencyP90Ms),
  num('with_sources_pct', (s) => s.citedPct),
  num('helpful_yes', (s) => s.helpfulYes), num('helpful_no', (s) => s.helpfulNo), num('helpful_unrated', (s) => s.helpfulUnrated), num('helpful_pct', (s) => s.helpfulPct),
  num('clear_yes', (s) => s.clearYes), num('clear_no', (s) => s.clearNo), num('clear_unrated', (s) => s.clearUnrated), num('clear_pct', (s) => s.clearPct),
  num('confidence_median', (s) => s.confidenceMedian), num('confidence_unrated', (s) => s.confidenceUnrated),
  ...[1, 2, 3, 4, 5, 6, 7].map((k) => num(`confidence_${k}`, (s) => s.confidenceCounts[k - 1])),
  num('hints_level_1', (s) => s.hintsByLevel[0]), num('hints_level_2', (s) => s.hintsByLevel[1]), num('hints_level_3', (s) => s.hintsByLevel[2]),
  num('tutor_time_ms', (s) => s.tutorTimeMs),
  num('questions_with_cost', (s) => s.cost.known), num('questions_without_ai', (s) => s.cost.noAi), { key: 'cost_usd_est', label: 'cost_usd_est', csv: (s) => usdCell(costUsd(s.cost)) },
];
