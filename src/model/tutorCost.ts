// What the AI tutor costs, estimated at the provider's list price from the token counts each tutor_question carries.
// Headsets store tokens, never money: a corrected or new row in config/tutorPrices.json also re-prices old sessions.
//
//   counts                                        state          in the totals
//   tokens, and a price for the model             known          yes
//   tokens, no price for the model                no_price       no, counted beside the total
//   none (older build or laptop, no reply), or    not_recorded   no, counted beside the total; never $0
//     calls but 0 tokens (every call failed)
//   not whole numbers, or cached > input          bad_counts     no, counted beside the total
//   none, and the reply was "show me where"       no_ai          $0: the laptop answered without the model
import prices from '../config/tutorPrices.json';
import { quantile, localDay } from './aggregate.ts';
import type { TutorQuestion } from './tutor.ts';

/** Per 1M tokens. `fromUtc`: valid from then until the model's next row. */
export interface PriceRow {
  provider: string; model: string; fromUtc: string; inputPerM: number; cachedPerM: number; outputPerM: number; currency: string; source: string; checked: string;
}
export const TUTOR_PRICES: readonly PriceRow[] = prices;

/** Token counts of one exchange, summed over all its calls to the model. `tokCached` is part of `tokIn`. */
export interface TutorUsage { model: string; calls: number; tokIn: number; tokOut: number; tokCached: number; bad?: true }

