// The numbers expected here were worked out by hand from the runs written out in scripts/make-tutor-fixture.ts.
import { describe, expect, it } from 'vitest';
import { requestIdOf, tutorFixture } from '../../scripts/make-tutor-fixture.ts';
import { introText } from '../tutor/tutorText.ts';
import { getAnalysis } from '../state/analysis.ts';
import { DEFAULT_VIEW } from '../state/url.ts';
import { askedFor, defaultConfig, hasTutor, introSummary, isLowRated, isRatable, isTutorLive, normalize, parseEvents, parseTutor, ratingKinds, summarizeTutor, summarizeTutorBy, tutorByBuild, tutorByVisit, tutorChecks, tutorPresence, tutorScope, type Session, type TutorQuestion } from './index.ts';

const NOW = Date.UTC(2026, 11, 22, 15, 0);
const fixture = tutorFixture(NOW);
const dataset = normalize(fixture.virle, defaultConfig, NOW);
const analysis = (dev: boolean) => getAnalysis(dataset, { ...DEFAULT_VIEW, dev });
const read = (s: Session) => parseTutor(s.runId, parseEvents(fixture.virleEvents[s.runId]));
const totals = (dev: boolean) => {
  const runs = analysis(dev).sessions.filter(hasTutor).map(read);
  return { runs, questions: runs.flatMap((r) => r.questions), hints: runs.flatMap((r) => r.hints) };
};
const run = (suffix: string) => dataset.sessions.find((s) => s.runId.endsWith(suffix))!;

