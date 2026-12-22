// D3 question-quality rows (quality.ts).
import { describe, expect, it } from 'vitest';
import type { ItemStats, QuestionSummary } from './aggregate.ts';
import { optionsText, qualityRows } from './quality.ts';

const q = (over: Partial<QuestionSummary>): QuestionSummary => ({
  questionId: 'm2_post1_emg_sensor_placement', module: 'M2', phase: 'post', n: 20, graded: true, correctPct: 45,
  meanAttempts: 1, pctMultiAttempt: 0,
  choices: [
    { key: 'B', choice: 'B', choiceText: 'Forearm', n: 9, correct: true },
    { key: 'A', choice: 'A', choiceText: 'Lower back', n: 7, correct: false },
    { key: 'C', choice: 'C', n: 4, correct: false },
  ],
  topWrongChoice: { key: 'A', choice: 'A', choiceText: 'Lower back', n: 7 },
  ...over,
});

describe('qualityRows', () => {
  it('one row per graded question: % correct, n, discrimination, top distractor with its share, every option', () => {
    const items: ItemStats[] = [{ questionId: 'm2_post1_emg_sensor_placement', module: 'M2', phase: 'post', n: 20, difficultyPct: 45, discrimination: 0.31 }];
    const [r] = qualityRows([q({}), q({ questionId: 'survey', graded: false })], items);
    expect(r).toMatchObject({ label: 'Post 1 · emg sensor placement', n: 20, correctPct: 45, discrimination: 0.31 });
    expect(r.topDistractor).toEqual({ key: 'A', choice: 'A', text: 'Lower back', n: 7, pct: 35, correct: false });
    expect(r.options.map((o) => [o.text, o.n])).toEqual([['Forearm', 9], ['Lower back', 7], ['C', 4]]);
    expect(optionsText(r.options)).toBe('Forearm: 9 (45 %) [correct]; Lower back: 7 (35 %); C: 4 (20 %)');
  });
  it('discrimination is null without item stats (below itemAnalysisMinN); no distractor when nobody was wrong', () => {
    const [r] = qualityRows([q({ topWrongChoice: undefined, choices: [{ key: 'B', choice: 'B', n: 3, correct: true }] })], []);
    expect(r.discrimination).toBeNull();
    expect(r.topDistractor).toBeNull();
  });
});
