// D3 question quality: one row per graded question with % correct (first attempt), n, discrimination (V13's
// point-biserial, null below itemAnalysisMinN), the top distractor and every option's count. Pure.
import type { ItemStats, QuestionSummary } from './aggregate.ts';
import type { ModuleId, ModulesConfig, Phase } from './types.ts';
import { questionLabel } from './visuals.ts';

export interface OptionCount { key: string; choice: string; text: string; n: number; pct: number; correct: boolean | null; mixed?: true }
export interface QualityRow {
  questionId: string; module: ModuleId; phase: Phase; label: string;
  n: number;
  /** % correct of the first answer per session (graded answers). */
  correctPct: number | null;
  /** Point-biserial item ↔ rest-score; null when n < itemAnalysisMinN or no variance. */
  discrimination: number | null;
  /** The most-picked wrong option and its share of all answers. */
  topDistractor: OptionCount | null;
  /** Every option, most picked first. */
  options: OptionCount[];
}

export function qualityRows(questions: readonly QuestionSummary[], items: readonly ItemStats[], config?: ModulesConfig): QualityRow[] {
  const byId = new Map(items.map((i) => [i.questionId, i]));
  return questions.filter((q) => q.graded).map((q) => {
    const total = q.choices.reduce((s, c) => s + c.n, 0);
    const options = q.choices.map((c) => ({ key: c.key, choice: c.choice, text: c.choiceText ?? c.choice, n: c.n, pct: total ? (100 * c.n) / total : 0, correct: c.correct, ...(c.mixed ? { mixed: c.mixed } : {}) }));
    const top = q.topWrongChoice ? options.find((o) => o.key === q.topWrongChoice?.key) ?? null : null;
    return {
      questionId: q.questionId, module: q.module, phase: q.phase, label: questionLabel(q, config),
      n: q.n, correctPct: q.correctPct, discrimination: byId.get(q.questionId)?.discrimination ?? null,
      topDistractor: top, options,
    };
  });
}

/** "B. Lower back (12, 40 %) ✓" style list for the CSV and tooltips: `text n (pct %)`, correct marked. */
export function optionsText(options: readonly OptionCount[]): string {
  return options.map((o) => `${o.text}: ${o.n} (${Math.round(o.pct)} %)${o.correct === true ? ' [correct]' : o.mixed ? ' [marked right in some runs, wrong in others]' : ''}`).join('; ');
}
