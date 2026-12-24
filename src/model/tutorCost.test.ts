// Expected amounts worked out by hand at 0.30 / 0.03 / 2.50 USD per 1M tokens (input / cached / output).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { costRows, costSummary, costUsd, dayOf, medianCost, parseEvents, parseTutor, priceFor, questionCost, reasonOf, summarizeTutor, TUTOR_PRICES, tutorChecks, type PriceRow, type TutorQuestion } from './index.ts';

const LITE = 'gemini-3.5-flash-lite';
const T = Date.UTC(2026, 11, 23, 15);
const price: PriceRow = { provider: 'gemini', model: LITE, fromUtc: '2026-12-01T00:00:00Z', inputPerM: 0.3, cachedPerM: 0.03, outputPerM: 2.5, currency: 'USD', source: '', checked: '2026-12-22' };
const PRICES = [price];
const tokens = (tokIn: unknown, tokOut: unknown, tokCached: unknown, over: object = {}) => ({ model: LITE, calls: 1, tokIn, tokOut, tokCached, ...over });
/** Parsed the way the page does it, from a raw event. */
const ask = (data: object, over: object = {}): TutorQuestion =>
  parseTutor('r', parseEvents({ 1: { event: 'tutor_question', module: 'M3', headsetMs: T, data: { n: 1, trigger: 'question', status: 'ok', endedBy: 'finished', ...data }, ...over } })).questions[0];
const cost = (data: object) => questionCost(ask(data), PRICES);

describe('the cost of one question', () => {
  it.each<[string, object, number]>([
    ['1,000 of 4,100 input tokens cached', tokens(4100, 310, 1000), 0.001735],
    ['nothing cached', tokens(9200, 640, 0), 0.00436],
    ['everything cached', tokens(3000, 200, 3000), 0.00059],
    ['no output', tokens(5000, 0, 0), 0.0015],
    ['one token each way', tokens(1, 1, 0), 0.0000028],
    ['the largest the headset sends', tokens(1_000_000, 1_000_000, 0), 2.8],
    ['no cached field', tokens(4000, 100, undefined), 0.00145],
  ])('%s', (_n, d, usd) => {
    expect(cost(d).state).toBe('known');
    expect(Math.abs(cost(d).usd! - usd)).toBeLessThan(1e-9);
  });

  it.each<[string, object, string]>([
    ['an older build: no counts at all', {}, 'not_recorded'],
    ['only the model name', { model: LITE }, 'not_recorded'],
    ['every call failed: calls but no tokens', tokens(0, 0, 0, { calls: 2 }), 'not_recorded'],
    ['a model without a price', tokens(4100, 310, 1000, { model: 'made-up-model' }), 'no_price'],
    ['no model name', tokens(4100, 310, 1000, { model: undefined }), 'no_price'],
    ['more cached than input', tokens(100, 10, 101), 'bad_counts'],
    ['a negative count', tokens(-1, 10, 0), 'bad_counts'],
    ['a fraction', tokens(10.5, 10, 0), 'bad_counts'],
    ['text', tokens('4100', 10, 0), 'bad_counts'],
    ['input without output', tokens(4100, undefined, 0), 'bad_counts'],
  ])('%s: no amount, never $0', (_n, d, state) => {
    expect(cost(d)).toEqual({ state });
  });

  it('"show me where" used no AI: $0, not "not recorded"', () => {
    for (const d of [{}, tokens(0, 0, 0, { model: undefined, calls: 0 })]) expect(cost({ ...d, answerKind: 'locate' })).toEqual({ state: 'no_ai', usd: 0 });
    expect(cost({ answerKind: 'simpler' })).toEqual({ state: 'not_recorded' });
    // Should one ever carry tokens, they are paid for like any others.
    expect(cost({ ...tokens(4100, 310, 1000), answerKind: 'locate' }).usd).toBeCloseTo(0.001735, 9);
  });

  it('uses the price that was valid when the question was asked', () => {
    const later = { ...price, fromUtc: '2027-01-01T00:00:00Z', inputPerM: 0.6 };
    for (const rows of [[price, later], [later, price]]) {
      expect(priceFor(LITE, T, rows)).toBe(price);
      expect(priceFor(LITE, Date.UTC(2027, 0, 1), rows)).toBe(later);
      expect(priceFor(LITE, undefined, rows)).toBe(later);
    }
    expect(priceFor(LITE, Date.UTC(2026, 10, 30), PRICES)).toBeUndefined();
  });
});

