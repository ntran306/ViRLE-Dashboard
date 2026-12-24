// Tutor > Insights charts: what learners asked for, what the tutor costs (by day, by module, per session) and how sure
// learners were (1 to 7).
// Costs are split by who started the exchange, because the tutor also speaks up by itself.
import { useCallback, useMemo } from 'react';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { useDevTrials } from '../components/devTrials.ts';
import { PlotFigure } from '../components/PlotFigure.tsx';
import ui from '../components/ui.module.css';
import { dayToDate, fmtDate, fmtDateTime } from '../lib/format.ts';
import {
  askedFor, CONFIDENCE_MAX, costMissing, costRows, costUsd, dayOf, localDay, medianCost, TUTOR_REASONS, UNKNOWN_DAY, type CostRow, type CostSummary, type Session, type TutorAnswerKind, type TutorQuestion, type TutorReason, type TutorSummary,
} from '../model/index.ts';
import { useGo } from '../state/url.ts';
import { fmtUsd, KIND_TEXT, REASON_TEXT, TUTOR_DEFS, usdCell } from '../tutor/tutorText.ts';
import { bandPadding, Plot, plot, TIP, tipKey } from './plot.ts';
import { rowAxis } from './rows.ts';
import { countAxis, usdAxis } from './ticks.ts';

const REASON_COLOR: Record<TutorReason, string> = { asked: 'var(--tutor-asked)', automatic: 'var(--tutor-auto)', unknown: 'var(--neutral-ink)' };

/** One hover text per bar: the total first, then who started it, then what is missing from it. */
function barText(title: string, rows: readonly CostRow[]): string {
  const usd = rows.reduce((s, r) => s + r.usd, 0), missing = rows.reduce((s, r) => s + costMissing(r), 0), noAi = rows.reduce((s, r) => s + r.noAi, 0);
  return [
    title, `total: ${fmtUsd(usd)}`,
    ...rows.filter((r) => r.known).map((r) => `${tipKey(REASON_COLOR[r.reason])}${REASON_TEXT[r.reason]}: ${fmtUsd(r.usd)} for ${r.known}`),
    ...(noAi ? [`no AI used: ${noAi} ($0)`] : []),
    ...(missing ? [`without a cost: ${missing}`] : []),
  ].join('\n');
}
const legendOf = (rows: readonly CostRow[]) => TUTOR_REASONS.filter((r) => rows.some((x) => x.reason === r && x.known)).map((r) => <Swatch key={r} color={REASON_COLOR[r]} label={REASON_TEXT[r]} />);
const costColumns: Column<CostRow>[] = [
  { key: 'reason', label: 'Started by', value: (r) => r.reason, render: (r) => REASON_TEXT[r.reason], csv: (r) => REASON_TEXT[r.reason] },
  { key: 'questions', label: 'Questions', value: (r) => r.questions, num: true },
  { key: 'known', label: 'With a cost', value: (r) => r.known, num: true },
  { key: 'noAi', label: 'No AI used', value: (r) => r.noAi, num: true },
  { key: 'usd', label: 'Cost (USD)', value: (r) => costUsd(r), render: (r) => fmtUsd(costUsd(r)), csv: (r) => usdCell(costUsd(r)), num: true, title: TUTOR_DEFS.cost },
];
const priced = (rows: readonly CostRow[]) => rows.reduce((s, r) => s + r.known, 0);
const byKey = (rows: readonly CostRow[]) => {
  const m = new Map<string, CostRow[]>();
  for (const r of rows) m.set(r.key, [...(m.get(r.key) ?? []), r]);
  return m;
};

