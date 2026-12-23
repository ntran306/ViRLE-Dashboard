// "By module" / "By scene": how the tutor did in each. The table merges what belongs together ("29 % (2 of 7)"); its
// CSV has every count in a column of its own.
import { CsvButton } from '../components/CsvButton.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import ui from '../components/ui.module.css';
import { tableCsv, type CsvColumn } from '../export/tableCsv.ts';
import { fmtPct, fmtSecAsMin } from '../lib/format.ts';
import type { TutorSummary } from '../model/index.ts';
import { confidenceText, failurePct, failureText, fmtSec, ratingText, TUTOR_DEFS } from './tutorText.ts';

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
];
const num = (label: string, value: (s: TutorSummary) => number | undefined): CsvColumn<TutorSummary> => ({ key: label, label, value, num: true });
const CSV: CsvColumn<TutorSummary>[] = [
  { key: 'module', label: 'module', value: (s) => s.module },
  { key: 'scene', label: 'scene', value: (s) => s.scene },
  num('questions', (s) => s.questions), num('answered', (s) => s.answered), num('skipped', (s) => s.skipped), num('declined', (s) => s.refused), num('abandoned', (s) => s.abandoned),
  num('failed', (s) => s.failed), num('failure_denominator', (s) => s.failureDenominator), num('failure_pct', failurePct), num('unknown', (s) => s.unknown),
  num('response_avg_ms', (s) => s.latencyAvgMs), num('response_median_ms', (s) => s.latencyMedianMs), num('response_p90_ms', (s) => s.latencyP90Ms),
  num('with_sources_pct', (s) => s.citedPct),
  num('helpful_yes', (s) => s.helpfulYes), num('helpful_no', (s) => s.helpfulNo), num('helpful_unrated', (s) => s.helpfulUnrated), num('helpful_pct', (s) => s.helpfulPct),
  num('clear_yes', (s) => s.clearYes), num('clear_no', (s) => s.clearNo), num('clear_unrated', (s) => s.clearUnrated), num('clear_pct', (s) => s.clearPct),
  num('confidence_median', (s) => s.confidenceMedian), num('confidence_unrated', (s) => s.confidenceUnrated),
  ...[1, 2, 3, 4, 5, 6, 7].map((k) => num(`confidence_${k}`, (s) => s.confidenceCounts[k - 1])),
  num('hints_level_1', (s) => s.hintsByLevel[0]), num('hints_level_2', (s) => s.hintsByLevel[1]), num('hints_level_3', (s) => s.hintsByLevel[2]),
  num('tutor_time_ms', (s) => s.tutorTimeMs),
];

/** `kinds`: which rating questions the learners in view were asked. The CSV always has both. */
export function TutorSummaryTable({ by, rows, kinds }: { by: 'module' | 'scene'; rows: TutorSummary[]; kinds: { confidence: boolean; yesNo: boolean } }) {
  const numbers = NUMBERS.filter((c) => (c.key === 'confidence' ? kinds.confidence : c.key === 'helpful' || c.key === 'clear' ? kinds.yesNo : true));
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
        <CsvButton id={`tutor-by-${by}`} title={`AI tutor by ${by}`} rows={rows.length} csv={() => tableCsv(by === 'scene' ? CSV : CSV.filter((c) => c.key !== 'scene'), rows)} />
      </header>
      <DataTable columns={[...names, ...numbers]} rows={rows} rowKey={(s) => s.key} caption={title} empty="No tutor questions or hints here." />
    </section>
  );
}
