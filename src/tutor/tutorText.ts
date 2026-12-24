// Wording and number formats of the tutor tables, in one place so a tile, a table and a CSV never differ.
import { fmtPct } from '../lib/format.ts';
import { answerKindOf, costMissing, costUsd, questionCost, type CostSummary, type TutorAnswerKind, type TutorIntro, type TutorQuestion, type TutorReason, type TutorSummary } from '../model/index.ts';

export const TUTOR_DEFS = {
  questions: 'Exchanges with the AI tutor: spoken, typed or a press of Help. One per exchange, counted when it ends.',
  answered: 'The tutor replied from its sources, or showed where something is. Answers the learner skipped part-way count too.',
  refused: 'The tutor declined on purpose: too little evidence in its sources, or private information in the question. Not a failure.',
  failed: 'Busy, error or timeout, out of the exchanges that ran to their end (finished, skipped, timed out or failed).',
  abandoned: 'The learner cancelled or left the scene before the exchange ended. Not a failure.',
  response: 'From sending the question to the reply arriving, over questions with a measured time.',
  p90: '9 of 10 replies arrived within this time.',
  cited: 'Answered questions whose reply named at least one source. “Show me where” has none by design and is left out.',
  helpful: '"Was this helpful?": yes answers out of all yes and no answers. Unrated questions are left out.',
  clear: '"Was this clear?": yes answers out of all yes and no answers. Unrated questions are left out.',
  confidence: '"How confident are you that this answer is correct?", 1 = not at all, 7 = completely. The median of the ratings; unrated answers are left out. It shows how sure learners were, not whether the answer was right.',
  hints: 'Hints the tutor gave after mistakes, by level: 1 = a nudge, 3 = the most specific.',
  time: 'Time spent holding the talk button, waiting for the voice and listening to it.',
  cost: 'Estimated at the provider’s list price from the tokens each question used. Questions without token counts are left out, not counted as $0; “show me where” uses no AI, so it is $0.',
  kind: 'What the learner got: an answer, the last answer in simpler words, or a marker over the real object. Questions without a reply are left out.',
  shown: 'Participants who were told how to ask, by Elia or on a card. Logged once per person. Older builds don’t say, and an entry can be lost after a long time offline, so there may be more.',
  neverAsked: 'Shown how to ask, but no question and no press of Help in any module of the sessions in view.',
  asked: 'Started by the learner: a question, or a press of Help.',
  automatic: 'The tutor speaking up by itself after a mistake or a success.',
  noAnswerCost: 'Part of the total that went to questions that were declined, failed or cancelled.',
  tokens: 'Pieces of text the model read (in) and wrote (out, including its thinking), which is what the provider charges for.',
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
export const KIND_TEXT: Record<TutorAnswerKind, string> = { answer: 'An answer', simpler: 'Explain it more simply', locate: 'Show me where', other: 'Something else' };
/** "where: eeg_headset"; "–" when nothing came back. */
export const kindText = (q: TutorQuestion): string => {
  const kind = answerKindOf(q);
  return !kind ? '–' : kind === 'locate' ? `where: ${q.shown ?? 'no marker'}` : kind === 'simpler' ? 'more simply' : kind === 'answer' ? 'answer' : 'something else';
};
/** No entry never means they were not shown how to ask. */
export const introText = (intro: TutorIntro | undefined): string => (intro ? INTRO_TEXT[intro] : 'not recorded');
export const INTRO_TEXT: Record<TutorIntro, string> = { elia: 'by Elia', card: 'on a card', other: 'another way' };
export const REASON_TEXT: Record<TutorReason, string> = { asked: 'asked by the learner', automatic: 'automatic hint', unknown: 'unknown' };

/** Four decimals below 10 cents, two from there on: "$0.0017", "$1.25". */
export const fmtUsd = (usd: number | undefined): string =>
  usd === undefined ? '–' : usd === 0 ? '$0' : usd < 0.00005 ? '< $0.0001' : usd < 0.09995 ? `$${usd.toFixed(4)}` : `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Money in a CSV: use it as the column's `csv`, because plain numbers are cut to 4 decimals there and one question costs
 *  about $0.0017. 8 decimals, no floating-point tail; empty when there is no estimate. */
export const usdCell = (usd: number | undefined): number | undefined => (usd === undefined ? undefined : Number(usd.toFixed(8)));
/** "5 not recorded, 1 from a model without a price"; empty when nothing is missing. */
export const missingCostText = (c: CostSummary): string =>
  [c.notRecorded ? `${c.notRecorded} not recorded` : null, c.noPrice ? `${c.noPrice} from a model without a price` : null, c.bad ? `${c.bad} with impossible counts` : null].filter(Boolean).join(', ');
/** "$0.0156 (9 of 14)" when some have no cost; "not recorded" when none has. */
export const costText = (c: CostSummary, questions: number): string =>
  !questions ? '–' : costUsd(c) === undefined ? (c.noPrice ? 'price not set' : 'not recorded') : costMissing(c) ? `${fmtUsd(c.usd)} (${c.known + c.noAi} of ${questions})` : fmtUsd(c.usd);
export const questionCostText = (q: TutorQuestion): string => {
  const c = questionCost(q);
  return c.state === 'no_ai' ? '$0, no AI used' : c.usd !== undefined ? fmtUsd(c.usd) : c.state === 'no_price' ? 'price not set' : c.state === 'bad_counts' ? 'impossible counts' : 'not recorded';
};
/** "67 % (2 of 3)"; "unrated" when nobody rated. */
export const ratingText = (yes: number, no: number, pct: number | undefined): string => (pct === undefined ? 'unrated' : `${fmtPct(pct)} (${yes} of ${yes + no})`);