describe('tutor summaries', () => {
  it('per module, study runs only', () => {
    const { questions, hints } = totals(false);
    const [m1, m2, m3, m4, ...more] = summarizeTutorBy('module', questions, hints);
    expect(more).toEqual([]);
    expect(m1).toEqual({
      key: 'M1', module: 'M1', questions: 8, answered: 3, skipped: 0, refused: 2, failed: 2, failureDenominator: 7, failureRate: 2 / 7, abandoned: 1, unknown: 0,
      latencyAvgMs: 2100, latencyMedianMs: 2000, latencyP90Ms: expect.closeTo(3600, 6), citedPct: expect.closeTo(66.667, 2),
      helpfulYes: 2, helpfulNo: 1, helpfulUnrated: 5, helpfulPct: expect.closeTo(66.667, 2), clearYes: 2, clearNo: 1, clearUnrated: 5, clearPct: expect.closeTo(66.667, 2),
      confidenceCounts: [0, 0, 0, 0, 0, 0, 0], confidenceRated: 0, confidenceUnrated: 3,
      hintsByLevel: [1, 1, 1], tutorTimeMs: 53_200,
      cost: { usd: 0, known: 0, noPrice: 0, notRecorded: 8, bad: 0, noAi: 0, noAnswerUsd: 0, tokIn: 0, tokOut: 0, tokCached: 0 },
    });
    expect(m2).toEqual({
      key: 'M2', module: 'M2', questions: 4, answered: 2, skipped: 0, refused: 0, failed: 1, failureDenominator: 3, failureRate: 1 / 3, abandoned: 1, unknown: 1,
      latencyAvgMs: 2000, latencyMedianMs: 2000, latencyP90Ms: expect.closeTo(2400, 6), citedPct: 100,
      helpfulYes: 1, helpfulNo: 0, helpfulUnrated: 3, helpfulPct: 100, clearYes: 1, clearNo: 0, clearUnrated: 3, clearPct: 100,
      confidenceCounts: [0, 0, 0, 0, 0, 0, 0], confidenceRated: 0, confidenceUnrated: 1,
      hintsByLevel: [0, 0, 0], tutorTimeMs: 14_000,
      // One automatic follow-up: 5,000 × 0.30 + 400 × 2.50 per 1M.
      cost: { usd: expect.closeTo(0.0025, 9), known: 1, noPrice: 0, notRecorded: 3, bad: 0, noAi: 0, noAnswerUsd: 0, tokIn: 5000, tokOut: 400, tokCached: 0 },
    });
    // The new build: a skipped answer is answered and not abandoned; an unrated answer is not a 0.
    expect(m3).toMatchObject({
      key: 'M3', questions: 5, answered: 4, skipped: 1, refused: 1, failed: 0, failureDenominator: 5, failureRate: 0, abandoned: 0, unknown: 0,
      confidenceCounts: [0, 0, 1, 0, 0, 1, 0], confidenceRated: 2, confidenceUnrated: 2, confidenceMedian: 4.5, helpfulYes: 0, helpfulNo: 0, tutorTimeMs: 19_000,
    });
    // The build with the introduction: "show me where" (2) is answered, needs no source or rating, and costs $0.
    expect(m4).toMatchObject({
      key: 'M4', questions: 6, answered: 5, failed: 1, failureDenominator: 6, citedPct: 100, confidenceRated: 2, confidenceUnrated: 0, confidenceMedian: 6.5, helpfulUnrated: 4, hintsByLevel: [1, 0, 0],
      // 0.001735 + 0.0014 (3,000 in, 200 out) + 0.00085 (2,000 in, 100 out); the timeout is not recorded.
      cost: { usd: expect.closeTo(0.003985, 9), known: 3, noAi: 2, notRecorded: 1, tokIn: 9100, tokOut: 610 },
    });
    expect(m3).not.toHaveProperty('helpfulPct');
    expect(m1).not.toHaveProperty('confidenceMedian');
  });

  it('counts only answers the learner asked for as unrated', () => {
    const q = (seq: number, trigger: string, over: Partial<TutorQuestion> = {}): TutorQuestion =>
      ({ runId: 'r', seq, mode: 'voice', concept: 'imu', trigger, status: 'ok', endedBy: 'finished', citations: 1, ...over });
    const auto = ['mistake', 'success', 'reflection', 'revisit_check', ''].map((t, i) => q(i + 10, t));
    const asked = [q(1, 'question'), q(2, 'help'), q(3, 'question', { confidence: 5 }), q(4, 'question', { status: 'timeout' })];
    expect(summarizeTutor({ key: 'all' }, [...asked, ...auto], [])).toMatchObject({ questions: 9, answered: 8, confidenceRated: 1, confidenceUnrated: 2, confidenceMedian: 5 });
    expect(summarizeTutor({ key: 'all' }, auto, [])).toMatchObject({ confidenceRated: 0, confidenceUnrated: 0 });
    expect(auto.some(isRatable)).toBe(false);
  });

  it('per scene', () => {
    const { questions, hints } = totals(false);
    expect(summarizeTutorBy('scene', questions, hints).map((s) => [s.key, s.questions, s.failed, s.failureDenominator, s.tutorTimeMs, s.hintsByLevel])).toEqual([
      ['M1/M1 - ExoskeletonLearning', 3, 1, 2, 24_000, [0, 0, 1]],
      ['M1/Masonry', 5, 1, 5, 29_200, [1, 1, 0]],
      ['M2/M2 - Sensor Placing', 4, 1, 3, 14_000, [0, 0, 0]],
      ['M3/M3 - Masonry', 5, 0, 5, 19_000, [0, 0, 0]],
      ['M4/SocialIssues', 6, 1, 6, 23_000, [1, 0, 0]],
    ]);
  });

  it('dev trials only with the toggle; runs without the assistant never', () => {
    expect(totals(false).runs.map((r) => r.runId.slice(-4)).sort()).toEqual(['tu0a', 'tu0b', 'tu0c', 'tu0g', 'tu0h', 'tu0i']);
    expect(totals(false).questions).toHaveLength(23);
    expect(totals(true).runs.map((r) => r.runId.slice(-4)).sort()).toEqual(['tu0a', 'tu0b', 'tu0c', 'tu0d', 'tu0g', 'tu0h', 'tu0i']);
    expect(totals(true).questions).toHaveLength(25);
  });

  it('no questions: counts are 0 and every rate is absent, not 0 %', () => {
    const s = summarizeTutor({ key: 'all' }, [], []);
    expect(s).toMatchObject({ questions: 0, failed: 0, tutorTimeMs: 0 });
    for (const k of ['failureRate', 'latencyAvgMs', 'latencyMedianMs', 'latencyP90Ms', 'citedPct', 'helpfulPct', 'clearPct', 'confidenceMedian']) expect(s).not.toHaveProperty(k);
  });

  it('a busy exchange the learner walked away from is abandoned, not failed: the rate never passes 100 %', () => {
    const [q] = read(run('tu0b')).questions;
    const s = summarizeTutor({ key: 'x' }, [{ ...q, status: 'busy', endedBy: 'cancelled' }, { ...q, status: 'error', endedBy: 'error' }], []);
    expect(s).toMatchObject({ failed: 1, failureDenominator: 1, failureRate: 1, abandoned: 1 });
  });
});

