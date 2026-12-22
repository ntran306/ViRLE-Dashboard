// Session detail charts (plain SVG / HTML, PLAN.md §5a.1): V21 timeline, V22 answer grid vs cohort.
import { ChevronRight } from 'lucide-react';
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import ui from '../components/ui.module.css';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import { RESULT_ICON } from '../components/stateIcons.ts';
import { useHoverTip } from '../components/HoverTip.tsx';
import { useKeyedDraw } from '../components/useDrawIn.ts';
import { planSweep } from '../lib/chartDraw.ts';
import { useFilterKey, useRowsIn } from '../components/useTableMotion.ts';
import { clip, fmtClock, fmtMin, fmtPct, phaseTag } from '../lib/format.ts';
import { rowsIn } from '../lib/motion.ts';
import type { QuestionSummary, Session } from '../model/index.ts';
import { answerGrid, timelineBars, type AnswerGridRow, type TimelineBar } from '../model/visuals.ts';
import styles from './charts.module.css';

/**
 * Width of the element the returned callback ref is attached to. A callback ref, because the chart body unmounts
 * while the card shows its Table view; zero widths (detached) are ignored.
 */
function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [w, setW] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    ro.current = new ResizeObserver(([e]) => { const x = Math.floor(e.contentRect.width); if (x > 0) setW(x); });
    ro.current.observe(el);
  }, []);
  useEffect(() => () => ro.current?.disconnect(), []);
  return [ref, w];
}

const MIN = 60_000;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480].map((m) => m * MIN);

/** Clock-time ticks every 1/2/5/…-minute step, at most ~`max` of them. */
function timeTicks(t0: number, t1: number, max: number): number[] {
  const step = STEPS.find((s) => (t1 - t0) / s <= max) ?? STEPS[STEPS.length - 1];
  const out: number[] = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) out.push(t);
  return out;
}

const ROW = 22;
const LABEL_W = 230;

export function Timeline({ session, onPick }: { session: Session; onPick: (seq: number) => void }) {
  const bars = useMemo(() => timelineBars(session), [session]);
  const [ref, width] = useWidth();
  // The visits sweep in left to right when the timeline first scrolls into view (lib/chartDraw.ts).
  const box = useRef<HTMLDivElement>(null);
  const setBox = useCallback((el: HTMLDivElement | null) => { box.current = el; ref(el); }, [ref]);
  useKeyedDraw(box, (el, s) => { const svg = el.querySelector('svg'); return svg ? planSweep(svg, s) : []; }, width > 0);
  const { bind, node } = useHoverTip();
  const uid = useId().replace(/:/g, '');
  const t0 = Math.min(...bars.map((b) => b.startMs));
  const t1 = Math.max(...bars.map((b) => b.endMs), t0 + MIN);
  const plotW = Math.max(120, width - LABEL_W - 24);
  const x = (t: number) => LABEL_W + ((t - t0) / (t1 - t0)) * plotW;
  const height = bars.length * ROW + 30;
  const ticks = timeTicks(t0, t1, Math.max(2, Math.floor(plotW / 80)));

  const columns: Column<TimelineBar>[] = [
    { key: 'seq', label: '#', value: (r) => r.seq, num: true },
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'scene', label: 'Scene', value: (r) => r.scene },
    { key: 'attempt', label: 'Attempt', value: (r) => r.attempt, num: true },
    { key: 'entry', label: 'Entry', value: (r) => r.entry },
    { key: 'status', label: 'Status', value: (r) => r.status },
    { key: 'start', label: 'Start', value: (r) => r.startMs, render: (r) => fmtClock(r.startMs) },
    { key: 'min', label: 'Minutes', value: (r) => r.minutes, render: (r) => fmtMin(r.minutes), num: true },
  ];

  return (
    <ChartCard
      id="V21" wide title="What did this person do, in what order, for how long?" subtitle={`${session.participantId} · clock time`} n={bars.length} nUnit="scene visit"
      table={{ columns, rows: bars, rowKey: (r) => r.sceneVisitId }}
      legend={<>
        {[...new Set(bars.map((b) => b.module))].map((m) => <Swatch key={m} color={`var(--mod-${m})`} label={m} />)}
        <span>hatched = repeat attempt · ⏏ outline = quit early · faded end = no end time</span>
      </>}
    >
      <div ref={setBox}>
        {width > 0 ? (
          <svg width={width} height={height} className={styles.gantt} role="img" aria-label={`Timeline of ${bars.length} scene visits`}>
            <defs>
              <pattern id={`hatch-${uid}`} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--surface)" strokeWidth="2" strokeOpacity="0.7" />
              </pattern>
              <linearGradient id={`fade-${uid}`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0.55" stopColor="var(--surface)" stopOpacity="0" />
                <stop offset="1" stopColor="var(--surface)" stopOpacity="0.85" />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <g key={t} data-draw-axis>
                <line x1={x(t)} x2={x(t)} y1={0} y2={height - 24} stroke="var(--grid)" />
                <text x={x(t)} y={height - 8} textAnchor="middle" fill="var(--text-2)">{fmtClock(t)}</text>
              </g>
            ))}
            {bars.map((b, i) => {
              const y = i * ROW + 3;
              const x1 = x(b.startMs);
              const w = Math.max(3, x(b.endMs) - x1);
              const quit = b.status === 'quit_early';
              const text = `#${b.seq} ${b.scene} · attempt ${b.attempt}\n${b.module} · entry ${b.entry.replace(/_/g, ' ')}\nstatus ${b.status.replace(/_/g, ' ')}${b.open ? ' (no end time)' : ''}\n${fmtClock(b.startMs)} · ${fmtMin(b.minutes)}\nclick: show this visit's tables`;
              return (
                <g
                  key={b.sceneVisitId} className={styles.ganttBar} tabIndex={0} role="button" aria-label={text}
                  onClick={() => onPick(b.seq)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(b.seq); } }}
                  {...bind(text)}
                >
                  <rect x={0} y={y - 3} width={width} height={ROW} fill="transparent" />
                  <text x={LABEL_W - 8} y={y + ROW / 2} dy="0.1em" textAnchor="end" fill="var(--text)" data-draw-axis>
                    {quit ? '⏏ ' : ''}{clip(b.scene, 26)}{b.attempt > 1 ? ` ×${b.attempt}` : ''}
                  </text>
                  <g data-sweep data-frac={(x1 - LABEL_W) / plotW}>
                    <rect x={x1} y={y} width={w} height={ROW - 6} rx={3} fill={`var(--mod-${b.module})`}
                      stroke={quit ? 'var(--serious)' : 'none'} strokeWidth={quit ? 2 : 0} />
                    {b.attempt > 1 ? <rect x={x1} y={y} width={w} height={ROW - 6} rx={3} fill={`url(#hatch-${uid})`} /> : null}
                    {b.open ? <rect x={x1} y={y} width={w} height={ROW - 6} rx={3} fill={`url(#fade-${uid})`} /> : null}
                  </g>
                </g>
              );
            })}
          </svg>
        ) : null}
      </div>
      {node}
    </ChartCard>
  );
}

