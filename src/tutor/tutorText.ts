// Wording and number formats of the tutor tables, in one place so a tile, a table and a CSV never differ.
import { fmtPct } from '../lib/format.ts';
import type { TutorQuestion, TutorSummary } from '../model/index.ts';

export const TUTOR_DEFS = {
  questions: 'Exchanges with the AI tutor: spoken, typed or a press of Help. One per exchange, counted when it ends.',
  answered: 'The tutor replied from its sources. Answers the learner skipped part-way count too.',
  refused: 'The tutor declined on purpose: too little evidence in its sources, or private information in the question. Not a failure.',
  failed: 'Busy, error or timeout, out of the exchanges that ran to their end (finished, skipped, timed out or failed).',
  abandoned: 'The learner cancelled or left the scene before the exchange ended. Not a failure.',
  response: 'From sending the question to the reply arriving, over questions with a measured time.',
  p90: '9 of 10 replies arrived within this time.',
  cited: 'Answered questions whose reply named at least one source.',
  helpful: '"Was this helpful?": yes answers out of all yes and no answers. Unrated questions are left out.',
  clear: '"Was this clear?": yes answers out of all yes and no answers. Unrated questions are left out.',
  confidence: '"How confident are you that this answer is correct?", 1 = not at all, 7 = completely. The median of the ratings; unrated answers are left out. It shows how sure learners were, not whether the answer was right.',
  hints: 'Hints the tutor gave after mistakes, by level: 1 = a nudge, 3 = the most specific.',
  time: 'Time spent holding the talk button, waiting for the voice and listening to it.',
} as const;

export const STATUS_TEXT: Record<TutorQuestion['status'], string> = {
  ok: 'answered', insufficient_evidence: 'declined: too little evidence', private_input: 'declined: private information',
  busy: 'failed: busy', error: 'failed: error', timeout: 'failed: timeout', other: 'unknown',
};
/** An abandoned exchange usually has no status of its own. */
export const statusText = (q: Pick<TutorQuestion, 'status' | 'endedBy'>): string =>
  q.status !== 'other' ? STATUS_TEXT[q.status] : q.endedBy === 'cancelled' || q.endedBy === 'scene_change' ? 'no reply' : 'unknown';
export const endedText = (e: TutorQuestion['endedBy']): string => e.replace('_', ' ');

export const fmtSec = (ms: number | undefined): string => (ms === undefined ? '–' : `${(ms / 1000).toFixed(1)} s`);
export const failurePct = (s: TutorSummary): number | undefined => (s.failureRate === undefined ? undefined : s.failureRate * 100);
/** "29 % (2 of 7)". */
export const failureText = (s: TutorSummary): string => (s.failureRate === undefined ? '–' : `${fmtPct(failurePct(s))} (${s.failed} of ${s.failureDenominator})`);
/** "5.5 of 7"; "–" when nobody rated. */
export const confidenceMedianText = (median: number | undefined): string => (median === undefined ? '–' : `${median} of 7`);
/** "5.5 of 7 (3 of 4 rated)"; "unrated" when nobody rated; "–" when nothing could be rated (only hints the tutor gave by itself). */
export const confidenceText = (s: TutorSummary): string =>
  s.confidenceRated ? `${confidenceMedianText(s.confidenceMedian)} (${s.confidenceRated} of ${s.confidenceRated + s.confidenceUnrated} rated)` : s.confidenceUnrated ? 'unrated' : '–';
/** "67 % (2 of 3)"; "unrated" when nobody rated. */
export const ratingText = (yes: number, no: number, pct: number | undefined): string => (pct === undefined ? 'unrated' : `${fmtPct(pct)} (${yes} of ${yes + no})`);