describe('parseTutor', () => {
  it('keeps the order, joins the first rating of each item, and drops a missing or malformed request id', () => {
    const { questions } = read(run('tu0a'));
    expect(questions.map((q) => q.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(questions[0]).toMatchObject({ helpful: 'yes', clear: 'yes', requestId: requestIdOf('tu0a', 1), module: 'M1', scene: 'Masonry' });
    expect(questions[1]).toMatchObject({ helpful: 'no', clear: 'yes' });
    expect(questions[2]).not.toHaveProperty('helpful');
    expect(questions[3]).not.toHaveProperty('requestId');
    for (const requestId of ['ABCDEF0123456789ABCDEF0123456789', 'abc', 7, null]) {
      expect(parseTutor('r', parseEvents({ 1: { event: 'tutor_question', data: { n: 1, requestId } } })).questions[0]).not.toHaveProperty('requestId');
    }
  });

  it('counts ratings from another scene row or of a missing question as unmatched', () => {
    const b = read(run('tu0b'));
    expect(b.unmatchedRatings).toBe(2);
    expect(b.questions.find((q) => q.n === 4)).not.toHaveProperty('helpful');
  });

  it('reads unknown values as "other" and survives events with nothing usable in them', () => {
    expect(read(run('tu0b')).questions[4]).toMatchObject({ mode: 'other', status: 'other', endedBy: 'finished' });
    const odd = parseTutor('r', parseEvents([null, { event: 'tutor_question' }, { event: 'tutor_question', data: { n: 'x', heldMs: -5, citations: 'two', concept: 'a'.repeat(500) } }, { event: 'tutor_hint', data: { level: 9 } }, { event: 'tutor_rating' }, { event: 'tutor_new' }]));
    expect(odd).toMatchObject({ questions: [{ status: 'other', endedBy: 'other', citations: 0 }, { citations: 0 }], hints: [], unmatchedRatings: 1, eventCount: 5 });
    expect(odd.questions[1]).not.toHaveProperty('heldMs');
    expect(odd.questions[1].concept).toHaveLength(64);
  });
});

describe('confidence ratings (1 to 7)', () => {
  const rated = (value: unknown) => parseTutor('r', parseEvents([null, { event: 'tutor_question', data: { n: 1, status: 'ok', endedBy: 'finished' } }, { event: 'tutor_rating', data: { n: 1, item: 'confidence', value } }]));
  it('keeps whole numbers 1 to 7 and nothing else', () => {
    for (const v of [1, 4, 7]) expect(rated(v)).toMatchObject({ questions: [{ confidence: v }], unmatchedRatings: 0 });
    for (const v of [0, 8, 4.5, '5', 'yes', null]) {
      expect(rated(v).questions[0]).not.toHaveProperty('confidence');
      expect(rated(v).unmatchedRatings).toBe(1);
    }
  });
  it('the first rating stands; 3 or less is low; yes / no ratings stay what they were', () => {
    const g = read(run('tu0g')).questions, a = read(run('tu0a')).questions;
    expect(g.map((q) => q.confidence)).toEqual([6, 3, undefined, undefined, undefined]);
    expect(g.map(isLowRated)).toEqual([false, true, false, false, false]);
    expect(a.every((q) => q.confidence === undefined)).toBe(true);
    expect(a.map(isLowRated)).toEqual([false, true, false, true, false, false]);
  });
  it('the pages show only the rating questions that were asked', () => {
    const g = read(run('tu0g')).questions, a = read(run('tu0a')).questions;
    expect(ratingKinds([])).toEqual({ confidence: true, yesNo: false });
    expect(ratingKinds(g)).toEqual({ confidence: true, yesNo: false });
    expect(ratingKinds(a)).toEqual({ confidence: false, yesNo: true });
    expect(ratingKinds([...a, ...g])).toEqual({ confidence: true, yesNo: true });
  });
});

describe('answers, simpler answers and "show me where"', () => {
  const parse = (data: object) => parseTutor('r', parseEvents([null, { event: 'tutor_question', build: '1.1', data: { n: 1, trigger: 'question', status: 'ok', endedBy: 'finished', ...data } }])).questions[0];

  it('reads the two fields; older events stay exactly as they were', () => {
    expect(parse({ answerKind: 'locate', shown: 'eeg_headset' })).toMatchObject({ answerKind: 'locate', shown: 'eeg_headset', build: '1.1' });
    for (const k of ['answerKind', 'shown']) expect(read(run('tu0a')).questions[0]).not.toHaveProperty(k);
    expect(parse({ answerKind: 'something_new' }).answerKind).toBe('other');
    for (const shown of ['EEG', 'two words', '', 'a'.repeat(41), 7, null]) expect(parse({ answerKind: 'locate', shown })).not.toHaveProperty('shown');
    for (const answerKind of [undefined, null, 3]) expect(parse({ answerKind })).not.toHaveProperty('answerKind');
  });

  it('counts what learners asked for: no automatic hints, nothing without a reply, older replies as answers', () => {
    expect(askedFor(read(run('tu0h')).questions)).toEqual({
      rows: [{ kind: 'answer', n: 1, shown: 0 }, { kind: 'simpler', n: 1, shown: 0 }, { kind: 'locate', n: 2, shown: 1 }], total: 4, noKind: 0, noReply: 1,
    });
    // Older build: n 1, 2, 4 answered; n 3 is an automatic hint; the timeout and the cancelled one got no reply.
    expect(askedFor(read(run('tu0a')).questions)).toMatchObject({ rows: [{ n: 3 }, { n: 0 }, { n: 0 }], total: 3, noKind: 3, noReply: 2 });
    expect(askedFor([parse({ answerKind: 'new' })]).rows.map((r) => r.kind)).toEqual(['answer', 'simpler', 'locate', 'other']);
    expect(askedFor([])).toMatchObject({ total: 0, noReply: 0 });
  });

  it('"show me where" is never "not rated"', () => {
    expect([parse({ answerKind: 'locate' }), parse({ answerKind: 'simpler' }), parse({})].map(isRatable)).toEqual([false, true, true]);
  });

  it('who was shown how to ask, and who then never asked', () => {
    const of = (...ids: string[]) => introSummary(ids.map((id) => ({ participantId: run(id).participantId, run: read(run(id)) })));
    expect(read(run('tu0h')).intro).toBe('elia');
    expect(read(run('tu0a'))).not.toHaveProperty('intro');
    expect(of('tu0a', 'tu0h', 'tu0i')).toEqual({ people: 2, byElia: 1, neverAsked: 1 });
    expect(of('tu0a')).toEqual({ people: 0, byElia: 0, neverAsked: 0 });
    // The same person in two sessions: the introduction in one, a question in the other.
    expect(introSummary([{ participantId: 'p', run: read(run('tu0i')) }, { participantId: 'p', run: read(run('tu0a')) }])).toEqual({ people: 1, byElia: 0, neverAsked: 0 });
    // The first one stands; a plain tutor_link is only the connection.
    const link = (...data: object[]) => parseTutor('r', parseEvents([null, ...data.map((d) => ({ event: 'tutor_link', data: { available: true, ...d } }))]));
    expect(link({}, { intro: 'poster' }, { intro: 'elia' }).intro).toBe('other');
    expect(link({}, { intro: 'card' }).intro).toBe('card');
    for (const d of [{}, { intro: 3 }, { intro: null }]) expect(link(d)).not.toHaveProperty('intro');
    expect(introText(undefined)).toBe('not recorded');
  });

  it('keeps app builds apart', () => {
    const rows = tutorByBuild(analysis(false).sessions.filter(hasTutor).map((s) => ({ build: s.build, startedMs: s.startedMs, ...read(s) })));
    // Automatic in the first build: tu0a n 3; tu0b n 2, 3, 4.
    expect(rows.map((r) => [r.build, r.sessions, r.asked, r.automatic, r.hints])).toEqual([['1.0.0+20261222.abc1234', 4, 13, 4, 3], ['1.0.0+20261224.def5678', 2, 5, 1, 1]]);
    expect(rows[1].cost).toMatchObject({ known: 3, noAi: 2, notRecorded: 1 });
  });
});

describe('tutorByVisit', () => {
  it('puts tutor time beside each scene visit', () => {
    const s = run('tu0a');
    expect(tutorByVisit(s, read(s)).map((v) => [v.seq, v.scene, v.durationSec, v.summary.questions, v.summary.tutorTimeMs])).toEqual([
      [1, 'Masonry', 540, 3, 24_200], [2, 'M1 - ExoskeletonLearning', 540, 3, 24_000],
    ]);
  });
  it('still lists questions whose scene row is missing', () => {
    const s = run('tu0a');
    expect(tutorByVisit({ sceneVisits: s.sceneVisits.slice(1) }, read(s)).map((v) => [v.seq, v.scene, v.summary.questions]))
      .toEqual([[2, 'M1 - ExoskeletonLearning', 3], [null, 'Masonry', 3]]);
  });
});

it('data checks: tutor events without the flag, unknown values, unmatched ratings', () => {
  const on = new Set(dataset.sessions.filter(hasTutor).map((s) => s.runId));
  expect(tutorChecks(dataset.sessions.map(read), (id) => on.has(id))).toEqual({ unflaggedRuns: [run('tu0e').runId], unknownValues: 1, unmatchedRatings: 3, badCounts: 0, unpriced: ['made-up-model'] });
});

it('tutorPresence: whether there are tutor sessions, and the dev trials among them', () => {
  const study = (id: string) => analysis(false).study(id).included;
  expect(tutorPresence(dataset.sessions, study)).toEqual({ exists: true, devTrials: 1 });
  expect(tutorPresence([run('tu0e'), run('tu0f')], study)).toEqual({ exists: false, devTrials: 0 });
});

it('tutorScope: the last 30 days, today included, unless a date is set', () => {
  const at = (days: number, over = {}) => ({ schemaVersion: 3, llmAssistant: true, startedMs: NOW - days * 86_400_000, ...over });
  const all = [at(0), at(29), at(30), at(1, { llmAssistant: false })];
  expect(tutorScope(all, false, NOW)).toEqual([all[0], all[1]]);
  expect(tutorScope(all, true, NOW)).toEqual([all[0], all[1], all[2]]);
});

it('hasTutor needs schemaVersion 3 and the flag; isTutorLive a heartbeat under 5 minutes old and no end', () => {
  expect(hasTutor({ schemaVersion: 3, llmAssistant: true })).toBe(true);
  for (const s of [{ schemaVersion: 3 }, { schemaVersion: 3, llmAssistant: false }, { schemaVersion: 2, llmAssistant: true }, { llmAssistant: true }]) expect(hasTutor(s)).toBe(false);
  expect(isTutorLive(run('tu0c'), NOW)).toBe(true);
  expect(isTutorLive(run('tu0c'), NOW + 5 * 60_000)).toBe(false);
  expect(isTutorLive(run('tu0a'), NOW)).toBe(false);
});
