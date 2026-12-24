// "By module" / "By scene": how the tutor did in each. The table merges what belongs together ("29 % (2 of 7)"); its
// CSV has every count in a column of its own.
import { CsvButton } from '../components/CsvButton.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import ui from '../components/ui.module.css';
import { tableCsv } from '../export/tableCsv.ts';
import { fmtPct, fmtSecAsMin } from '../lib/format.ts';
import { costUsd, type TutorSummary } from '../model/index.ts';
import { SUMMARY_CSV } from './questionCsv.ts';
import { confidenceText, costText, failurePct, failureText, fmtSec, ratingText, TUTOR_DEFS } from './tutorText.ts';

const NUMBERS: Column<TutorSummary>[] = [
  { key: 'questions', label: 'Questions', value: (s) => s.questions, num: true, title: TUTOR_DEFS.questions },
  { key: 'answered', label: 'Answered', value: (s) => s.answered, num: true, title: TUTOR_DEFS.answered },
  { key: 'refused', label: 'Declined', value: (s) => s.refused, num: true, title: TUTOR_DEFS.refused },
  { key: 'abandoned', label: 'Abandoned', value: (s) => s.abandoned, num: true, title: TUTOR_DEFS.abandoned },
  { key: 'failure', label: 'Failure rate', value: failurePct, render: failureText, num: true, title: TUTOR_DEFS.failed },
  { key: 'median', label: 'Median response', value: (s) => s.latencyMedianMs, render: (s) => fmtSec(s.latencyMedianMs), num: true, title: TUTOR_DEFS.response },
  { key: 'p90', label: '90 % within', value: (s) => s.latencyP90Ms, render: (s) => fmtSec(s.latencyP90Ms), num: true, title: TUTOR_DEFS.p90 },
  { key: 'cited', label: 'With sources', value: (s) => s.citedPct, render: (s) => fmtPct(s.citedPct), num: true, title: TUTOR_DEFS.cited },
  { key: 'confidence', label: 'Confidence', value: (s) => s.confidenceMedian, render: confidenceText, num: true, title: TUTOR_DEFS.confidence },
  { key: 'helpful', label: 'Helpful', value: (s) => s.helpfulPct, render: (s) => ratingText(s.helpfulYes, s.helpfulNo, s.helpfulPct), num: true, title: TUTOR_DEFS.helpful },
  { key: 'clear', label: 'Clear', value: (s) => s.clearPct, render: (s) => ratingText(s.clearYes, s.clearNo, s.clearPct), num: true, title: TUTOR_DEFS.clear },
  { key: 'hints', label: 'Hints 1 / 2 / 3', value: (s) => s.hintsByLevel[0] + s.hintsByLevel[1] + s.hintsByLevel[2], render: (s) => s.hintsByLevel.join(' / '), num: true, title: TUTOR_DEFS.hints },
  { key: 'time', label: 'Tutor time', value: (s) => s.tutorTimeMs, render: (s) => fmtSecAsMin(s.tutorTimeMs / 1000), num: true, title: TUTOR_DEFS.time },
  { key: 'cost', label: 'Cost', value: (s) => costUsd(s.cost), render: (s) => costText(s.cost, s.questions), num: true, title: TUTOR_DEFS.cost },
];

/** `kinds`: which rating questions the learners in view were asked. The CSV always has both. */
export function TutorSummaryTable({ by, rows, kinds }: { by: 'module' | 'scene'; rows: TutorSummary[]; kinds: { confidence: boolean; yesNo: boolean } }) {
  const numbers = NUMBERS.filter((c) => (c.key === 'cost' ? rows.some((s) => costUsd(s.cost) !== undefined) : c.key === 'confidence' ? kinds.confidence : c.key === 'helpful' || c.key === 'clear' ? kinds.yesNo : true));
  const title = by === 'module' ? 'How does the tutor do in each module?' : 'And in each scene?';
  const names: Column<TutorSummary>[] = [
    {
      key: 'module', label: 'Module', value: (s) => s.module ?? 'unknown',
      render: (s) => <span className={ui.nowrap}><span className={ui.modDot} style={{ background: `var(--mod-${s.module})` }} />{s.module ?? 'unknown'}</span>,
    },
    ...(by === 'scene' ? [{ key: 'scene', label: 'Scene', value: (s: TutorSummary) => s.scene ?? 'unknown' }] : []),
  ];
  return (
    <section className={ui.card} aria-label={title}>
      <header className={ui.cardHead}>
        <h2 className={ui.cardTitle}>{title}</h2>
        <CsvButton id={`tutor-by-${by}`} title={`AI tutor by ${by}`} rows={rows.length} csv={() => tableCsv(by === 'scene' ? SUMMARY_CSV : SUMMARY_CSV.filter((c) => c.key !== 'scene'), rows)} />
      </header>
      <DataTable columns={[...names, ...numbers]} rows={rows} rowKey={(s) => s.key} caption={title} empty="No tutor questions or hints here." />
    </section>
  );
}