describe('costs of many questions', () => {
  // The 16 exchanges Unity recorded in play mode on 2026-12-23: [run, n, trigger, status, tokens recorded].
  const PLAYED: [string, number, string, string, boolean][] = [
    ['a', 1, 'question', 'ok', true], ['a', 2, 'question', 'ok', true], ['a', 3, 'question', 'ok', true], ['a', 4, 'question', 'other', false],
    ['a', 5, 'question', 'insufficient_evidence', true], ['a', 6, 'question', 'error', false], ['a', 8, 'question', 'ok', false], ['a', 9, 'question', 'insufficient_evidence', false],
    ['a', 10, 'question', 'ok', true], ['a', 11, 'question', 'other', false],
    ['b', 1, 'question', 'ok', true], ['b', 2, 'mistake', 'other', true], ['b', 3, 'question', 'ok', true], ['b', 4, 'mistake', 'ok', true], ['b', 5, 'question', 'ok', true], ['b', 7, 'help', 'ok', true],
  ];
  const played = PLAYED.map(([runId, n, trigger, status, has]) => ({ ...ask({ n, trigger, status, ...(has ? tokens(4100, 310, 1000, { calls: 2 }) : {}) }), runId }));

  it('the recorded sample: $0.019085 for 11 of 16, split into asked and automatic', () => {
    const all = costSummary(played, PRICES);
    expect(all).toMatchObject({ known: 11, notRecorded: 5, noPrice: 0, bad: 0, tokIn: 45_100, tokOut: 3410, tokCached: 11_000 });
    expect(all.usd).toBeCloseTo(0.019085, 9);
    expect(all.noAnswerUsd).toBeCloseTo(0.00347, 9);   // one declined, one hint cancelled: both were paid for
    const [asked, auto, ...more] = costRows(played, () => 'all', PRICES);
    expect(more).toEqual([]);
    expect(asked).toMatchObject({ reason: 'asked', questions: 14, known: 9, notRecorded: 5 });
    expect(asked.usd).toBeCloseTo(0.015615, 9);
    expect(auto).toMatchObject({ reason: 'automatic', questions: 2, known: 2, notRecorded: 0 });
    expect(auto.usd).toBeCloseTo(0.00347, 9);
  });

  it('questions without a cost stay out of the total and are counted', () => {
    const qs = [ask(tokens(4100, 310, 1000)), ask(tokens(4100, 310, 1000, { model: 'x' })), ask(tokens(1, 1, 2)), ask({})];
    expect(costSummary(qs, PRICES)).toMatchObject({ known: 1, noPrice: 1, bad: 1, notRecorded: 1, tokIn: 8200 });
    expect(costSummary(qs, PRICES).usd).toBeCloseTo(0.001735, 9);
    expect(costSummary([], PRICES)).toMatchObject({ usd: 0, known: 0 });
  });

  it('questions without AI are counted beside the total and never fill in for a missing cost', () => {
    const where = ask({ answerKind: 'locate' }), paid = ask(tokens(4100, 310, 1000)), none = ask({});
    expect(costSummary([where, paid, none], PRICES)).toMatchObject({ known: 1, noAi: 1, notRecorded: 1, tokIn: 4100 });
    expect(costUsd(costSummary([where, where], PRICES))).toBe(0);
    expect(costUsd(costSummary([where, none], PRICES))).toBeUndefined();
    expect(costUsd(costSummary([], PRICES))).toBeUndefined();
    expect(medianCost([costSummary([where], PRICES), costSummary([paid], PRICES), costSummary([none], PRICES)])).toEqual({ usd: expect.closeTo(0.0008675, 9), n: 2 });
  });

  it('the parts add up to the whole, whatever the grouping', () => {
    const qs = [...played, { ...ask(tokens(2000, 100, 0)), trigger: 'brand_new', module: undefined, tMs: undefined }];
    const whole = costSummary(qs, PRICES);
    for (const key of [dayOf, (q: TutorQuestion) => q.module ?? 'unknown', (q: TutorQuestion) => q.runId]) {
      const rows = costRows(qs, key, PRICES);
      for (const f of ['usd', 'known', 'notRecorded', 'tokIn', 'tokOut'] as const) expect(rows.reduce((s, r) => s + r[f], 0)).toBeCloseTo(whole[f], 9);
      expect(rows.reduce((s, r) => s + r.questions, 0)).toBe(17);
    }
    expect(costRows(qs, dayOf, PRICES).map((r) => [r.key, r.reason])).toEqual([['2026-12-23', 'asked'], ['2026-12-23', 'automatic'], ['unknown', 'unknown']]);
  });

  it('medians leave out groups without a known cost', () => {
    const of = (...qs: TutorQuestion[]) => costSummary(qs, PRICES);
    expect(medianCost([of(ask(tokens(1000, 0, 0))), of(ask(tokens(3000, 0, 0))), of(ask({})), of()])).toEqual({ usd: expect.closeTo(0.0006, 9), n: 2 });
    expect(medianCost([of(ask({}))])).toEqual({ n: 0 });
  });

  it('question and help are asked; the four others are the tutor speaking up; anything new is unknown', () => {
    expect(['question', 'help', 'mistake', 'success', 'reflection', 'revisit_check', '', 'constructor'].map((trigger) => reasonOf({ trigger })))
      .toEqual(['asked', 'asked', 'automatic', 'automatic', 'automatic', 'automatic', 'unknown', 'unknown']);
  });

  it('the data checks name what has no price and count what cannot be right', () => {
    const run = (qs: TutorQuestion[]) => ({ runId: 'r', questions: qs, hints: [], unmatchedRatings: 0, eventCount: qs.length });
    expect(tutorChecks([run([ask(tokens(10, 1, 0, { model: 'zeta' })), ask(tokens(10, 1, 0, { model: undefined })), ask(tokens(1, 1, 2)), ask({})])], () => true))
      .toMatchObject({ badCounts: 1, unpriced: ['no model name', 'zeta'] });
  });
});

