// The viewer page (D5): the Overview built only from dashboard/summary/latest (src/model/summary.ts). Every figure
// is an aggregate; cells with n < smallN arrive suppressed and show as "< 3". Charts download as PNG / SVG only.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { PlotFigure } from '../components/PlotFigure.tsx';
import ui from '../components/ui.module.css';
import { FlowSvg } from '../charts/flow.tsx';
import { runsTextDefault, type FlowText } from '../charts/flowText.ts';
import flowStyles from '../charts/flow.module.css';
import { fifty, PCT_DOMAIN, pctFormat, pctTicks, Plot, plot, TIP } from '../charts/plot.ts';
import { rowAxis } from '../charts/rows.ts';
import { countAxis, maxOf } from '../charts/ticks.ts';
import { FORCED_VIEWER } from '../data/index.ts';
import { DataContext, type DataState } from '../data/useData.ts';
import { dayToDate, fmtDate, fmtDateTime, fmtGain, fmtPct, fmtPts } from '../lib/format.ts';
import { TERMS } from '../lib/terms.ts';
import type { Cell, SummaryBody, SummaryModule, SummaryQuestion } from '../model/summary.ts';
import { summaryFlow } from './summaryFlow.ts';
import { useSummary } from './useSummary.ts';
import v from './viewer.module.css';

// ---- Formatting ----------------------------------------------------------------------------------------------------

function show(c: Cell, smallN: number, fmt: (x: number | null) => string): string {
  return c.suppressed ? `< ${smallN}` : fmt(c.value);
}
const int = (x: number | null) => (x === null ? '–' : x.toLocaleString());
const min = (x: number | null) => (x === null ? '–' : `${x.toFixed(1)} min`);
const nText = (c: Cell, smallN: number) => (c.suppressed ? `n < ${smallN}` : `n ${c.n ?? 0}`);
const SUPPRESSED_TITLE = (smallN: number) => `Hidden: fewer than ${smallN} people`;

// ---- KPI tiles -----------------------------------------------------------------------------------------------------

function Tiles({ s }: { s: SummaryBody }) {
  const t = s.totals;
  const tiles: { label: string; c: Cell; fmt: (x: number | null) => string; foot: string }[] = [
    { label: 'Participants', c: t.participants, fmt: int, foot: 'distinct participant IDs' },
    { label: 'Sessions', c: t.sessions, fmt: int, foot: 'study sessions' },
    { label: 'Completed', c: t.completedPct, fmt: fmtPct, foot: `${show(t.completedSessions, s.smallN, int)} of ${show(t.sessions, s.smallN, int)} sessions` },
    { label: 'Median session', c: t.medianSessionMin, fmt: min, foot: nText(t.medianSessionMin, s.smallN) },
    { label: 'Mean pre-test score', c: t.meanPrePct, fmt: fmtPct, foot: `module visits with pre + post · ${nText(t.meanPrePct, s.smallN)}` },
    { label: 'Mean post-test score', c: t.meanPostPct, fmt: fmtPct, foot: `module visits with pre + post · ${nText(t.meanPostPct, s.smallN)}` },
  ];
  return (
    <div className={ui.kpis} data-testid="viewer-kpis">
      {tiles.map((x) => (
        <div key={x.label} className={ui.kpi} title={x.c.suppressed ? SUPPRESSED_TITLE(s.smallN) : undefined}>
          <div className={ui.kpiLabel}>{x.label}</div>
          <div className={`${ui.kpiValue} ${x.c.suppressed ? v.suppressed : ''}`}>{show(x.c, s.smallN, x.fmt)}</div>
          <div className={ui.kpiFoot}>{x.foot}</div>
        </div>
      ))}
    </div>
  );
}

// ---- Module funnel -------------------------------------------------------------------------------------------------

interface FunnelRow { module: string; name: string; started: number; completed: number; hidden: boolean; label: string }

