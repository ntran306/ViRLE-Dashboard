// D3 "Which questions work?": one table, one row per graded question: % correct (first attempt), n, discrimination
// (V13's point-biserial; "–" below itemAnalysisMinN), the top distractor with its share, and every option's count.
// CSV through the table's own button.
import { Check } from 'lucide-react';
import { useMemo } from 'react';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { clip, fmtPct, phaseTag } from '../lib/format.ts';
import type { ItemStats, ModulesConfig, QuestionSummary } from '../model/index.ts';
import { optionsText, qualityRows, type QualityRow } from '../model/quality.ts';
import styles from './quality.module.css';

const fmtR = (r: number | null): string => (r === null ? '–' : r.toFixed(2));

export function QuestionQuality({ questions, items, config, onSelect }: {
  questions: readonly QuestionSummary[]; items: readonly ItemStats[]; config: ModulesConfig; onSelect: (questionId: string) => void;
}) {
  const rows = useMemo(() => qualityRows(questions, items, config), [questions, items, config]);
  const smallN = config.smallN;
  const minN = config.itemAnalysisMinN;

  const columns: Column<QualityRow>[] = [
    { key: 'module', label: 'Module', value: (r) => r.module, render: (r) => <><span className={ui.modDot} style={{ background: `var(--mod-${r.module})` }} />{r.module}</> },
    { key: 'phase', label: 'Phase', value: (r) => phaseTag(r.phase), render: (r) => <span className={ui.tag}>{phaseTag(r.phase)}</span> },
    {
      key: 'question', label: 'Question', value: (r) => r.label, csv: (r) => r.label,
      render: (r) => <button type="button" className={ui.linkButton} style={{ textAlign: 'left' }} title={`${r.questionId}: show its choice breakdown`} onClick={() => onSelect(r.questionId)}>{clip(r.label, 70)}</button>,
    },
    { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
    { key: 'correct', label: '% correct (1st attempt)', value: (r) => r.correctPct, render: (r) => fmtPct(r.correctPct), bar: (r) => r.correctPct, num: true, small: (r) => r.n < smallN },
    {
      key: 'disc', label: 'Discrimination', num: true, value: (r) => r.discrimination, csv: (r) => r.discrimination,
      title: `Point-biserial: item correct (0/1) vs the rest of the same module + phase. ≥ 0.2 separates stronger from weaker learners; – when n < ${minN}.`,
      render: (r) => <span title={r.discrimination === null ? `Needs n ≥ ${minN} and some variance` : undefined}>{fmtR(r.discrimination)}</span>,
    },
    {
      key: 'top', label: 'Top wrong answer', value: (r) => r.topDistractor?.text ?? '',
      csv: (r) => (r.topDistractor ? `${r.topDistractor.text} (${r.topDistractor.n}, ${Math.round(r.topDistractor.pct)} %)` : ''),
      render: (r) => r.topDistractor
        ? <span title={r.topDistractor.text}>{clip(r.topDistractor.text, 40)} <span className={ui.meta}>{Math.round(r.topDistractor.pct)} % ({r.topDistractor.n})</span></span>
        : <span className={ui.meta}>none</span>,
    },
    {
      key: 'options', label: 'All options (n)', value: (r) => optionsText(r.options), csv: (r) => optionsText(r.options),
      render: (r) => (
        <span className={styles.options} title={optionsText(r.options)}>
          {r.options.map((o) => (
            <span key={o.choice} className={o.correct === true ? styles.correct : r.topDistractor?.choice === o.choice ? styles.top : undefined}>
              {o.correct === true ? <Icon icon={Check} size={14} label="correct" /> : null}{clip(o.text, 34)} <b>{o.n}</b>
            </span>
          ))}
        </span>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns} rows={rows} rowKey={(r) => r.questionId} caption="Question quality" maxHeight={560}
      download={{ id: 'd3', title: 'Which questions work?' }} empty="No graded questions for the current filters."
    />
  );
}