const count = (v: unknown): number | null | undefined => (v === undefined || v === null ? undefined : typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
/** The usage fields of a tutor_question; undefined when it has none. */
export function parseUsage(d: Record<string, unknown>): TutorUsage | undefined {
  const [calls, tokIn, tokOut, tokCached] = [count(d.calls), count(d.tokIn), count(d.tokOut), count(d.tokCached)];
  if ([calls, tokIn, tokOut, tokCached].every((v) => v === undefined)) return undefined;
  const bad = [calls, tokIn, tokOut, tokCached].includes(null) || (tokCached ?? 0) > (tokIn ?? 0) || ((tokIn ?? 0) > 0 && tokOut === undefined);
  return { model: typeof d.model === 'string' ? d.model.slice(0, 64) : '', calls: calls ?? 0, tokIn: tokIn ?? 0, tokOut: tokOut ?? 0, tokCached: tokCached ?? 0, ...(bad ? { bad: true as const } : {}) };
}

export type CostState = 'known' | 'no_price' | 'not_recorded' | 'bad_counts' | 'no_ai';
export interface QuestionCost { state: CostState; usd?: number; price?: PriceRow }

/** The model's newest price that was valid at `tMs`; the newest of all when the time is unknown. */
export function priceFor(model: string, tMs: number | undefined, rows: readonly PriceRow[] = TUTOR_PRICES): PriceRow | undefined {
  let best: PriceRow | undefined;
  for (const r of rows) {
    if (r.model !== model || (tMs !== undefined && Date.parse(r.fromUtc) > tMs)) continue;
    if (!best || Date.parse(r.fromUtc) > Date.parse(best.fromUtc)) best = r;
  }
  return best;
}

export function questionCost(q: Pick<TutorQuestion, 'usage' | 'tMs' | 'answerKind'>, rows: readonly PriceRow[] = TUTOR_PRICES): QuestionCost {
  const u = q.usage;
  if (u?.bad) return { state: 'bad_counts' };
  if (!u || u.tokIn === 0) return q.answerKind === 'locate' ? { state: 'no_ai', usd: 0 } : { state: 'not_recorded' };
  const price = priceFor(u.model, q.tMs, rows);
  if (!price) return { state: 'no_price' };
  return { state: 'known', price, usd: ((u.tokIn - u.tokCached) * price.inputPerM + u.tokCached * price.cachedPerM + u.tokOut * price.outputPerM) / 1e6 };
}

/** Who started the exchange. The tutor also speaks up by itself after mistakes and successes: that costs money too. */
export type TutorReason = 'asked' | 'automatic' | 'unknown';
export const TUTOR_REASONS: readonly TutorReason[] = ['asked', 'automatic', 'unknown'];
const REASON: Record<string, TutorReason> = { question: 'asked', help: 'asked', mistake: 'automatic', success: 'automatic', reflection: 'automatic', revisit_check: 'automatic' };
export const reasonOf = (q: Pick<TutorQuestion, 'trigger'>): TutorReason => (Object.hasOwn(REASON, q.trigger) ? REASON[q.trigger] : 'unknown');

export interface CostSummary {
  /** Sum over `known` questions only. */
  usd: number;
  known: number; noPrice: number; notRecorded: number; bad: number;
  /** Answered without the model: $0 for sure, and not part of `known`, so averages are per AI answer. */
  noAi: number;
  /** Part of `usd` spent on exchanges that ended without an answer (declined, failed, cancelled). */
  noAnswerUsd: number;
  /** Tokens of every question with usable counts, priced or not. */
  tokIn: number; tokOut: number; tokCached: number;
}

export function costSummary(questions: readonly TutorQuestion[], rows: readonly PriceRow[] = TUTOR_PRICES): CostSummary {
  const s: CostSummary = { usd: 0, known: 0, noPrice: 0, notRecorded: 0, bad: 0, noAi: 0, noAnswerUsd: 0, tokIn: 0, tokOut: 0, tokCached: 0 };
  for (const q of questions) {
    const c = questionCost(q, rows);
    if (c.state === 'no_ai') { s.noAi++; continue; }
    if (c.state === 'not_recorded') { s.notRecorded++; continue; }
    if (c.state === 'bad_counts') { s.bad++; continue; }
    s.tokIn += q.usage!.tokIn; s.tokOut += q.usage!.tokOut; s.tokCached += q.usage!.tokCached;
    if (c.usd === undefined) { s.noPrice++; continue; }
    s.known++;
    s.usd += c.usd;
    if (q.status !== 'ok') s.noAnswerUsd += c.usd;
  }
  return s;
}

/** Questions whose cost nobody knows. */
export const costMissing = (c: CostSummary): number => c.noPrice + c.notRecorded + c.bad;
/** The group's estimate: $0 only when every question in it used no AI, undefined when no cost is known. */
export const costUsd = (c: CostSummary): number | undefined => (c.known || (c.noAi && !costMissing(c)) ? c.usd : undefined);

/** Cost and counts of one group (a module, a day) for one reason: one row per bar segment. */
export interface CostRow extends CostSummary { key: string; reason: TutorReason; questions: number }

/** One row per group and reason that has questions, groups in key order. */
export function costRows(questions: readonly TutorQuestion[], keyOf: (q: TutorQuestion) => string, rows: readonly PriceRow[] = TUTOR_PRICES): CostRow[] {
  const groups = new Map<string, TutorQuestion[]>();
  for (const q of questions) {
    const k = keyOf(q);
    const g = groups.get(k);
    if (g) g.push(q); else groups.set(k, [q]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).flatMap(([key, qs]) => TUTOR_REASONS.flatMap((reason): CostRow[] => {
    const mine = qs.filter((q) => reasonOf(q) === reason);
    return mine.length ? [{ key, reason, questions: mine.length, ...costSummary(mine, rows) }] : [];
  }));
}
export const UNKNOWN_DAY = 'unknown';
export const dayOf = (q: Pick<TutorQuestion, 'tMs'>): string => (q.tMs === undefined ? UNKNOWN_DAY : localDay(q.tMs));

/** Median cost over the groups (sessions, people) with an estimate. */
export function medianCost(groups: Iterable<CostSummary>): { usd?: number; n: number } {
  const usd = [...groups].map(costUsd).filter((v) => v !== undefined);
  const mid = quantile(usd, 0.5);
  return { n: usd.length, ...(mid === undefined ? {} : { usd: mid }) };
}
