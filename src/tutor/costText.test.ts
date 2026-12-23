import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tableCsv } from '../export/tableCsv.ts';
import { parseEvents, parseTutor, summarizeTutor, type CostSummary } from '../model/index.ts';
import { QUESTION_CSV, SUMMARY_CSV } from './questionCsv.ts';
import { costText, fmtUsd, missingCostText, usdCell } from './tutorText.ts';

const c = (over: Partial<CostSummary>): CostSummary => ({ usd: 0, known: 0, noPrice: 0, notRecorded: 0, bad: 0, noAnswerUsd: 0, tokIn: 0, tokOut: 0, tokCached: 0, ...over });

describe('how costs read', () => {
  it.each<[number | undefined, string]>([
    [undefined, '–'], [0, '$0'], [0.0000028, '< $0.0001'], [0.001735, '$0.0017'], [0.019085, '$0.0191'], [0.0999, '$0.0999'], [0.09996, '$0.10'], [0.68, '$0.68'], [1234.5, '$1,234.50'],
  ])('%s reads %s', (usd, text) => { expect(fmtUsd(usd)).toBe(text); });

  it('a group without a cost says why, never $0', () => {
    expect(costText(c({ notRecorded: 3 }), 3)).toBe('not recorded');
    expect(costText(c({ noPrice: 1, notRecorded: 1 }), 2)).toBe('price not set');
    expect(costText(c({}), 0)).toBe('–');
    expect(costText(c({ usd: 0.015615, known: 9, notRecorded: 5 }), 14)).toBe('$0.0156 (9 of 14)');
    expect(costText(c({ usd: 0.00347, known: 2 }), 2)).toBe('$0.0035');
    expect(missingCostText(c({ notRecorded: 5, noPrice: 1, bad: 2 }))).toBe('5 not recorded, 1 from a model without a price, 2 with impossible counts');
    expect(missingCostText(c({ known: 4 }))).toBe('');
  });
});

describe('costs in the CSV files', () => {
  const [q] = parseTutor('r', parseEvents({ 1: { event: 'tutor_question', module: 'M3', headsetMs: Date.UTC(2026, 11, 23), data: { n: 1, trigger: 'question', status: 'ok', endedBy: 'finished', model: 'gemini-3.5-flash-lite', calls: 2, tokIn: 4100, tokOut: 310, tokCached: 1000 } } })).questions;
  const cell = (csv: string, column: string) => { const [head, row] = csv.split('\r\n').map((l) => l.split(',')); return row[head.indexOf(column)]; };

  it('keep every digit, where other numbers stop at 4 decimals', () => {
    expect(cell(tableCsv(QUESTION_CSV, [q], 'v'), 'cost_usd_est')).toBe('0.001735');
    expect(cell(tableCsv(SUMMARY_CSV, [summarizeTutor({ key: 'M3' }, [q], [])], 'v'), 'cost_usd_est')).toBe('0.001735');
    expect(usdCell(0.1 + 0.2)).toBe(0.3);
  });
  it('are empty, not 0, without an estimate', () => {
    const none = { ...q, usage: undefined };
    expect(cell(tableCsv(QUESTION_CSV, [none], 'v'), 'cost_usd_est')).toBe('');
    expect(cell(tableCsv(QUESTION_CSV, [none], 'v'), 'cost_state')).toBe('not_recorded');
    expect(cell(tableCsv(SUMMARY_CSV, [summarizeTutor({ key: 'M3' }, [none], [])], 'v'), 'cost_usd_est')).toBe('');
  });
  it('every money column of the page has its own CSV value', () => {
    for (const f of ['charts/tutor.tsx', 'pages/TutorPage.tsx']) {
      const lines = readFileSync(resolve(import.meta.dirname, '..', f), 'utf8').split('\n').filter((l) => /key: '/.test(l) && /fmtUsd|costText/.test(l));
      expect(lines.length, f).toBeGreaterThan(0);
      for (const l of lines) expect(l, f).toMatch(/csv: .*usdCell/);
    }
  });
});
