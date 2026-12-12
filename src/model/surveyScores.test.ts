// D4 survey chain on the committed synthetic CSV (fixtures/surveys-synthetic.csv) and the synthetic-200 fixture:
// parse → column selection (name / email locked, free text off) → stored record → join with sessions → scores per
// participant, unmatched lists, survey_scores.csv rows, flow-chart IDs and the correlation table.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadFixture, ROOT } from '../test/fixtures.ts';
import { defaultConfig } from './config.ts';
import { correlationTable } from './correlation.ts';
import { flowCounts } from './flow.ts';
import { normalize } from './normalize.ts';
import { buildSurveyDataset, parseSurveyCsv, type SurveyDataset } from './survey.ts';
import {
  activeSurveys, fmtScore, matchSurveyRows, participantIdSet, participantScores, scoreColumns, scoreValue, surveyFlowIds,
  surveyKey, surveyScoreRows,
} from './surveyScores.ts';
import { canBeId, columnChoices, datasetNameFromFile, lockReason, pickNote, setupUpload } from './surveyUpload.ts';
import type { Session } from './types.ts';

const CSV_TEXT = readFileSync(`${ROOT}fixtures/surveys-synthetic.csv`, 'utf8');
const NOW = Date.UTC(2026, 11, 10);

function uploadSynthetic(instrument = 'SUS') {
  const csv = parseSurveyCsv(CSV_TEXT);
  const setup = setupUpload(csv);
  const choices = columnChoices(setup, setup.picks, setup.idColumn);
  const { dataset, report } = buildSurveyDataset({ csv, idColumn: setup.idColumn ?? -1, columns: choices, name: 'Synthetic', instrument });
  const stored: SurveyDataset = { ...dataset, by: 'you', atMs: NOW };
  return { csv, setup, choices, stored, report };
}

describe('upload: parsing and column selection', () => {
  const { csv, setup, choices } = uploadSynthetic();
  const col = (h: string) => setup.profile[csv.headers.indexOf(h)];

  it('reads 20 rows and guesses the ID column', () => {
    expect(csv.errors).toEqual([]);
    expect(csv.rows).toHaveLength(20);
    expect(csv.headers[setup.idColumn ?? -1]).toBe('participant_id');
  });

  it('locks the name and email columns with a reason; they can be neither a score nor the ID', () => {
    for (const h of ['name', 'email']) {
      expect(lockReason(col(h))).toMatch(/^Personal data/);
      expect(canBeId(col(h))).toBe(false);
    }
    expect(lockReason(col('email'))).toContain('email');
    // Even ticked by hand, a locked column is never passed on.
    const forced = setup.picks.map((p) => ({ ...p, use: true }));
    const picked = columnChoices(setup, forced, setup.idColumn).map((c) => csv.headers[c.index]);
    expect(picked).not.toContain('name');
    expect(picked).not.toContain('email');
    expect(picked).not.toContain('participant_id');
  });

  it('ticks the score columns, leaves the category and free text off by default', () => {
    expect(choices.map((c) => [csv.headers[c.index], c.type])).toEqual([['sus_total', 'number'], ['nasa_tlx', 'number']]);
    expect(col('comments').kind).toBe('text');
    expect(pickNote(col('comments'))).toMatch(/off by default/);
    expect(lockReason(col('comments'))).toBeNull();
    expect(pickNote(col('group'))).toMatch(/codes/);
  });

  it('a number column picked as category is stored as text; a non-number column is never stored as a number', () => {
    const picks = setup.picks.map((p) => (csv.headers[p.index] === 'group' ? { ...p, use: true, type: 'number' as const } : p));
    const types = Object.fromEntries(columnChoices(setup, picks, setup.idColumn).map((c) => [csv.headers[c.index], c.type]));
    expect(types.group).toBe('category');
  });

  it('names a dataset after its file', () => {
    expect(datasetNameFromFile('SUS_wave_1.csv')).toBe('SUS wave 1');
  });
});

describe('upload: the stored record', () => {
  const { stored, report } = uploadSynthetic();
  it('keeps only the picked scores under normalized IDs, with no personal data', () => {
    expect(Object.keys(stored.rows)).toHaveLength(20);
    expect(stored.columns).toEqual({ c00: { label: 'sus_total', type: 'number' }, c01: { label: 'nasa_tlx', type: 'number' } });
    expect(stored.rows.user11).toEqual({ c00: 60, c01: 30 });
    const text = JSON.stringify(stored);
    expect(text).not.toMatch(/@example\.com|Test /);
    expect(report).toEqual({ blankIds: [], invalidIds: [], duplicateIds: [], emptyRows: [], droppedCells: [] });
  });
});