export function CostByDay({ questions }: { questions: readonly TutorQuestion[] }) {
  const rows = useMemo(() => costRows(questions, dayOf), [questions]);
  const days = useMemo(() => {
    const has = rows.filter((r) => r.key !== UNKNOWN_DAY).map((r) => r.key);
    if (!has.length) return [];
    const last = dayToDate(has[has.length - 1]).getTime();
    const out: string[] = [];
    // Every calendar day in range (at most 400), so days without the tutor show as gaps.
    for (let t = dayToDate(has[0]).getTime(), i = 0; t <= last + 3_600_000 && i < 400; t += 86_400_000, i++) out.push(localDay(t + 3_600_000));
    return [...new Set(out)];
  }, [rows]);
  const table = useMemo(() => {
    let sum = 0;
    const running = new Map([...byKey(rows)].map(([day, rs]) => [day, (sum += rs.reduce((s, r) => s + r.usd, 0))] as const));
    return rows.map((r) => ({ ...r, running: running.get(r.key)! }));
  }, [rows]);
  const render = useCallback((width: number) => {
    const drawn = rows.filter((r) => r.key !== UNKNOWN_DAY && r.known);
    const text = new Map([...byKey(rows)].map(([day, rs]) => [day, day === UNKNOWN_DAY ? '' : barText(fmtDate(dayToDate(day).getTime()), rs)]));
    const top = Math.max(0, ...[...byKey(drawn).values()].map((rs) => rs.reduce((s, r) => s + r.usd, 0)));
    const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(width / 90))));
    const stack = { x: 'key', y: 'usd', z: 'reason', order: [...TUTOR_REASONS] };
    return plot({
      width, height: 240, marginLeft: 56, marginBottom: 30,
      x: { domain: days, label: null, tickFormat: (d: string, i: number) => (i % every ? '' : fmtDate(dayToDate(d).getTime())), tickSize: 0, padding: days.length > 60 ? 0.1 : Math.max(0.25, bandPadding((width - 76) / days.length)) },
      y: { label: 'cost (USD)', grid: true, ...usdAxis(top) },
      marks: [
        Plot.barY(drawn, { ...stack, fill: (d: CostRow) => REASON_COLOR[d.reason], insetTop: 1, insetBottom: 1, ry2: days.length > 60 ? 0 : 2 }),
        Plot.ruleY([0], { stroke: 'var(--axis)' }),
        Plot.tip(drawn, Plot.pointerX(Plot.stackY({ ...stack, ...TIP, title: (d: CostRow) => text.get(d.key) ?? '' }))),
      ],
    });
  }, [rows, days]);
  const columns: Column<CostRow & { running: number }>[] = [
    { key: 'day', label: 'Day', value: (r) => r.key }, ...costColumns as Column<CostRow & { running: number }>[],
    { key: 'running', label: 'Total so far (USD)', value: (r) => r.running, render: (r) => fmtUsd(r.running), csv: (r) => usdCell(r.running), num: true },
  ];
  return (
    <ChartCard id="tutor-cost-day" title="How much did the tutor cost each day?" n={priced(rows)} nUnit="question with a cost" legend={legendOf(rows)} table={{ columns, rows: priced(rows) ? table : [], rowKey: (r) => `${r.key}|${r.reason}` }}>
      <PlotFigure<CostRow> draw="barsY" render={render} label="Estimated tutor cost per day, split by who started the exchange" />
    </ChartCard>
  );
}