describe('the price table', () => {
  it('every row is complete, in USD, dated and has its source', () => {
    for (const r of TUTOR_PRICES) {
      for (const k of ['inputPerM', 'cachedPerM', 'outputPerM'] as const) expect(r[k]).toBeGreaterThan(0);
      expect(r.currency).toBe('USD');
      expect(r.source).toMatch(/^https:\/\//);
      expect(r.checked).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(Date.parse(r.fromUtc)).not.toBeNaN();
    }
    expect(new Set(TUTOR_PRICES.map((r) => `${r.model}|${r.fromUtc}`)).size).toBe(TUTOR_PRICES.length);
  });
  it('knows the model the tutor uses, at the price checked on 2026-12-22', () => {
    expect(summarizeTutor({ key: 'x' }, [ask(tokens(4100, 310, 1000))], []).cost.usd).toBeCloseTo(0.001735, 9);
  });
});

describe('costs are for the team', () => {
  it('the viewer pages, the viewer summary and the Summary PDF never mention them', () => {
    const src = resolve(import.meta.dirname, '..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && /^viewer[\\/]|[\\/]summary\.ts$|SummaryPrint|useSummaryPdf/.test(f));
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) expect(readFileSync(resolve(src, f), 'utf8'), f).not.toMatch(/tutorCost|costSummary|costRows|usd|tutorPrices/i);
  });
});
