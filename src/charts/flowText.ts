// How the V26 flow chart writes its counts (FlowSvg's `text` option), shared with the viewer summary (D5).
import type { DevTrialReason } from '../model/studyFilter.ts';

export const runsTextDefault = (b: { participants: number; runs: number }) => `${b.participants.toLocaleString()} (${b.runs.toLocaleString()} run${b.runs === 1 ? '' : 's'})`;

/** `text`: how a box's counts and a rule reason's line read (default: "12 (14 runs)", "<label>: 3 runs"); the viewer
 *  summary (D5) uses it to show suppressed counts as "< 3". */
export interface FlowText {
  box: (b: { participants: number; runs: number }) => string;
  rule: (r: { reason: DevTrialReason; runs: number }) => string;
}