export function CostByModule({ questions }: { questions: readonly TutorQuestion[] }) {
  const rows = useMemo(() => costRows(questions, (q) => q.module ?? 'unknown'), [questions]);
  const render = useCallback((width: number) => {
    const drawn = rows.filter((r) => r.known), groups = byKey(rows);
    const totals = [...groups].map(([key, rs]) => ({ key, usd: rs.reduce((s, r) => s + r.usd, 0), any: rs.some((r) => costUsd(r) !== undefined) }));
    const text = new Map([...groups].map(([key, rs]) => [key, barText(key, rs)]));
    const stack = { y: 'key', x: 'usd', z: 'reason', order: [...TUTOR_REASONS] };
    return plot({
      width, height: totals.length * 40 + 48, marginLeft: 64, marginRight: 72, marginBottom: 40,
      x: { label: 'cost (USD)', grid: true, ...usdAxis(Math.max(0, ...totals.map((t) => t.usd)), Math.max(2, Math.min(5, Math.floor(width / 110)))) },
      y: { domain: totals.map((t) => t.key), label: null, padding: bandPadding(40) },
      marks: [
        Plot.barX(drawn, { ...stack, fill: (d: CostRow) => REASON_COLOR[d.reason], insetLeft: 1, insetRight: 1, rx2: 3 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(totals, { y: 'key', x: 'usd', dx: 8, textAnchor: 'start', fill: 'var(--text)', text: (d: { usd: number; any: boolean }) => (d.any ? fmtUsd(d.usd) : 'not recorded') }),
        Plot.tip(totals, Plot.pointerY({ y: 'key', x: 'usd', ...TIP, title: (d: { key: string }) => text.get(d.key) ?? '' })),
      ],
    });
  }, [rows]);
  const columns: Column<CostRow>[] = [
    { key: 'module', label: 'Module', value: (r) => r.key }, ...costColumns,
    { key: 'noAnswer', label: 'Without an answer (USD)', value: (r) => (r.known ? r.noAnswerUsd : null), render: (r) => (r.known ? fmtUsd(r.noAnswerUsd) : '–'), csv: (r) => (r.known ? usdCell(r.noAnswerUsd) : null), num: true, title: TUTOR_DEFS.noAnswerCost },
  ];
  return (
    <ChartCard id="tutor-cost-module" title="Which modules cost the most?" n={priced(rows)} nUnit="question with a cost" legend={legendOf(rows)} table={{ columns, rows: priced(rows) ? rows : [], rowKey: (r) => `${r.key}|${r.reason}` }}>
      <PlotFigure<CostRow> draw="barsX" render={render} label="Estimated tutor cost per module, split by who started the exchange" />
    </ChartCard>
  );
}

interface SessionCost { s: Session; cost: CostSummary; questions: number; usd: number }

export function CostPerSession({ sessions, module }: { sessions: readonly { s: Session; summary: TutorSummary }[]; module: string | null }) {
  const go = useGo();
  const dev = useDevTrials();
  const rows = useMemo(() => sessions.filter((r) => costUsd(r.summary.cost) !== undefined).map((r): SessionCost => ({ s: r.s, cost: r.summary.cost, questions: r.summary.questions, usd: r.summary.cost.usd })), [sessions]);
  const median = useMemo(() => medianCost(rows.map((r) => r.cost)).usd, [rows]);
  const render = useCallback((width: number) => {
    // Sessions that cost the same stack up instead of covering each other.
    const place = { x: 'usd', r: 5, anchor: 'middle' as const, padding: 1 };
    const right = median !== undefined && rows.length > 0 && median > Math.max(...rows.map((r) => r.usd)) / 2;
    return plot({
      width, height: 170, marginLeft: 16, marginRight: 24, marginTop: 26, marginBottom: 40,
      x: { label: 'cost of one session (USD)', grid: true, insetRight: 6, ...usdAxis(Math.max(0, ...rows.map((r) => r.usd)), Math.max(2, Math.min(5, Math.floor(width / 110)))) },
      marks: [
        ...(median === undefined ? [] : [
          Plot.ruleX([median], { stroke: 'var(--text-2)', strokeDasharray: '4 3' }),
          Plot.text([median], { x: (d: number) => d, frameAnchor: 'top', dy: -18, dx: right ? 4 : -4, textAnchor: right ? 'end' : 'start', fill: 'var(--text)', text: (d: number) => `median ${fmtUsd(d)}` }),
        ]),
        Plot.dot(rows, Plot.dodgeY({ ...place, fill: 'var(--seq-450)', stroke: 'var(--surface)', strokeWidth: 1.5 })),
        Plot.tip(rows, Plot.pointer(Plot.dodgeY({
          ...place, ...TIP,
          title: (d: SessionCost) => `${d.s.participantId} · ${fmtDateTime(d.s.startedMs)}\ncost: ${fmtUsd(d.usd)}\nquestions: ${d.questions}${costMissing(d.cost) ? ` (${costMissing(d.cost)} without a cost)` : ''}\nclick: its questions`,
        }))),
      ],
    });
  }, [rows, median]);
  const columns: Column<SessionCost>[] = [
    { key: 'participant', label: 'Participant', value: (r) => r.s.participantId },
    { key: 'run', label: 'Session', value: (r) => r.s.runId, render: (r) => <span className={ui.mono}>{r.s.runId}</span> },
    { key: 'start', label: 'Start', value: (r) => r.s.startedMs, render: (r) => <span className={ui.nowrap}>{fmtDateTime(r.s.startedMs)}</span>, csv: (r) => new Date(r.s.startedMs).toISOString() },
    { key: 'questions', label: 'Questions', value: (r) => r.questions, num: true },
    { key: 'known', label: 'With a cost', value: (r) => r.cost.known, num: true },
    { key: 'usd', label: 'Cost (USD)', value: (r) => r.usd, render: (r) => fmtUsd(r.usd), csv: (r) => usdCell(r.usd), num: true, title: TUTOR_DEFS.cost },
  ];
  return (
    <ChartCard id="tutor-cost-session" title="Which sessions cost more than usual?" subtitle="one dot per session" n={rows.length} nUnit="session"
      table={{ columns, rows, rowKey: (r) => r.s.runId, rowClassName: (r) => dev.rowClass(r.s.runId) }}>
      <PlotFigure<SessionCost> focus="segment" render={render} label="Estimated tutor cost of each session" onPick={(d) => go('/tutor', { session: d.s.runId, module: module ?? undefined })} />
    </ChartCard>
  );
}

interface AskedRow { kind: TutorAnswerKind; n: number; shown: number }

/** "Explain it more simply" and "show me where" beside ordinary questions. Only what the learner started counts. */
export function AskedForChart({ questions }: { questions: readonly TutorQuestion[] }) {
  const asked = useMemo(() => askedFor(questions), [questions]);
  const share = useCallback((n: number) => (asked.total ? `${Math.round((100 * n) / asked.total)} %` : '–'), [asked.total]);
  const render = useCallback((width: number) => {
    const axis = rowAxis(width, { domain: asked.rows.map((r) => r.kind), step: 40, left: 168, name: (k) => KIND_TEXT[k as TutorAnswerKind] });
    return plot({
      width, height: axis.height + 46, marginLeft: axis.marginLeft, marginRight: 84, marginBottom: axis.marginBottom,
      x: { label: 'questions', grid: true, ...countAxis(Math.max(...asked.rows.map((r) => r.n))) },
      y: axis.y,
      marks: [
        Plot.barX(asked.rows, { y: 'kind', x: 'n', fill: 'var(--tutor-asked)', rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(asked.rows, { y: 'kind', x: 'n', dx: 8, textAnchor: 'start', fill: 'var(--text)', text: (d: AskedRow) => `${d.n} (${share(d.n)})` }),
        Plot.tip(asked.rows, Plot.pointerY({
          y: 'kind', x: 'n', ...TIP,
          title: (d: AskedRow) => [KIND_TEXT[d.kind], `questions: ${d.n} of ${asked.total}`, ...(d.kind === 'locate' ? [`marker shown: ${d.shown} of ${d.n}`, 'no AI used: $0'] : [])].join('\n'),
        })),
        ...axis.names,
      ],
    });
  }, [asked, share]);
  const notes = [asked.noKind ? `${asked.noKind} from older builds, counted as answers` : null, asked.noReply ? `${asked.noReply} without a reply left out` : null].filter(Boolean).join(' · ');
  return (
    <ChartCard
      id="tutor-asked-for" title="What did learners ask for?" subtitle={notes || undefined} n={asked.total} nUnit="question"
      table={{
        columns: [
          { key: 'kind', label: 'Asked for', value: (r) => KIND_TEXT[r.kind] }, { key: 'n', label: 'Questions', value: (r) => r.n, num: true },
          { key: 'shown', label: 'Marker shown', value: (r) => (r.kind === 'locate' ? r.shown : null), num: true },
        ],
        rows: asked.total ? asked.rows : [], rowKey: (r) => r.kind,
      }}
    >
      <PlotFigure<AskedRow> draw="barsX" render={render} label="How many questions got an answer, a simpler answer, or a marker" />
    </ChartCard>
  );
}

export function ConfidenceCounts({ all }: { all: TutorSummary }) {
  const rows = useMemo(() => all.confidenceCounts.map((n, i) => ({ value: i + 1, n })), [all]);
  const render = useCallback((width: number) => {
    const word = (v: number) => (v === 1 ? '1 = not at all' : v === CONFIDENCE_MAX ? `${v} = completely` : String(v));
    return plot({
      width, height: 240, marginLeft: 40, marginRight: 24, marginBottom: 30,
      x: { domain: rows.map((r) => r.value), label: null, tickSize: 0, tickFormat: (v: number) => (width < 420 ? String(v) : word(v)), padding: Math.max(0.25, bandPadding((width - 64) / CONFIDENCE_MAX)) },
      y: { label: 'answers', grid: true, ...countAxis(Math.max(...rows.map((r) => r.n))) },
      marks: [
        Plot.barY(rows, { x: 'value', y: 'n', fill: 'var(--seq-450)', ry2: 3 }),
        Plot.ruleY([0], { stroke: 'var(--axis)' }),
        Plot.tip(rows, Plot.pointerX({ x: 'value', y: 'n', ...TIP, title: (d: { value: number; n: number }) => `Confidence ${word(d.value)}\nanswers: ${d.n} of ${all.confidenceRated}` })),
      ],
    });
  }, [rows, all.confidenceRated]);
  return (
    <ChartCard
      id="tutor-confidence" title="How sure were learners of the answers?" subtitle={all.confidenceUnrated ? `${all.confidenceUnrated} not rated` : undefined} n={all.confidenceRated} nUnit="rating"
      table={{ columns: [{ key: 'value', label: 'Confidence (1 to 7)', value: (r) => r.value, num: true }, { key: 'n', label: 'Answers', value: (r) => r.n, num: true }], rows: all.confidenceRated ? rows : [], rowKey: (r) => String(r.value) }}
    >
      <PlotFigure<{ value: number; n: number }> draw="barsY" render={render} label="How many answers got each confidence rating, 1 to 7" />
      <p className={ui.note} data-export-skip>How sure learners felt, not whether the answer was right.</p>
    </ChartCard>
  );
}