// ---- V22 -----------------------------------------------------------------------------------------------------------

const RESULT = {
  correct: { icon: RESULT_ICON.correct, text: '✓', label: 'correct', cls: styles.resultCorrect, tick: 'var(--good)' },
  wrong: { icon: RESULT_ICON.wrong, text: '✗', label: 'wrong', cls: styles.resultWrong, tick: 'var(--critical)' },
  ungraded: { icon: null, text: '·', label: 'ungraded', cls: styles.resultNone, tick: 'var(--neutral-ink)' },
  unanswered: { icon: null, text: '–', label: 'not answered', cls: styles.resultNone, tick: 'var(--neutral-ink)' },
} as const;

export function AnswerGrid({ session, cohort, cohortSessions, smallN }: {
  session: Session; cohort: readonly QuestionSummary[]; cohortSessions: number; smallN: number;
}) {
  const rows = useMemo(() => answerGrid(session, cohort), [session, cohort]);
  const { bind, node } = useHoverTip();
  const body = useRef<HTMLTableSectionElement>(null);
  // Rows fade in and the "everyone" bars grow on first show (lib/motion.ts); filter changes re-run the rows only.
  useRowsIn(body, 'tr[data-row]', useFilterKey(), { bars: true });
  // In-module values (REBA scores and the like, mostly ungraded) sit behind one closed row per module, so the graded
  // pre- and post-test questions stay in view. Opening it fades its rows in.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (m: string) => {
    const opening = !open.has(m);
    setOpen((s) => { const n = new Set(s); if (opening) n.add(m); else n.delete(m); return n; });
    if (opening) requestAnimationFrame(() => rowsIn([...(body.current?.querySelectorAll(`tr[data-inmodule="${m}"]`) ?? [])], { bars: true }));
  };
  const columns: Column<AnswerGridRow>[] = [
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'phase', label: 'Phase', value: (r) => phaseTag(r.phase) },
    { key: 'q', label: 'Question', value: (r) => r.label },
    { key: 'id', label: 'Question id', value: (r) => r.questionId },
    { key: 'result', label: 'Result', value: (r) => RESULT[r.result].label },
    { key: 'choice', label: 'Their choice', value: (r) => r.choiceLabel },
    { key: 'correct', label: 'Correct choice', value: (r) => r.correctLabel },
    { key: 'cohort', label: 'Everyone % correct', value: (r) => r.cohortPct, render: (r) => fmtPct(r.cohortPct), num: true, small: (r) => r.cohortN < smallN },
    { key: 'n', label: 'n', value: (r) => r.cohortN, num: true },
  ];
  return (
    <ChartCard
      id="V22" wide title="How did this person answer, compared with everyone?" subtitle="everyone = the sessions passing the filters"
      n={cohortSessions} nUnit="session" table={{ columns, rows, rowKey: (r) => r.questionId }}
      legend={<>
        <Swatch color="var(--good)" icon={RESULT_ICON.correct} label="correct" /><Swatch color="var(--critical)" icon={RESULT_ICON.wrong} label="wrong" />
        <span>– not answered · % = everyone's % correct<span className={styles.wideOnly}> (bar), tick = this person</span></span>
      </>}
    >
      <table className={styles.answerGrid}>
        <thead>
          <tr><th aria-label="Result" /><th>Question</th><th>Their choice</th><th>Everyone</th><th className={styles.pct}>% correct</th></tr>
        </thead>
        <tbody ref={body}>
          {rows.map((r, i) => {
            const res = RESULT[r.result];
            const head = i === 0 || rows[i - 1].module !== r.module ? <tr className={styles.moduleHead}><td colSpan={5}>{r.module}</td></tr> : null;
            const inModule = r.phase === 'in_module';
            const firstInModule = inModule && (i === 0 || rows[i - 1].module !== r.module || rows[i - 1].phase !== 'in_module');
            const count = firstInModule ? rows.filter((x) => x.module === r.module && x.phase === 'in_module').length : 0;
            const isOpen = open.has(r.module);
            const disclosure = firstInModule ? (
              <tr className={styles.inModuleToggle}>
                <td colSpan={5}>
                  <button type="button" aria-expanded={isOpen} onClick={() => toggle(r.module)}>
                    <Icon icon={ChevronRight} size={14} className={styles.chevron} />In-module scores ({count})
                  </button>
                </td>
              </tr>
            ) : null;
            if (inModule && !isOpen) return <Fragment key={r.questionId}>{head}{disclosure}</Fragment>;
            const text = `${r.label}\n${res.text} ${res.label}${r.choiceLabel ? ` · picked “${r.choiceLabel}”` : ''}`
              + `${r.correctLabel ? `\ncorrect: “${r.correctLabel}”` : ''}\neveryone: ${fmtPct(r.cohortPct)} correct (n ${r.cohortN})${r.cohortN < smallN ? ' · small n' : ''}`;
            const small = r.cohortN < smallN;
            return (
              <Fragment key={r.questionId}>
                {head}
                {disclosure}
                <tr data-row={r.questionId} data-inmodule={inModule ? r.module : undefined} tabIndex={0} aria-label={text} {...bind(text)}>
                  <td className={`${styles.result} ${res.cls}`}>{res.icon ? <Icon icon={res.icon} size={14} /> : <span aria-hidden="true">{res.text}</span>}</td>
                  <td><span className={ui.tag}>{phaseTag(r.phase)}</span> {clip(r.label, 80)}</td>
                  <td className={styles.theirChoice}>{r.choiceLabel ? clip(r.choiceLabel, 40) : '–'}</td>
                  <td className={styles.everyone}>
                    {r.cohortPct !== null ? (
                      <div className={styles.cohort}>
                        <div data-bar className={styles.cohortBar} style={{ width: `${r.cohortPct}%`, background: small ? 'var(--small-n)' : undefined }} />
                        {r.result === 'correct' || r.result === 'wrong'
                          ? <div className={styles.cohortTick} style={{ left: `${r.cohortPct}%`, background: res.tick }} /> : null}
                      </div>
                    ) : <span className="tabular" style={{ color: 'var(--text-2)' }}>ungraded</span>}
                  </td>
                  <td className={styles.pct} style={{ color: small ? 'var(--small-n)' : undefined }}>{r.cohortPct !== null ? `${fmtPct(r.cohortPct)} · ` : ''}<span style={{ color: 'var(--text-2)' }}>n = {r.cohortN}</span></td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {node}
    </ChartCard>
  );
}
