// Module page charts: V14 paired pre → post + gain histogram, V15 scene funnel, V16 time per scene,
// V18 tasks, V19 metrics, V20 drop-off.
import { useCallback, useMemo } from 'react';
import { ChartCard, FewSwatch, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { DevTrialMark } from '../components/DevTrialMark.tsx';
import { useDevTrials } from '../components/devTrials.ts';
import { PlotFigure } from '../components/PlotFigure.tsx';
import ui from '../components/ui.module.css';
import { clip, fmtGain, fmtMin, fmtPct } from '../lib/format.ts';
import type { MetricSummary, ModuleId, ModulesConfig, ModuleSummary, Session } from '../model/index.ts';
import {
  gainBins, histogram, metricNumbers, optionalLabel, pairedSessions, sceneFunnel, sceneTimes, taskRows, type Bin, type PairedSessionRow,
  type SceneFunnelRow, type SceneTimeRow, type TaskRow,
} from '../model/visuals.ts';
import { FEW, TERMS } from '../lib/terms.ts';
import { useGo } from '../state/url.ts';
import { bandPadding, fifty, modColor, PCT_DOMAIN, pctFormat, pctTicks, Plot, plot, SMALL_N, TIP } from './plot.ts';
import { NARROW, rowAxis } from './rows.ts';
import { countAxis, maxOf } from './ticks.ts';
import styles from './charts.module.css';

// ---- V14 -----------------------------------------------------------------------------------------------------------

interface SlopePt { runId: string; participantId: string; side: 'Pre' | 'Post'; pct: number; row: PairedSessionRow }

export function PairedPrePost({ sessions, module, subtitle, smallN }: { sessions: readonly Session[]; module: ModuleId; subtitle: string; smallN: number }) {
  const go = useGo();
  const dev = useDevTrials();
  const rows = useMemo(() => pairedSessions(sessions, module), [sessions, module]);
  const bins = useMemo(() => gainBins(rows.flatMap((r) => (r.gain !== null ? [r.gain] : []))), [rows]);
  const meanPre = rows.length ? rows.reduce((s, r) => s + r.prePct, 0) / rows.length : 0;
  const meanPost = rows.length ? rows.reduce((s, r) => s + r.postPct, 0) / rows.length : 0;
  const small = rows.length < smallN;

  const slope = useCallback((width: number) => {
    const pts: SlopePt[] = rows.flatMap((r) => [
      { runId: r.runId, participantId: r.participantId, side: 'Pre' as const, pct: r.prePct, row: r },
      { runId: r.runId, participantId: r.participantId, side: 'Post' as const, pct: r.postPct, row: r },
    ]);
    const mean = [{ side: 'Pre', pct: meanPre }, { side: 'Post', pct: meanPost }];
    return plot({
      width, height: 300, marginLeft: 50, marginRight: 70, marginTop: 28,
      x: { type: 'point', domain: ['Pre', 'Post'], label: null, padding: 0.15 },
      y: { domain: PCT_DOMAIN, ticks: pctTicks, tickFormat: pctFormat, grid: true, label: '% correct' },
      marks: [
        fifty('y'),
        Plot.line(pts, { x: 'side', y: 'pct', z: 'runId', stroke: 'var(--neutral-ink)', strokeOpacity: Math.max(0.1, Math.min(0.5, 3 / Math.sqrt(rows.length + 1))), strokeWidth: 1 }),
        Plot.line(mean, { x: 'side', y: 'pct', stroke: small ? SMALL_N : 'var(--phase-post)', strokeWidth: 3 }),
        Plot.dot(mean, { x: 'side', y: 'pct', r: 5, fill: small ? SMALL_N : 'var(--phase-post)', stroke: 'var(--surface)', strokeWidth: 2 }),
        Plot.text(mean, { x: 'side', y: 'pct', text: (d: { pct: number }) => `mean ${fmtPct(d.pct)}`, dx: 10, textAnchor: 'start', fill: 'var(--text)', fontWeight: 600, filter: (d: { side: string }) => d.side === 'Post' }),
        Plot.tip(pts, Plot.pointer({
          x: 'side', y: 'pct', ...TIP, maxRadius: 120,
          title: (d: SlopePt) => `${d.participantId}\npre: ${fmtPct(d.row.prePct)}\npost: ${fmtPct(d.row.postPct)}\nlearning gain: ${fmtGain(d.row.gain)}\nclick: open session`,
        })),
      ],
    });
  }, [rows, meanPre, meanPost, small]);

  const hist = useCallback((width: number) => plot({
    width, height: 300, marginLeft: 40, marginTop: 16,
    x: { domain: [-1, 1], label: 'learning gain', ticks: [-1, -0.5, 0, 0.5, 1] },
    // countAxis is at least 0–1: with no gains (every pre at 100 %) all bins are 0 and a [0, 0] domain drew full-height bars.
    y: { label: 'sessions', grid: true, ...countAxis(maxOf(bins, (b) => b.n)) },
    marks: [
      Plot.rectY(bins, {
        x1: 'x0', x2: 'x1', y: 'n', insetLeft: 1, insetRight: 1, ry2: 2,
        fill: (d: Bin) => (d.x1 <= 0 ? 'var(--div-neg)' : d.x0 >= 0.1 ? 'var(--div-pos)' : 'var(--div-mid)'),
        stroke: (d: Bin) => (d.x0 >= 0 && d.x1 <= 0.1 ? 'var(--neutral-ink)' : 'none'),
      }),
      Plot.ruleY([0], { stroke: 'var(--axis)' }),
      Plot.ruleX([0], { stroke: 'var(--text-2)' }),
      Plot.tip(bins, Plot.pointerX({ x: (d: Bin) => (d.x0 + d.x1) / 2, y: 'n', ...TIP, title: (d: Bin) => `learning gain ${d.label}${d.x0 === -1 ? ' (incl. below −1)' : ''}\nsessions: ${d.n}` })),
    ],
  }), [bins]);

  const columns: Column<PairedSessionRow>[] = [
    { key: 'p', label: 'Participant', value: (r) => r.participantId, render: (r) => <><DevTrialMark reason={dev.reason(r.runId)} />{r.participantId}</> },
    ...(module === 'M4' ? [{ key: 'branch', label: 'Branch', title: BRANCH_DEF, value: (r: PairedSessionRow) => r.m4Branch ?? '' }] : []),
    { key: 'pre', label: 'Pre', value: (r) => r.prePct, render: (r) => fmtPct(r.prePct), num: true },
    { key: 'post', label: 'Post', value: (r) => r.postPct, render: (r) => fmtPct(r.postPct), num: true },
    { key: 'g', label: TERMS.gain.label, title: TERMS.gain.def, value: (r) => r.gain, render: (r) => fmtGain(r.gain), num: true },
  ];
  return (
    <ChartCard
      id="V14" wide title="Did each person improve, and by how much?" subtitle={`${subtitle} · sessions with both pre and post`} n={rows.length} nUnit="session"
      table={{ columns, rows, rowKey: (r) => r.runId, rowClassName: (r) => dev.rowClass(r.runId) }}
      legend={<>
        <Swatch line color="var(--neutral-ink)" label="one session" /><Swatch line color="var(--phase-post)" label="mean" />
        <span title={TERMS.gain.def} className={ui.legendGroup}>
          <Swatch color="var(--div-neg)" label="Got worse" /><Swatch color="var(--div-mid)" label="No change" /><Swatch color="var(--div-pos)" label="Improved" />
        </span>
      </>}
    >
      <div className={styles.twoUp}>
        <PlotFigure<SlopePt> draw="lines" focus="series" render={slope} label="Pre and post score per session" onPick={(d) => go(`/sessions/${d.runId}`)} />
        <PlotFigure<Bin> draw="barsY" render={hist} label="Histogram of learning gain" />
      </div>
    </ChartCard>
  );
}

// ---- V15 -----------------------------------------------------------------------------------------------------------

export function SceneFunnel({ sessions, module, config, subtitle, smallN }: { sessions: readonly Session[]; module: ModuleId; config: ModulesConfig; subtitle: string; smallN: number }) {
  const go = useGo();
  const rows = useMemo(() => sceneFunnel(sessions, module, config), [sessions, module, config]);
  const render = useCallback((width: number) => {
    const axis = rowAxis(width, { domain: rows.map((r) => r.label), step: 34, left: 200 });
    return plot({
      width, height: axis.height + 46, marginLeft: axis.marginLeft, marginRight: 90, marginBottom: axis.marginBottom,
      x: { label: 'sessions with a completed visit', grid: true, ...countAxis(rows[0]?.started ?? 0) },
      y: axis.y,
      marks: [
        Plot.barX(rows, { y: 'label', x: 'completedSessions', fill: (d: SceneFunnelRow) => (d.started < smallN ? SMALL_N : modColor(module)), rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(rows, { y: 'label', x: 'completedSessions', dx: 6, textAnchor: 'start', fill: 'var(--text)', text: (d: SceneFunnelRow) => `${d.completedSessions} / ${d.started}` }),
        Plot.tip(rows, Plot.pointerY({
          y: 'label', x: 'completedSessions', ...TIP,
          title: (d: SceneFunnelRow) => `${d.label}${d.scenes.length > 1 ? ` (${d.scenes.join(', ')})` : ''}\nsessions that completed it: ${d.completedSessions} of ${d.started} (${fmtPct(d.started ? (100 * d.completedSessions) / d.started : null)})${d.started < smallN ? `\n${FEW}` : ''}\nclick: those sessions`,
        })),
        ...axis.names,
      ],
    });
  }, [rows, module, smallN]);
  const columns: Column<SceneFunnelRow>[] = [
    { key: 'scene', label: 'Scene', value: (r) => r.label },
    { key: 'done', label: 'Completed', value: (r) => r.completedSessions, num: true },
    { key: 'started', label: 'Started module', value: (r) => r.started, num: true, small: (r) => r.started < smallN },
  ];
  return (
    <ChartCard id="V15" title="Where inside the module do people stop?" subtitle={subtitle} n={rows[0]?.started ?? 0} nUnit="session" table={{ columns, rows, rowKey: (r) => r.label }}
      legend={<FewSwatch counts={rows.map((r) => r.started)} smallN={smallN} unit="sessions" />}>
      <PlotFigure<SceneFunnelRow> draw="barsX" render={render} label="Sessions completing each required scene"
        onPick={(d) => go('/sessions', d.scenes.length === 1 ? { module, scene: d.scenes[0] } : { module })} />
      {rows.some((r) => r.scenes.length > 1) ? <p className={ui.note}>“{optionalLabel(module)}” = at least one of {rows.find((r) => r.scenes.length > 1)?.scenes.join(' / ')} completed.{module === 'M4' ? ' Runs from before the M4 split have no question scenes.' : ''}</p> : null}
    </ChartCard>
  );
}

// ---- V16 -----------------------------------------------------------------------------------------------------------

type Dot = SceneTimeRow['dots'][number] & { scene: string };

export function SceneTimes({ sessions, module, config, subtitle, smallN }: { sessions: readonly Session[]; module: ModuleId; config: ModulesConfig; subtitle: string; smallN: number }) {
  const go = useGo();
  const rows = useMemo(() => sceneTimes(sessions, module, config), [sessions, module, config]);
  const dots: Dot[] = useMemo(() => rows.flatMap((r) => {
    const show = r.dots.length <= 50 ? r.dots : r.dots.filter((d) => d.outlier);
    return show.map((d) => ({ ...d, scene: r.scene }));
  }), [rows]);
  const render = useCallback((width: number) => {
    const boxes = rows.filter((r) => r.box);
    const color = (d: SceneTimeRow) => ((d.box?.n ?? 0) < smallN ? SMALL_N : modColor(module));
    const axis = rowAxis(width, { domain: rows.map((r) => r.scene), step: 40, left: 200, padding: 0.3 });
    return plot({
      width, height: axis.height + 52, marginLeft: axis.marginLeft, marginRight: 20, marginBottom: axis.marginBottom,
      x: { label: 'minutes (completed visits)', grid: true, nice: true, zero: true },
      y: axis.y,
      marks: [
        Plot.ruleY(boxes, { y: 'scene', x1: (d: SceneTimeRow) => d.box?.whiskerLo, x2: (d: SceneTimeRow) => d.box?.whiskerHi, stroke: 'var(--text-2)', className: 'draw-whisker' }),
        Plot.barX(boxes, { y: 'scene', x1: (d: SceneTimeRow) => d.box?.p25, x2: (d: SceneTimeRow) => d.box?.p75, fill: color, fillOpacity: 0.35, r: 3, className: 'draw-box' }),
        Plot.tickX(boxes, { y: 'scene', x: (d: SceneTimeRow) => d.box?.median, stroke: color, strokeWidth: 3, className: 'draw-median' }),
        Plot.dot(dots, { y: 'scene', x: 'min', r: 3, fill: 'var(--text-2)', fillOpacity: 0.45, stroke: 'var(--surface)', strokeWidth: 1 }),
        Plot.tip(dots, Plot.pointer({
          y: 'scene', x: 'min', ...TIP,
          title: (d: Dot) => `${d.participantId} · ${d.scene}\ntime: ${fmtMin(d.min)}${d.outlier ? ' (unusual)' : ''}\nclick: open session`,
        })),
        Plot.tip(boxes, Plot.pointerY({
          y: 'scene', x: (d: SceneTimeRow) => d.box?.p75, anchor: 'bottom', ...TIP, filter: () => dots.length === 0,
          title: (d: SceneTimeRow) => `${d.scene}\nvisits: ${d.box?.n}\nmedian: ${fmtMin(d.box?.median)}\nmiddle half: ${fmtMin(d.box?.p25)} to ${fmtMin(d.box?.p75)}`,
        })),
        ...axis.names,
      ],
    });
  }, [rows, dots, module, smallN]);
  const columns: Column<SceneTimeRow>[] = [
    { key: 'scene', label: 'Scene', value: (r) => r.scene },
    { key: 'n', label: 'n', value: (r) => r.box?.n ?? 0, num: true, small: (r) => (r.box?.n ?? 0) < smallN },
    { key: 'p25', label: 'Middle half from', value: (r) => r.box?.p25, render: (r) => fmtMin(r.box?.p25), num: true },
    { key: 'median', label: 'Median', value: (r) => r.box?.median, render: (r) => fmtMin(r.box?.median), num: true },
    { key: 'p75', label: 'Middle half to', value: (r) => r.box?.p75, render: (r) => fmtMin(r.box?.p75), num: true },
    { key: 'max', label: 'Max', value: (r) => r.box?.max, render: (r) => fmtMin(r.box?.max), num: true },
  ];
  return (
    <ChartCard id="V16" title="Which scenes take longest, or vary most?" subtitle={subtitle} n={rows.reduce((s, r) => s + (r.box?.n ?? 0), 0)} nUnit="scene visit"
      table={{ columns, rows, rowKey: (r) => r.scene }}
      legend={<><FewSwatch counts={rows.map((r) => r.box?.n ?? 0)} smallN={smallN} unit="visits" /><span title="Box: the middle half of visits (25th to 75th percentile). Thick tick: the median. Lines: out to 1.5 × the box's width. Dots: single visits (only the unusual ones when there are more than 50).">box = middle half of visits · tick = median</span></>}>
      <PlotFigure<Dot> draw="box" render={render} label="Minutes per scene visit" onPick={(d) => { if ('runId' in d) go(`/sessions/${d.runId}`); }} />
    </ChartCard>
  );
}

// ---- V18 -----------------------------------------------------------------------------------------------------------

export function Tasks({ sessions, module, subtitle, smallN }: { sessions: readonly Session[]; module: ModuleId; subtitle: string; smallN: number }) {
  const go = useGo();
  const rows = useMemo(() => taskRows(sessions, module), [sessions, module]);
  const render = useCallback((width: number) => {
    const ok = rows.filter((r) => r.minutes);
    const col = (d: TaskRow) => (d.n < smallN ? SMALL_N : modColor(module));
    const axis = rowAxis(width, { domain: ok.map((r) => r.taskId), step: 36, left: 160, padding: 0.4 });
    return plot({
      width, height: axis.height + 52, marginLeft: axis.marginLeft, marginRight: 110, marginBottom: axis.marginBottom,
      x: { label: 'minutes (dot = median, bar = middle half)', grid: true, nice: true, zero: true },
      y: axis.y,
      marks: [
        Plot.barX(ok, { y: 'taskId', x1: (d: TaskRow) => d.minutes?.p25, x2: (d: TaskRow) => d.minutes?.p75, fill: col, fillOpacity: 0.35, r: 3 }),
        Plot.dot(ok, { y: 'taskId', x: (d: TaskRow) => d.minutes?.median, r: 5, fill: col, stroke: 'var(--surface)', strokeWidth: 2 }),
        Plot.text(ok, {
          y: 'taskId', frameAnchor: 'right', dx: 100, textAnchor: 'end', fill: 'var(--text)',
          text: (d: TaskRow) => (d.successPct === null ? 'success –' : `✓ ${fmtPct(d.successPct)}`),
        }),
        Plot.tip(ok, Plot.pointerY({
          y: 'taskId', x: (d: TaskRow) => d.minutes?.median, ...TIP,
          title: (d: TaskRow) => `${d.taskId}\nattempts: ${d.n}${d.n < smallN ? ' (few)' : ''}\nmedian: ${fmtMin(d.minutes?.median)}\nmiddle half: ${fmtMin(d.minutes?.p25)} to ${fmtMin(d.minutes?.p75)}\nsuccess: ${d.successN} of ${d.knownN} with a result${d.successPct !== null ? ` (${fmtPct(d.successPct)})` : ''}\nclick: sessions with this task`,
        })),
        ...axis.names,
      ],
    });
  }, [rows, module, smallN]);
  const columns: Column<TaskRow>[] = [
    { key: 'task', label: 'Task', value: (r) => r.taskId },
    { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
    { key: 'median', label: 'Median', value: (r) => r.minutes?.median, render: (r) => fmtMin(r.minutes?.median), num: true },
    { key: 'iqr', label: 'Middle half', csv: (r) => (r.minutes ? `${r.minutes.p25.toFixed(1)}–${r.minutes.p75.toFixed(1)}` : null), render: (r) => `${fmtMin(r.minutes?.p25)}–${fmtMin(r.minutes?.p75)}`, num: true },
    { key: 'succ', label: 'Success', value: (r) => r.successPct, render: (r) => (r.successPct === null ? '–' : `${fmtPct(r.successPct)} (${r.successN}/${r.knownN})`), num: true },
  ];
  return (
    <ChartCard id="V18" title="How long do hands-on tasks take, and how often do they succeed?" subtitle={subtitle} n={rows.reduce((s, r) => s + r.n, 0)} nUnit="task attempt" table={{ columns, rows, rowKey: (r) => r.taskId }}
      legend={<FewSwatch counts={rows.map((r) => r.n)} smallN={smallN} unit="attempts" />}>
      <PlotFigure<TaskRow> draw="barsX" render={render} label="Task duration and success" onPick={(d) => go('/sessions', { module, task: d.taskId })} />
    </ChartCard>
  );
}

// ---- V19 -----------------------------------------------------------------------------------------------------------

interface CatRow { value: string; n: number }

function MetricChart({ metric, sessions, module, smallN, subtitle }: { metric: MetricSummary; sessions: readonly Session[]; module: ModuleId; smallN: number; subtitle: string }) {
  const bins = useMemo(() => (metric.numeric ? histogram(metricNumbers(sessions, module, metric.key), 10) : []), [metric, sessions, module]);
  const cats: CatRow[] = useMemo(() => metric.categorical ?? [], [metric]);
  const render = useCallback((width: number) => {
    if (metric.numeric) {
      return plot({
        width, height: 200, marginLeft: 40,
        x: { label: metric.key, nice: false },
        y: { label: 'count', grid: true, ...countAxis(maxOf(bins, (b) => b.n)) },
        marks: [
          bins.length === 1
            ? Plot.barY(bins, { x: 'label', y: 'n', fill: modColor(module), ry2: 3 })
            : Plot.rectY(bins, { x1: 'x0', x2: 'x1', y: 'n', fill: (d: Bin) => (d.n < smallN ? SMALL_N : modColor(module)), insetLeft: 1, insetRight: 1, ry2: 3 }),
          Plot.ruleY([0], { stroke: 'var(--axis)' }),
          Plot.tip(bins, Plot.pointerX({ x: (d: Bin) => (bins.length === 1 ? d.label : (d.x0 + d.x1) / 2), y: 'n', ...TIP, title: (d: Bin) => `${metric.key} ${d.label}\nn: ${d.n}${d.n < smallN ? ' (few)' : ''}` } as Plot.TipOptions)),
        ],
      });
    }
    const axis = rowAxis(width, { domain: cats.slice(0, 12).map((c) => c.value), step: 30, left: 160, name: (v) => clip(v, width < NARROW ? 60 : 24) });
    return plot({
      width, height: axis.height + 46, marginLeft: axis.marginLeft, marginRight: 60, marginBottom: axis.marginBottom,
      x: { label: 'count', grid: true, ...countAxis(maxOf(cats, (c) => c.n)) },
      y: axis.y,
      marks: [
        Plot.barX(cats.slice(0, 12), { y: 'value', x: 'n', fill: (d: CatRow) => (d.n < smallN ? SMALL_N : modColor(module)), rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(cats.slice(0, 12), { y: 'value', x: 'n', text: (d: CatRow) => String(d.n), dx: 6, textAnchor: 'start', fill: 'var(--text)' }),
        Plot.tip(cats.slice(0, 12), Plot.pointerY({ y: 'value', x: 'n', ...TIP, title: (d: CatRow) => `${d.value}\nn: ${d.n} (${fmtPct((100 * d.n) / metric.n)})${d.n < smallN ? `\n${FEW}` : ''}` })),
        ...axis.names,
      ],
    });
  }, [metric, bins, cats, module, smallN]);
  const numCols: Column<Bin>[] = [
    { key: 'range', label: 'Range', value: (r) => r.label },
    { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
  ];
  const catCols: Column<CatRow>[] = [
    { key: 'value', label: 'Value', value: (r) => r.value },
    { key: 'n', label: 'n', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
  ];
  const title = metric.key === 'm1_reba_activity' ? 'Which REBA trade do people pick?' : `What values does “${metric.key}” take?`;
  return metric.numeric ? (
    <ChartCard id={`V19-${metric.key}`} title={title} subtitle={`${subtitle} · numeric, 10 bins`} n={metric.n} nUnit="value" table={{ columns: numCols, rows: bins, rowKey: (r) => r.label }}
      legend={<FewSwatch counts={bins.length > 1 ? bins.map((b) => b.n) : []} smallN={smallN} unit="values" />}>
      <PlotFigure<Bin> draw="barsY" render={render} label={`Histogram of ${metric.key}`} />
    </ChartCard>
  ) : (
    <ChartCard id={`V19-${metric.key}`} title={title} subtitle={`${subtitle}${cats.length > 12 ? ' · top 12 shown' : ''}`} n={metric.n} nUnit="value" table={{ columns: catCols, rows: cats.slice(0, 12), rowKey: (r) => r.value }}
      legend={<FewSwatch counts={cats.slice(0, 12).map((c) => c.n)} smallN={smallN} unit="values" />}>
      <PlotFigure<CatRow> draw="barsX" render={render} label={`Counts of ${metric.key}`} />
    </ChartCard>
  );
}

export function Metrics({ summary, sessions, module, smallN, subtitle }: { summary: ModuleSummary; sessions: readonly Session[]; module: ModuleId; smallN: number; subtitle: string }) {
  const metrics = summary.metrics.filter((m) => m.numeric || m.categorical?.length);
  if (metrics.length === 0) return null;
  return <>{metrics.map((m) => <MetricChart key={m.key} metric={m} sessions={sessions} module={module} smallN={smallN} subtitle={subtitle} />)}</>;
}

// ---- M4 branch picked (DEV_TASKS B3) -------------------------------------------------------------------------------

export const BRANCH_DEF = 'M4 branch: the answer m4_branch when the headset recorded it, else the branch scene(s) completed '
  + '(SocialIssues → social, EthicalIssues → ethical, both, or none). Old-layout runs usually show ethical: Social was cut short there.';

type BranchRow = ModuleSummary['branches'][number];

export function BranchPicked({ summary, subtitle, smallN }: { summary: ModuleSummary; subtitle: string; smallN: number }) {
  const rows = summary.branches;
  const total = rows.reduce((s, r) => s + r.n, 0);
  const render = useCallback((width: number) => plot({
    width, height: rows.length * 32 + 34, marginLeft: 80, marginRight: 80,
    x: { label: 'sessions', grid: true, ...countAxis(maxOf(rows, (r) => r.n)) },
    y: { domain: rows.map((r) => r.branch), label: null, padding: bandPadding(32) },
    marks: [
      Plot.barX(rows, { y: 'branch', x: 'n', fill: (d: BranchRow) => (d.n < smallN ? SMALL_N : modColor('M4')), rx2: 4 }),
      Plot.ruleX([0], { stroke: 'var(--axis)' }),
      Plot.text(rows, { y: 'branch', x: 'n', text: (d: BranchRow) => `${d.n} · ${fmtPct(total ? (100 * d.n) / total : null)}`, dx: 6, textAnchor: 'start', fill: 'var(--text)' }),
      Plot.tip(rows, Plot.pointerY({ y: 'branch', x: 'n', ...TIP, title: (d: BranchRow) => `${d.branch}\nsessions: ${d.n} of ${total}${d.n < smallN ? ' (few)' : ''}` })),
    ],
  }), [rows, total, smallN]);
  const columns: Column<BranchRow>[] = [
    { key: 'branch', label: 'Branch', title: BRANCH_DEF, value: (r) => r.branch },
    { key: 'n', label: 'Sessions', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
  ];
  return (
    <ChartCard id="V27" title="Which M4 branch did people pick?" subtitle={`${subtitle} · sessions that reached M4`} n={total} nUnit="session"
      table={{ columns, rows, rowKey: (r) => r.branch }} legend={<><FewSwatch counts={rows.map((r) => r.n)} smallN={smallN} unit="sessions" /><span title={BRANCH_DEF}>social / ethical / both / none</span></>}>
      <PlotFigure<BranchRow> draw="barsX" render={render} label="Sessions per M4 branch" />
    </ChartCard>
  );
}

// ---- V20 -----------------------------------------------------------------------------------------------------------

type DropRow = ModuleSummary['dropOff'][number];

export function DropOff({ summary, module, subtitle, smallN }: { summary: ModuleSummary; module: ModuleId; subtitle: string; smallN: number }) {
  const go = useGo();
  const rows = summary.dropOff;
  const render = useCallback((width: number) => {
    const axis = rowAxis(width, { domain: rows.map((r) => r.lastScene), step: 32, left: 200 });
    return plot({
      width, height: axis.height + 46, marginLeft: axis.marginLeft, marginRight: 60, marginBottom: axis.marginBottom,
      x: { label: 'sessions that quit here', grid: true, ...countAxis(maxOf(rows, (r) => r.n)) },
      y: axis.y,
      marks: [
        Plot.barX(rows, { y: 'lastScene', x: 'n', fill: (d: DropRow) => (d.n < smallN ? SMALL_N : 'var(--state-left-fill)'), rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(rows, { y: 'lastScene', x: 'n', text: (d: DropRow) => `⏏ ${d.n}`, dx: 6, textAnchor: 'start', fill: 'var(--text)' }),
        Plot.tip(rows, Plot.pointerY({ y: 'lastScene', x: 'n', ...TIP, title: (d: DropRow) => `⏏ quit at ${d.lastScene}\nsessions: ${d.n}${d.n < smallN ? ' (few)' : ''}\nclick: those sessions` })),
        ...axis.names,
      ],
    });
  }, [rows, smallN]);
  const columns: Column<DropRow>[] = [
    { key: 'scene', label: 'Last scene', value: (r) => r.lastScene },
    { key: 'n', label: 'Sessions', value: (r) => r.n, num: true, small: (r) => r.n < smallN },
  ];
  return (
    <ChartCard id="V20" title="When people stop in this module, where are they?" subtitle={`${subtitle} · module state “quit here”: the session ended in this module unfinished (“moved on” is not counted)`} n={rows.reduce((s, r) => s + r.n, 0)} nUnit="session"
      table={{ columns, rows, rowKey: (r) => r.lastScene }} legend={<>{rows.some((r) => r.n >= smallN) ? <Swatch color="var(--state-left-fill)" icon="⏏" label="quit here" /> : null}<FewSwatch counts={rows.map((r) => r.n)} smallN={smallN} unit="sessions" /></>}>
      <PlotFigure<DropRow> draw="barsX" render={render} label="Last scene of sessions that stopped in the module" onPick={(d) => go('/sessions', { module, state: 'left', lastScene: d.lastScene })} />
    </ChartCard>
  );
}
