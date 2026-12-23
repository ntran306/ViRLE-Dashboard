// Question charts: V8 accuracy bars, V9 choice breakdown, V10 pre vs post per question pair.
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { RESULT_ICON } from '../components/stateIcons.ts';
import { ChartCard, FewSwatch, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { PlotFigure } from '../components/PlotFigure.tsx';
import { Switcher } from '../components/Switcher.tsx';
import ui from '../components/ui.module.css';
import { clip, fmtPct, fmtPts, phaseTag } from '../lib/format.ts';
import { FEW } from '../lib/terms.ts';
import { autoPairTopic, STUDY_MODULES, type ModuleId, type QuestionPairSummary, type QuestionSummary } from '../model/index.ts';
import { accuracyRows, choiceSegments, deltaClass, questionLabel, type AccuracyRow, type ChoiceSegment } from '../model/visuals.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useGo, useLinkTo } from '../state/url.ts';
import { fifty, PCT_DOMAIN, pctFormat, pctTicks, Plot, plot, SMALL_N, TIP } from './plot.ts';
import { NARROW, rowAxis } from './rows.ts';
import styles from './charts.module.css';

// ---- V8 ------------------------------------------------------------------------------------------------------------

const ROW = 30;
/** Bar colour by phase: the validated pre/post pair (as on "Did people learn"), in-module between them; grey = few answers. */
const PHASE_FILL: Record<string, string> = { pre: 'var(--phase-pre)', in_module: 'var(--seq-400)', post: 'var(--phase-post)' };

function AccuracyPlot({ rows, selected, onSelect, smallN }: { rows: AccuracyRow[]; selected: string | null; onSelect: (id: string) => void; smallN: number }) {
  const render = useCallback((width: number) => {
    const tick = new Map(rows.map((r) => [r.questionId, `${phaseTag(r.phase)} · ${width < NARROW ? r.label : clip(r.label, Math.max(24, Math.floor(width / 22)))}`]));
    const axis = rowAxis(width, { domain: rows.map((r) => r.questionId), step: ROW, left: Math.min(360, Math.max(200, width * 0.36)), name: (id) => tick.get(id) ?? id });
    return plot({
      width, height: axis.height + 46, marginLeft: axis.marginLeft, marginRight: 110, marginBottom: axis.marginBottom,
      x: { domain: PCT_DOMAIN, ticks: pctTicks, tickFormat: pctFormat, grid: true, label: '% correct (first answer per session)' },
      y: axis.y,
      marks: [
        fifty('x'),
        Plot.barX(rows, {
          y: 'questionId', x: 'correctPct', rx2: 4,
          fill: (d: AccuracyRow) => (d.smallN ? SMALL_N : PHASE_FILL[d.phase] ?? 'var(--seq-450)'),
          // The picked question (its choices are shown below) is outlined, not recoloured: colour stays the phase.
          stroke: (d: AccuracyRow) => (d.questionId === selected ? 'var(--text)' : 'none'), strokeWidth: 2,
        }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(rows, {
          y: 'questionId', x: 'correctPct', dx: 6, textAnchor: 'start', fill: 'var(--text)',
          text: (d: AccuracyRow) => `${fmtPct(d.correctPct)} (n ${d.n})${d.hard && !d.smallN ? '  ✗ hard' : ''}`,
        }),
        Plot.tip(rows, Plot.pointerY({
          y: 'questionId', x: 'correctPct', ...TIP,
          title: (d: AccuracyRow) => `${d.label}\n${d.module} · ${phaseTag(d.phase)} · ${d.questionId}\ncorrect: ${fmtPct(d.correctPct)}\nanswers: ${d.n}${d.n < smallN ? ' (few)' : ''}\nclick: choice breakdown`,
        })),
        ...axis.names,
      ],
    });
  }, [rows, selected, smallN]);
  return <PlotFigure<AccuracyRow> draw="barsX" render={render} label="Percent correct per question" onPick={(d) => onSelect(d.questionId)} />;
}

export function QuestionAccuracy({ questions, smallN, subtitle, order, onOrder, selected, onSelect }: {
  questions: readonly QuestionSummary[]; smallN: number; subtitle: string;
  order: 'group' | 'all'; onOrder: (o: 'group' | 'all') => void;
  selected: string | null; onSelect: (id: string) => void;
}) {
  const rows = useMemo(() => accuracyRows(questions, smallN, order), [questions, smallN, order]);
  const groups = useMemo(() => (order === 'all'
    ? [{ module: null as ModuleId | null, rows }]
    : [...STUDY_MODULES, 'unlisted' as const].map((m) => ({ module: m as ModuleId | null, rows: rows.filter((r) => r.module === m) })).filter((g) => g.rows.length)),
  [rows, order]);
  const columns: Column<AccuracyRow>[] = [
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'phase', label: 'Phase', value: (r) => phaseTag(r.phase) },
    { key: 'q', label: 'Question', value: (r) => r.label },
    { key: 'id', label: 'Question id', value: (r) => r.questionId },
    { key: 'pct', label: '% correct', value: (r) => r.correctPct, render: (r) => fmtPct(r.correctPct), num: true, small: (r) => r.smallN },
    { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.smallN },
  ];
  return (
    <ChartCard
      id="V8" wide title="Which questions do people get wrong most?" subtitle={subtitle} n={rows.reduce((s, r) => s + r.n, 0)} nUnit="answer"
      table={{ columns, rows, rowKey: (r) => r.questionId }}
      legend={<>
        <Swatch color="var(--phase-pre)" label="pre-test" />
        {rows.some((r) => r.phase === 'in_module' && !r.smallN) ? <Swatch color="var(--seq-400)" label="in-module" /> : null}
        <Swatch color="var(--phase-post)" label="post-test" />
        <FewSwatch counts={rows.map((r) => r.n)} smallN={smallN} unit="answers" />
      </>}
      controls={(
        <Switcher
          variant="segmented" label="Order" active={order} onPick={(k) => onOrder(k === 'all' ? 'all' : 'group')}
          choices={[{ key: 'group', label: 'Group by module' }, { key: 'all', label: 'Sort all' }]}
        />
      )}
    >
      {groups.map((g) => (
        <div key={g.module ?? 'all'}>
          {g.module ? <h3 className={styles.groupHead}><span className={ui.modDot} style={{ background: `var(--mod-${g.module})` }} />{g.module}</h3> : null}
          <AccuracyPlot rows={g.rows} selected={selected} onSelect={onSelect} smallN={smallN} />
        </div>
      ))}
      <p className={ui.note}>Graded questions only; grey bars have fewer than {smallN} answers and are listed last.<span data-export-skip> Click a bar for its choice breakdown.</span></p>
    </ChartCard>
  );
}

// ---- V9 ------------------------------------------------------------------------------------------------------------

/** One answer, two marks: the headset's answer key differed between builds. */
const MIXED = 'marked right in some runs, wrong in others';

const segFill = (graded: boolean) => (d: ChoiceSegment): string =>
  !graded ? (d.smallN ? SMALL_N : 'var(--seq-450)')
    : d.correct === true ? 'var(--good)' : d.mixed ? 'var(--warning)' : d.topDistractor ? 'var(--neutral-ink)' : 'var(--axis)';

export function ChoiceBreakdown({ question, smallN, subtitle, compact }: { question: QuestionSummary; smallN: number; subtitle?: string; compact?: boolean }) {
  const go = useGo();
  const to = useLinkTo();
  const segs = useMemo(() => choiceSegments(question, smallN), [question, smallN]);
  const render = useCallback((width: number) => {
    // The card opens anywhere on a piece, not only near its middle: one hover point per percent.
    const hover = segs.flatMap((s) => {
      const n = Math.max(1, Math.round(s.x2 - s.x1));
      return Array.from({ length: n }, (_, i) => ({ ...s, at: s.x1 + ((i + 0.5) / n) * (s.x2 - s.x1) }));
    });
    const inside = segs.filter((s) => (s.correct === true || s.topDistractor) && (s.x2 - s.x1) * (width - 20) / 100 > 90);
    return plot({
      width, height: 64, marginLeft: 10, marginRight: 10, marginTop: 6, marginBottom: 24,
      x: { domain: PCT_DOMAIN, ticks: pctTicks, tickFormat: pctFormat, label: null },
      y: { axis: null, domain: [question.questionId] },
      marks: [
        Plot.barX(segs, { y: () => question.questionId, x1: 'x1', x2: 'x2', fill: segFill(question.graded), insetLeft: 1, insetRight: 1, r: 3 }),
        Plot.text(inside, {
          y: () => question.questionId, x: (d: ChoiceSegment) => (d.x1 + d.x2) / 2,
          text: (d: ChoiceSegment) => `${d.correct === true ? '✓ ' : ''}${clip(d.label, Math.floor(((d.x2 - d.x1) * (width - 20)) / 100 / 7))}`,
          fill: (d: ChoiceSegment) => (d.correct === true ? '#ffffff' : '#0b0b0b'), fontWeight: 600,
        }),
        Plot.tip(hover, Plot.pointerX({
          y: () => question.questionId, x: 'at', ...TIP,
          title: (d: ChoiceSegment) => `${d.correct === true ? '✓ correct' : d.correct === false ? '✗ wrong' : d.mixed ? MIXED : 'ungraded'}${d.topDistractor ? ' · most-picked wrong answer' : ''}\n${d.label}${d.label !== d.choice ? ` (${d.choice})` : ''}\npicked by: ${d.n} of ${question.n} (${fmtPct(d.pct)})${d.smallN ? `\n${FEW}` : ''}\nclick: sessions that picked it`,
        })),
      ],
    });
  }, [segs, question]);
  const columns: Column<ChoiceSegment>[] = [
    { key: 'c', label: '', value: (r) => (r.correct === true ? '✓' : r.correct === false ? '✗' : r.mixed ? '±' : ''), render: (r) => (r.correct === null ? (r.mixed ? <span title={MIXED}>±</span> : '') : <Icon icon={r.correct ? RESULT_ICON.correct : RESULT_ICON.wrong} size={14} />) },
    { key: 'label', label: 'Choice', value: (r) => r.label },
    { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.smallN },
    { key: 'pct', label: '%', value: (r) => r.pct, render: (r) => fmtPct(r.pct), num: true },
  ];
  const sessionsFor = (d: ChoiceSegment) => go('/sessions', { question: question.questionId, choice: d.key });
  const body = (
    <>
      <PlotFigure<ChoiceSegment> draw="barsX" focus="segment" render={render} label={`Choices picked for ${question.questionId}`} onPick={sessionsFor} />
      <ul className={styles.choiceList}>
        {segs.map((s) => (
          <li key={s.key}>
            <span aria-label={s.correct === true ? 'correct' : s.correct === false ? 'wrong' : s.mixed ? MIXED : 'ungraded'} style={{ color: s.correct === true ? 'var(--good)' : s.correct === false ? 'var(--critical)' : undefined }}>
              {s.correct === null ? (s.mixed ? '±' : '·') : <Icon icon={s.correct ? RESULT_ICON.correct : RESULT_ICON.wrong} size={14} />}
            </span>
            <Link to={to('/sessions', { question: question.questionId, choice: s.key })}>
              {s.label}{s.topDistractor ? <span className={ui.meta}> — most-picked wrong answer</span> : s.mixed ? <span className={ui.meta}> — {MIXED}</span> : null}
            </Link>
            <span className={`${ui.num} ${s.smallN ? ui.smallN : ''}`}>{s.n} · {fmtPct(s.pct)}</span>
          </li>
        ))}
      </ul>
    </>
  );
  if (compact) return body;
  return (
    <ChartCard
      id="V9" wide title={`What do people pick instead? — ${clip(questionLabel(question), 90)}`}
      subtitle={`${question.module} · ${phaseTag(question.phase)} · ${question.questionId}${subtitle ? ` · ${subtitle}` : ''}`}
      n={question.n} nUnit="answer" table={{ columns, rows: segs, rowKey: (r) => r.key }}
      legend={question.graded
        ? <><Swatch color="var(--good)" icon={RESULT_ICON.correct} label="correct" /><Swatch color="var(--neutral-ink)" icon={RESULT_ICON.wrong} label="most-picked wrong answer" /><Swatch color="var(--axis)" icon={RESULT_ICON.wrong} label="other wrong answers" /></>
        : <span>Ungraded: choice counts only, no % correct.</span>}
    >
      {body}
    </ChartCard>
  );
}

// ---- V10 -----------------------------------------------------------------------------------------------------------

interface SlopePoint { pairKey: string; side: 'Pre' | 'Post'; pct: number; pair: QuestionPairSummary; small: boolean }

const qNum = (id: string, side: 'pre' | 'post'): string => new RegExp(`${side}(\\d+)`).exec(id)?.[1] ?? '?';
/** "M4 · Pre 1 → Post 2": module and both question numbers (M1–M3 pair by number; M4's pairs are explicit). */
const pairName = (p: QuestionPairSummary): string => `${p.module} · Pre ${qNum(p.preId, 'pre')} → Post ${qNum(p.postId, 'post')}`;
const shortPair = (p: QuestionPairSummary): string => `${p.module} ${qNum(p.preId, 'pre')}→${qNum(p.postId, 'post')}`;
const idTopic = (id: string): string => (autoPairTopic(id) ?? id).replace(/_/g, ' ');
/** "M4 · Pre 1 → Post 2 (worker data privacy)": the shared topic from modules.json questionPairs, else the topics in
 *  the two ids (one when they match). */
const pairTitle = (p: QuestionPairSummary, topics: ReadonlyMap<string, string>): string => {
  const pre = idTopic(p.preId), post = idTopic(p.postId);
  return `${pairName(p)} (${topics.get(`${p.preId}|${p.postId}`) ?? (pre === post ? pre : `${pre} → ${post}`)})`;
};

const DELTA_STROKE = { up: 'var(--div-pos)', down: 'var(--div-neg)', flat: 'var(--neutral-ink)' } as const;

export function PairSlope({ pairs, questions, unpaired, smallN, subtitle }: {
  pairs: readonly QuestionPairSummary[]; questions: readonly QuestionSummary[]; unpaired: string[]; smallN: number; subtitle: string;
}) {
  const go = useGo();
  const { config } = useAnalysis();
  const topics = useMemo(() => new Map(config.questionPairs.flatMap((p) => (p.topic ? [[`${p.pre}|${p.post}`, p.topic] as const] : []))), [config]);
  const text = useMemo(() => new Map(questions.map((q) => [q.questionId, questionLabel(q)])), [questions]);
  const usable = useMemo(() => pairs.filter((p) => p.prePct !== null && p.postPct !== null), [pairs]);
  const points: SlopePoint[] = useMemo(() => usable.flatMap((p) => {
    const small = Math.min(p.nPre, p.nPost) < smallN;
    return [
      { pairKey: p.pairKey, side: 'Pre' as const, pct: p.prePct ?? 0, pair: p, small },
      { pairKey: p.pairKey, side: 'Post' as const, pct: p.postPct ?? 0, pair: p, small },
    ];
  }), [usable, smallN]);
  const render = useCallback((width: number) => {
    const stroke = (d: SlopePoint) => (d.small ? SMALL_N : DELTA_STROKE[deltaClass(d.pair.deltaPts)]);
    const height = 380, marginTop = 28, marginBottom = 30;
    const yPx = (pct: number) => marginTop + (1 - pct / 100) * (height - marginTop - marginBottom);
    // Labels never stack: going down each end, a label closer than 13 px to the last kept one is left to the tooltip/table.
    const spaced = (side: 'Pre' | 'Post') => {
      const kept: SlopePoint[] = [];
      for (const p of points.filter((x) => x.side === side).sort((a, b) => b.pct - a.pct)) {
        if (!kept.length || yPx(kept[kept.length - 1].pct) + 13 <= yPx(p.pct)) kept.push(p);
      }
      return kept;
    };
    // A narrow card has no room for the full pair name at both ends: "63 % · M4 1→2".
    const narrow = width < NARROW;
    const margin = narrow ? 92 : 175;
    const label = (d: SlopePoint) => `${fmtPct(d.pct)} · ${narrow ? shortPair(d.pair) : pairName(d.pair)}`;
    return plot({
      width, height, marginLeft: margin, marginRight: margin, marginTop, marginBottom,
      x: { type: 'point', domain: ['Pre', 'Post'], label: null, padding: 0.05 },
      // The end labels fill both margins, so the scale is read from the gridlines, labelled mid-chart.
      y: { domain: PCT_DOMAIN, axis: null },
      marks: [
        Plot.gridY(pctTicks),
        fifty('y'),
        Plot.text(pctTicks, { y: (d: number) => d, frameAnchor: 'middle', text: (d: number) => (d === 100 ? `${pctFormat(d)} correct` : pctFormat(d)), fill: 'var(--text-2)', stroke: 'var(--surface)', strokeWidth: 4, paintOrder: 'stroke', dy: -6, fontSize: 10, className: 'draw-axis' }),
        Plot.line(points, { x: 'side', y: 'pct', z: 'pairKey', stroke, strokeWidth: 2 }),
        Plot.dot(points, { x: 'side', y: 'pct', fill: stroke, r: 4, stroke: 'var(--surface)', strokeWidth: 2 }),
        Plot.text(spaced('Pre'), { x: 'side', y: 'pct', text: label, dx: -10, textAnchor: 'end', fill: 'var(--text)' }),
        Plot.text(spaced('Post'), { x: 'side', y: 'pct', text: label, dx: 10, textAnchor: 'start', fill: 'var(--text)' }),
        Plot.tip(points, Plot.pointer({
          x: 'side', y: 'pct', ...TIP, maxRadius: 120,
          title: (d: SlopePoint) => `${pairTitle(d.pair, topics)} \nchange: ${fmtPts(d.pair.deltaPts)}\n`
            + `pre-test: ${fmtPct(d.pair.prePct)} (n ${d.pair.nPre})\n${clip(text.get(d.pair.preId) ?? d.pair.preId, 70)}\n`
            + `post-test: ${fmtPct(d.pair.postPct)} (n ${d.pair.nPost})\n${clip(text.get(d.pair.postId) ?? d.pair.postId, 70)}${d.small ? `\n${FEW}` : ''}`,
        })),
      ],
    });
  }, [points, text, topics]);
  const columns: Column<QuestionPairSummary>[] = [
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'pair', label: 'Pair', value: (r) => pairTitle(r, topics) },
    { key: 'ids', label: 'Questions', value: (r) => `${r.preId} → ${r.postId}` },
    { key: 'pre', label: 'Pre %', value: (r) => r.prePct, render: (r) => fmtPct(r.prePct), num: true, small: (r) => r.nPre < smallN },
    { key: 'post', label: 'Post %', value: (r) => r.postPct, render: (r) => fmtPct(r.postPct), num: true, small: (r) => r.nPost < smallN },
    { key: 'delta', label: 'Change', value: (r) => r.deltaPts, render: (r) => fmtPts(r.deltaPts), num: true },
    { key: 'npre', label: 'n pre', value: (r) => r.nPre, num: true },
    { key: 'npost', label: 'n post', value: (r) => r.nPost, num: true },
  ];
  return (
    <ChartCard
      id="V10" wide title="Which topics improved after the module, which didn't?" subtitle={subtitle}
      n={usable.reduce((s, p) => s + Math.min(p.nPre, p.nPost), 0)} nUnit="answer pair" table={{ columns, rows: usable, rowKey: (r) => `${r.module}|${r.pairKey}` }}
      legend={<>
        <Swatch line color="var(--div-pos)" label="improved ≥ 5 pts" /><Swatch line color="var(--div-neg)" label="dropped ≥ 5 pts" />
        <Swatch line color="var(--neutral-ink)" label="within ±5 pts" />
      </>}
    >
      <PlotFigure<SlopePoint> draw="lines" focus="series" render={render} label="Pre vs post percent correct per question pair" onPick={(d) => go(`/modules/${d.pair.module}`)} />
      <p className={ui.note}>Where end labels would overlap, only the top one is printed; hover a dot or use Table for every pair.</p>
      {unpaired.length ? <p className={ui.note}>No partner: {unpaired.join(', ')}</p> : null}
    </ChartCard>
  );
}