function Funnel({ s, subtitle }: { s: SummaryBody; subtitle: string }) {
  const rows: FunnelRow[] = useMemo(() => s.modules.map((m) => ({
    module: m.module, name: m.name, hidden: m.started.suppressed,
    started: m.started.value ?? 0, completed: m.completed.value ?? 0,
    label: m.started.suppressed ? `< ${s.smallN} (hidden)` : `${m.completed.value ?? 0} / ${m.started.value ?? 0} · ${fmtPct(m.completionPct.value)}`,
  })), [s]);
  const render = useCallback((width: number) => {
    const axis = rowAxis(width, { domain: rows.map((r) => r.name), step: 40, left: 190 });
    return plot({
      width, height: axis.height + 42, marginLeft: axis.marginLeft, marginRight: 130, marginBottom: axis.marginBottom,
      // At least 0–3 on x: with every module hidden all bars are 0 and the axis would have no range.
      x: { label: 'sessions', grid: true, ...countAxis(Math.max(s.smallN, maxOf(rows, (r) => r.started))) },
      y: axis.y,
      marks: [
        Plot.barX(rows, { y: 'name', x: 'started', fill: 'var(--seq-250)', rx2: 4 }),
        Plot.barX(rows, { y: 'name', x: 'completed', fill: 'var(--seq-600)', rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(rows, { y: 'name', x: 'started', text: 'label', dx: 8, textAnchor: 'start', fill: (d: FunnelRow) => (d.hidden ? 'var(--small-n)' : 'var(--text)') }),
        Plot.tip(rows, Plot.pointerY({ y: 'name', x: 'started', ...TIP, title: (d: FunnelRow) => `${d.name}\n${d.hidden ? SUPPRESSED_TITLE(s.smallN) : `started: ${d.started}\ncompleted: ${d.completed}`}` })),
        ...axis.names,
      ],
    });
  }, [rows, s.smallN]);
  const columns: Column<SummaryModule>[] = [
    { key: 'module', label: 'Module', value: (r) => r.name },
    { key: 'started', label: 'Started', value: (r) => r.started.value, render: (r) => show(r.started, s.smallN, int), num: true, small: (r) => r.started.suppressed },
    { key: 'completed', label: 'Completed', value: (r) => r.completed.value, render: (r) => show(r.completed, s.smallN, int), num: true, small: (r) => r.completed.suppressed },
    { key: 'pct', label: 'Completion', value: (r) => r.completionPct.value, render: (r) => show(r.completionPct, s.smallN, fmtPct), num: true, small: (r) => r.completionPct.suppressed },
  ];
  return (
    <ChartCard
      id="V2" title="How far do people get?" subtitle={subtitle} n={s.modules[0]?.started.value ?? 0} nUnit="session" csv={false}
      table={{ columns, rows: s.modules, rowKey: (r) => r.module }}
      legend={<><Swatch color="var(--seq-250)" label="started" /><Swatch color="var(--seq-600)" label="completed" /></>}
    >
      <PlotFigure<FunnelRow> draw="barsX" render={render} label="Module funnel: sessions that started and completed each module" />
    </ChartCard>
  );
}

// ---- Pre → post by module ------------------------------------------------------------------------------------------

interface PrePostRow { name: string; pre: number; post: number; preLo: number | null; preHi: number | null; postLo: number | null; postHi: number | null; n: number; delta: string; gain: string }

function PrePost({ s, subtitle }: { s: SummaryBody; subtitle: string }) {
  const rows: PrePostRow[] = useMemo(() => s.modules.flatMap((m) => (
    m.prePct.suppressed || m.prePct.value === null || m.postPct.value === null ? [] : [{
      name: m.name, pre: m.prePct.value, post: m.postPct.value, preLo: m.prePct.lo, preHi: m.prePct.hi, postLo: m.postPct.lo, postHi: m.postPct.hi,
      n: m.prePct.n ?? 0, delta: fmtPts(m.deltaPts.value), gain: `gain ${show(m.meanGain, s.smallN, fmtGain)} · ${nText(m.meanGain, s.smallN)}`,
    }])), [s]);
  const hidden = s.modules.filter((m) => m.prePct.suppressed).map((m) => m.module);
  const render = useCallback((width: number) => {
    const ci = rows.flatMap((r) => [
      ...(r.preLo !== null && r.preHi !== null ? [{ name: r.name, p: 'pre', lo: r.preLo, hi: r.preHi }] : []),
      ...(r.postLo !== null && r.postHi !== null ? [{ name: r.name, p: 'post', lo: r.postLo, hi: r.postHi }] : []),
    ]);
    const axis = rowAxis(width, { domain: rows.map((r) => r.name), step: 44, left: 190 });
    return plot({
      width, height: axis.height + 56, marginLeft: axis.marginLeft, marginRight: 135, marginBottom: 44,
      x: { domain: PCT_DOMAIN, ticks: pctTicks, tickFormat: pctFormat, grid: true, label: 'mean % correct (people with pre + post)', labelAnchor: 'center', labelArrow: 'none', labelOffset: 36 },
      y: axis.y,
      marks: [
        fifty('x'),
        Plot.ruleY(rows, { y: 'name', x1: 'pre', x2: 'post', stroke: 'var(--axis)', strokeWidth: 2 }),
        Plot.ruleY(ci.filter((d) => d.p === 'pre'), { y: 'name', x1: 'lo', x2: 'hi', dy: -8, stroke: 'var(--phase-pre)', strokeWidth: 1.5 }),
        Plot.ruleY(ci.filter((d) => d.p === 'post'), { y: 'name', x1: 'lo', x2: 'hi', dy: 8, stroke: 'var(--phase-post)', strokeWidth: 1.5 }),
        Plot.dot(rows, { y: 'name', x: 'pre', r: 6, fill: 'var(--phase-pre)', stroke: 'var(--surface)', strokeWidth: 2 }),
        Plot.dot(rows, { y: 'name', x: 'post', r: 6, fill: 'var(--phase-post)', stroke: 'var(--surface)', strokeWidth: 2 }),
        Plot.text(rows, { y: 'name', x: 100, dx: 10, dy: -7, textAnchor: 'start', text: 'delta', fill: 'var(--text)', fontWeight: 600 }),
        Plot.text(rows, { y: 'name', x: 100, dx: 10, dy: 8, textAnchor: 'start', text: 'gain', fill: 'var(--text-2)' }),
        Plot.tip(rows, Plot.pointerY({
          y: 'name', x: 'post', ...TIP,
          title: (d: PrePostRow) => `${d.name}\npeople with pre + post: ${d.n}\npre: ${fmtPct(d.pre)}\npost: ${fmtPct(d.post)} (${d.delta})\n${d.gain}`,
        })),
        ...axis.names,
      ],
    });
  }, [rows]);
  const columns: Column<SummaryModule>[] = [
    { key: 'module', label: 'Module', value: (r) => r.name },
    { key: 'n', label: TERMS.paired.label, title: TERMS.paired.def, value: (r) => r.prePct.n, render: (r) => show(r.prePct, s.smallN, (_x) => String(r.prePct.n ?? 0)), num: true, small: (r) => r.prePct.suppressed },
    { key: 'pre', label: 'Mean pre', value: (r) => r.prePct.value, render: (r) => show(r.prePct, s.smallN, fmtPct), num: true, small: (r) => r.prePct.suppressed },
    { key: 'post', label: 'Mean post', value: (r) => r.postPct.value, render: (r) => show(r.postPct, s.smallN, fmtPct), num: true, small: (r) => r.postPct.suppressed },
    { key: 'delta', label: TERMS.improvement.label, title: TERMS.improvement.def, value: (r) => r.deltaPts.value, render: (r) => show(r.deltaPts, s.smallN, fmtPts), num: true, small: (r) => r.deltaPts.suppressed },
    { key: 'gain', label: TERMS.gain.label, title: TERMS.gain.def, value: (r) => r.meanGain.value, render: (r) => `${show(r.meanGain, s.smallN, fmtGain)} (${nText(r.meanGain, s.smallN)})`, num: true, small: (r) => r.meanGain.suppressed },
  ];
  return (
    <ChartCard
      id="V4" title="Did people learn, module by module?" csv={false}
      subtitle={`${subtitle} · sessions with both pre and post only${hidden.length ? ` · ${hidden.join(', ')} hidden (n < ${s.smallN})` : ''}`}
      n={rows.reduce((t, r) => t + r.n, 0)} nUnit="module visit" table={{ columns, rows: s.modules, rowKey: (r) => r.module }}
      legend={<><Swatch color="var(--phase-pre)" label="pre" /><Swatch color="var(--phase-post)" label="post" /><span title={TERMS.likelyRange.def}>{TERMS.likelyRange.label}</span></>}
    >
      {rows.length
        ? <PlotFigure<PrePostRow> render={render} label="Mean pre and post score per module" />
        : <p className={ui.emptyChart}>Every module has fewer than {s.smallN} people with both a pre- and a post-test so far.</p>}
    </ChartCard>
  );
}

// ---- Flow chart ----------------------------------------------------------------------------------------------------

interface FlowRow { box: string; participants: string; runs: string }

function Flow({ s, subtitle }: { s: SummaryBody; subtitle: string }) {
  const flow = useMemo(() => summaryFlow(s), [s]);
  const labels = useMemo(() => new Map(s.flow.excluded.flatMap((b) => b.ruleReasons.map((r) => [r.reason, r.label] as const))), [s]);
  const text: FlowText = useMemo(() => ({
    box: (b) => (Number.isNaN(b.participants) ? `< ${s.smallN} (hidden)` : runsTextDefault(b)),
    rule: (r) => `${labels.get(r.reason) ?? r.reason}: ${Number.isNaN(r.runs) ? `< ${s.smallN}` : r.runs} run${r.runs === 1 ? '' : 's'}`,
  }), [labels, s.smallN]);
  const all = [s.flow.enrolled, s.flow.notStarted, s.flow.started, ...s.flow.excluded, s.flow.included, ...s.flow.completed, ...s.flow.analyzed];
  const rows: FlowRow[] = all.map((b) => ({ box: b.label, participants: show(b.participants, s.smallN, int), runs: show(b.runs, s.smallN, int) }));
  const columns: Column<FlowRow>[] = [
    { key: 'box', label: 'Box', value: (r) => r.box },
    { key: 'participants', label: 'Participants', value: (r) => r.participants, num: true },
    { key: 'runs', label: 'Runs', value: (r) => r.runs, num: true },
  ];
  return (
    <ChartCard id="v26" title="How many people got from enrolment to analysis?" subtitle={subtitle} n={s.flow.started.participants.value ?? 0} nUnit="participant" wide csv={false}
      table={{ columns, rows, rowKey: (r) => r.box }}>
      <div className={flowStyles.wrap}><FlowSvg flow={flow} config={null} text={text} /></div>
    </ChartCard>
  );
}

// ---- Tables --------------------------------------------------------------------------------------------------------

function ModuleTable({ s }: { s: SummaryBody }) {
  const cellCol = (key: string, label: string, get: (m: SummaryModule) => Cell, fmt: (x: number | null) => string, title?: string): Column<SummaryModule> =>
    ({ key, label, title, value: (r) => get(r).value, render: (r) => show(get(r), s.smallN, fmt), num: true, small: (r) => get(r).suppressed });
  const columns: Column<SummaryModule>[] = [
    { key: 'module', label: 'Module', value: (r) => r.name, render: (r) => <><span className={ui.modDot} style={{ background: `var(--mod-${r.module})` }} />{r.name}</> },
    cellCol('started', 'Started', (m) => m.started, int),
    cellCol('completion', 'Completion', (m) => m.completionPct, fmtPct),
    cellCol('active', 'Median active time', (m) => m.medianActiveMin, min),
    cellCol('pre', 'Mean pre', (m) => m.prePct, fmtPct),
    cellCol('post', 'Mean post', (m) => m.postPct, fmtPct),
    cellCol('delta', TERMS.improvement.label, (m) => m.deltaPts, fmtPts, TERMS.improvement.def),
    cellCol('gain', TERMS.gain.label, (m) => m.meanGain, fmtGain, TERMS.gain.def),
  ];
  return <DataTable columns={columns} rows={s.modules} rowKey={(r) => r.module} caption="Per-module summary" sortable={false} />;
}

function QuestionTable({ s }: { s: SummaryBody }) {
  const columns: Column<SummaryQuestion>[] = [
    { key: 'module', label: 'Module', value: (r) => r.module },
    { key: 'phase', label: 'Test', value: (r) => r.phase },
    { key: 'q', label: 'Question', value: (r) => r.label },
    { key: 'pct', label: '% correct', value: (r) => r.correctPct.value, render: (r) => show(r.correctPct, s.smallN, fmtPct), num: true, small: (r) => r.correctPct.suppressed, bar: (r) => r.correctPct.value },
    { key: 'n', label: 'n', value: (r) => r.correctPct.n, render: (r) => (r.correctPct.suppressed ? `< ${s.smallN}` : String(r.correctPct.n ?? 0)), num: true },
  ];
  return <DataTable columns={columns} rows={s.questions} rowKey={(r) => `${r.module}|${r.questionId}`} caption="% correct per question" maxHeight={480} />;
}

// ---- Page ----------------------------------------------------------------------------------------------------------

export function ViewerOverview() {
  const summary = useSummary();
  const [fixtureError, setFixtureError] = useState<string | null>(null);
  useEffect(() => {
    // Inlined env check (not FORCED_VIEWER) so a Firebase build drops this import and its fixture chunk.
    if (import.meta.env.VITE_DATA_SOURCE !== 'fixture' || import.meta.env.VITE_ROLE !== 'viewer') return;
    void import('./fixtureSummary.ts').then(({ loadFixtureSummary }) => loadFixtureSummary((e) => setFixtureError(e.message)));
  }, []);
  const latest = summary.latest;
  // Exports stamp "Data as of <publish time>" (useExportMeta reads the data time from DataContext).
  const dataState: DataState = useMemo(() => ({ phase: 'loading', source: 'summary', live: { connection: 'static', ...(latest ? { lastUpdateMs: latest.atMs } : {}) } }), [latest]);

  let body;
  if (fixtureError) body = <Notice title="Can't build the fixture summary.">{fixtureError}</Notice>;
  else if (summary.status === 'error') {
    body = <Notice title="Can't load the summary.">{summary.readDenied ? 'The database refused the read: this account is not on the viewer list (or the viewer rules are not published yet).' : summary.error}</Notice>;
  } else if (summary.status !== 'ready' || (FORCED_VIEWER && !latest)) body = <p className={ui.meta}>Loading the summary…</p>;
  else if (!latest) body = <Notice title="No summary published yet.">The study team publishes it from the dashboard (Overview → Export → Publish summary for viewers). Check back later.</Notice>;
  else {
    const s = latest.body;
    const range = s.firstDay && s.lastDay ? `sessions ${fmtDate(dayToDate(s.firstDay).getTime())} to ${fmtDate(dayToDate(s.lastDay).getTime())}` : 'no sessions yet';
    const sub = `${s.population} · as of ${fmtDate(latest.atMs)}`;
    body = (
      <>
        <div className={ui.pageHead}>
          <h1>How is the study going?</h1>
          <span className={ui.meta} title={`Published ${fmtDateTime(latest.atMs)} · dashboard ${latest.dashboardVersion}`}>
            As of {fmtDate(latest.atMs)} · {s.population}, {range} · figures from fewer than {s.smallN} people are hidden
          </span>
        </div>
        <Tiles s={s} />
        <div className={ui.grid}>
          <Funnel s={s} subtitle={sub} />
          <PrePost s={s} subtitle={sub} />
          <Flow s={s} subtitle={sub} />
        </div>
        <h2 className={ui.sectionTitle}>How does each module compare?</h2>
        <div className={ui.stack}><ModuleTable s={s} /></div>
        <h2 className={ui.sectionTitle}>How often is each question answered correctly?</h2>
        <div className={ui.stack}><QuestionTable s={s} /></div>
      </>
    );
  }
  return (
    <DataContext.Provider value={dataState}>
      <main className={ui.page}>{body}</main>
    </DataContext.Provider>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={ui.notice} role="status">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}