describe('join with the synthetic-200 sessions', () => {
  const { stored } = uploadSynthetic();
  const dataset = normalize(loadFixture('synthetic-200'), defaultConfig, NOW);
  const sessions = dataset.sessions;
  const active = activeSurveys(new Map([['ds1', stored], ['old', { ...stored, name: 'Older' }]]), new Map([['SUS', { datasetId: 'ds1' }]]));
  const user = (id: string) => sessions.find((s) => s.participantId === id) as Session;

  it('picks the dataset the pointer names, and skips a pointer to a missing or other-instrument dataset', () => {
    expect(active.map((a) => a.datasetId)).toEqual(['ds1']);
    expect(activeSurveys(new Map([['ds1', stored]]), new Map([['UEQ', { datasetId: 'ds1' }], ['SUS', { datasetId: 'gone' }]]))).toEqual([]);
  });

  it('shows each participant their own scores', () => {
    const cols = scoreColumns(active);
    expect(cols.map((c) => c.id)).toEqual(['SUS.c00', 'SUS.c01']);
    expect(scoreValue(active, cols[0], user('User12').participantId)).toBe(97.5);
    expect(scoreValue(active, cols[1], ' user12 ')).toBe(67);
    expect(scoreValue(active, cols[0], 'User31')).toBeUndefined();
    const [p] = participantScores(active, 'User13');
    expect(p).toMatchObject({ instrument: 'SUS', datasetName: 'Synthetic', matched: true });
    expect(p.cells.map((c) => fmtScore(c.value))).toEqual(['87.5', '92']);
    expect(participantScores(active, 'User99')[0].matched).toBe(false);
    expect(surveyKey('pending')).toBeNull();
  });

  it('lists the unmatched IDs on both sides', () => {
    const m = matchSurveyRows(stored.rows, sessions, sessions);
    expect(m.surveyOnly).toEqual(['user14']);            // synthetic-200 has no User14
    expect(m.matched).toHaveLength(19);
    expect(m.participantOnly).toContain('user1');
    expect(m.participantOnly).not.toContain('user11');
  });

  it('feeds the flow chart: Enrolled counts the survey-only ID, the side note lists it', () => {
    const flowIn = { allSessions: sessions, filters: { env: 'all' as const, dev: true }, study: () => ({ included: true, source: 'auto' as const, reasons: [] }) };
    const without = flowCounts(flowIn);
    const withSurveys = flowCounts(flowIn, undefined, surveyFlowIds(active));
    expect(withSurveys.enrolled.participants).toBe(without.enrolled.participants + 1);
    expect(withSurveys.surveysOnly?.ids).toEqual(['user14']);
    expect(surveyFlowIds([])).toBeNull();
  });

  it('writes survey_scores.csv in long format, optionally only for some participants', () => {
    const rows = surveyScoreRows(active);
    expect(rows).toHaveLength(40);
    expect(rows.slice(0, 2)).toEqual([
      { participantId: 'user11', instrument: 'SUS', column: 'sus_total', value: 60 },
      { participantId: 'user11', instrument: 'SUS', column: 'nasa_tlx', value: 30 },
    ]);
    expect(surveyScoreRows(active, participantIdSet([user('User12')])).map((r) => r.value)).toEqual([97.5, 67]);
  });

  it('builds the correlation table: 3 measures × 5 modules × 2 score columns, with n', () => {
    const table = correlationTable(sessions, active, defaultConfig.smallN);
    expect(table).toHaveLength(30);
    const minutesM0 = table.find((r) => r.measure === 'minutes' && r.module === 'M0' && r.column.key === 'c00');
    expect(minutesM0?.n).toBeGreaterThanOrEqual(3);
    expect(minutesM0?.r).not.toBeNull();
    for (const r of table) {
      if (r.n < 3) expect(r.r).toBeNull();
      expect(r.small).toBe(r.n < defaultConfig.smallN);
      if (r.r !== null) expect(Math.abs(r.r)).toBeLessThanOrEqual(1);
    }
  });
});
