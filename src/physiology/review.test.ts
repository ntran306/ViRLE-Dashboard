import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { matchesRun, parseReview, parseReviewBundle } from './review.ts';

const sample = {
  participantId: '999999', studySessionId: 'dev-qa', baselineUsable: true, windowSeconds: 60,
  checkIns: [{
    workloadCheckInId: 'check-1', moduleId: '2', stepId: '2.13', referenceAtUtc: '2026-12-28T20:01:00Z',
    sensorWindowStartUtc: '2026-12-28T20:00:00Z', sensorWindowEndUtc: '2026-12-28T20:01:00Z',
    status: 'review', flags: ['overlaps_logged_assessment'], coverage: { PI: 1, EA: 0.95 },
    mentalDemandRating: 0, physicalDemandRating: 5, frustrationRating: 7,
  }],
};

describe('physiology file review', () => {
  it('retains the dev trial flag, observed coverage and a zero rating', () => {
    const review = parseReview(sample);
    expect(review.checkIns[0]).toMatchObject({ flags: ['overlaps_logged_assessment'], mentalDemandRating: 0, coverage: { PI: 1, EA: 0.95 } });
    expect(matchesRun(review, { participantId: '999999', runId: 'dev-qa' })).toBe(true);
    expect(matchesRun(review, { participantId: '999999', runId: 'other-run' })).toBe(false);
    expect(matchesRun(review, { participantId: '100001', runId: 'dev-qa' })).toBe(false);
  });

  it('rejects invalid durations, mislabeled flagged windows and dashboard summaries', () => {
    for (const changes of [{ sensorWindowStartUtc: '2026-12-28T19:59:59Z' }, { status: 'ready_for_review' }]) {
      expect(() => parseReview({ ...sample, checkIns: [{ ...sample.checkIns[0], ...changes }] })).toThrow();
    }
    expect(() => parseReview([{ Participant: '999999', 'Run id': 'dev-qa' }])).toThrow();
  });
});

describe('physiology session bundle', () => {
  const manifest = { schemaVersion: 1, complete: true, context: {
    participantId: sample.participantId, studySessionId: sample.studySessionId,
  } };
  const report = { status: 'reviewed', checkIns: sample.checkIns, baselineUsable: true };
  const archive = (meta: unknown, review: unknown) => zipSync({
    'manifest.json': strToU8(JSON.stringify(meta)),
    'workload_review.json': strToU8(JSON.stringify(review)),
    'emotibit_samples.csv': strToU8('Unneeded for displaying the saved review'),
  });
  it('reads the compact review and exact session identity from the standard ZIP', () => {
    const review = parseReviewBundle(archive(manifest, report));
    expect(matchesRun(review, { participantId: '999999', runId: 'dev-qa' })).toBe(true);
    expect(review.checkIns[0].flags).toEqual(['overlaps_logged_assessment']);
    expect(parseReviewBundle(archive(manifest, { status: 'no_check_ins', checkIns: [] })).checkIns).toEqual([]);
  });
  it('rejects incomplete bundles, missing metadata and unavailable reviews', () => {
    expect(() => parseReviewBundle(archive({ ...manifest, complete: false }, report))).toThrow(/completed/);
    expect(() => parseReviewBundle(archive(manifest, { status: 'unavailable' }))).toThrow(/unavailable/);
    expect(() => parseReviewBundle(zipSync({ 'workload_review.json': strToU8('{}') }))).toThrow(/manifest/);
  });
  it('rejects oversized review metadata without expanding the raw samples', () => {
    const large = 'x'.repeat(2 * 1024 * 1024 + 1);
    expect(() => parseReviewBundle(archive(manifest, { ...report, extra: large }))).toThrow(/too large/);
    expect(parseReviewBundle(zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'workload_review.json': strToU8(JSON.stringify(report)),
      'emotibit_samples.csv': strToU8(large),
    })).checkIns).toHaveLength(1);
  });
});
