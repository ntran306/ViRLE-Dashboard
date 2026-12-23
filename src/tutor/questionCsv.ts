import type { CsvColumn } from '../export/tableCsv.ts';
import type { TutorQuestion } from '../model/index.ts';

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
  { key: 'request_id', label: 'request_id', value: (q) => q.requestId },
];
