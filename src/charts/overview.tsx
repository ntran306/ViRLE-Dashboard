// Overview charts: V1 KPI strip, V2 module funnel, V3 sessions per day, V4 pre → post by module, V6 session matrix.
import { useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import type { Column } from '../components/DataTable.tsx';
import { useHoverTip } from '../components/HoverTip.tsx';
import { DevTrialMark } from '../components/DevTrialMark.tsx';
import { OverrideMark } from '../components/OverrideMark.tsx';
import { useDevTrials } from '../components/devTrials.ts';
import { Icon, type LucideIcon } from '../components/Icon.tsx';
import { PlotFigure } from '../components/PlotFigure.tsx';
import { STATUS_ICON } from '../components/stateIcons.ts';
import { useKeyedDraw } from '../components/useDrawIn.ts';
import { useCellFlash, useFilterKey } from '../components/useTableMotion.ts';
import { planMatrix } from '../lib/chartDraw.ts';
import { pressThen } from '../lib/motion.ts';
import { useRegisterExport } from '../export/registry.ts';
import { snapshotSvg } from '../export/snapshot.ts';
import { tableCsv } from '../export/tableCsv.ts';
import { useExportMeta } from '../export/useExportMeta.ts';
import ui from '../components/ui.module.css';
import { clip, dayToDate, fmtDate, fmtDateTime, fmtGain, fmtMin, fmtPct, fmtPts } from '../lib/format.ts';
import { FEW, TERMS } from '../lib/terms.ts';
import { localDay, moduleLabel, STUDY_MODULES, type ModuleId, type ModulesConfig, type ModuleState, type OverviewStats, type Session, type SessionStatus } from '../model/index.ts';
import {
  DAY_STATUS_ORDER, kpis as kpisOf, pairedModuleMeans, sessionMatrix, sessionsPerDayByStatus, weeklyKpis, type DayStatusRow, type Kpis,
  type MatrixCell, type PairedModuleRow,
} from '../model/visuals.ts';
import { statusWord } from '../model/statusOverride.ts';
import { useFilters, useGo, useLinkTo } from '../state/url.ts';
import { fifty, PCT_DOMAIN, pctFormat, pctTicks, Plot, plot, SMALL_N, TIP, tipKey } from './plot.ts';
import { rowAxis } from './rows.ts';
import { countAxis, maxOf } from './ticks.ts';
import styles from './charts.module.css';

const moduleName = (config: ModulesConfig, m: ModuleId): string => moduleLabel(config, m);

// ---- V1 ------------------------------------------------------------------------------------------------------------

interface Tile { id: string; label: string; def?: string; unit: string; value: (k: Kpis) => number | null; fmt: (v: number | null) => string; n: (k: Kpis) => number; to: string; extra?: Record<string, string> }

const TILES: Tile[] = [
  { id: 'sessions', label: 'Sessions', unit: 'sessions', value: (k) => k.sessions, fmt: (v) => (v ?? 0).toLocaleString(), n: (k) => k.sessions, to: '/sessions' },
  { id: 'completed', label: 'Completed', unit: 'sessions', value: (k) => k.completedPct, fmt: fmtPct, n: (k) => k.sessions, to: '/sessions', extra: { status: 'completed' } },
  { id: 'duration', label: 'Median session', unit: 'sessions', value: (k) => k.medianMin, fmt: (v) => (v === null ? '–' : `${v.toFixed(1)} min`), n: (k) => k.durationN, to: '/sessions' },
  // B6: pre and post over the same module visits (both a pre and a post score), so the two tiles share one n. The
  // learning gain is per module only (V4 labels, module pages): one gain across modules mixes different tests.
  { id: 'pre', label: 'Mean pre-test score', def: TERMS.paired.def, unit: 'module visits with pre + post', value: (k) => k.meanPrePct, fmt: fmtPct, n: (k) => k.pairedN, to: '/questions' },
  { id: 'post', label: 'Mean post-test score', def: TERMS.paired.def, unit: 'module visits with pre + post', value: (k) => k.meanPostPct, fmt: fmtPct, n: (k) => k.pairedN, to: '/questions' },
];

interface KpiCsvRow { tile: string; period: string; value: number | null; n: number; unit: string }
const KPI_CSV: Column<KpiCsvRow>[] = [
  { key: 'tile', label: 'Figure', value: (r) => r.tile },
  { key: 'period', label: 'Period (all or week)', value: (r) => r.period },
  { key: 'value', label: 'Value', value: (r) => r.value, num: true },
  { key: 'n', label: 'n', value: (r) => r.n, num: true },
  { key: 'unit', label: 'n counts', value: (r) => r.unit },
];

export function KpiStrip({ sessions, smallN }: { sessions: readonly Session[]; smallN: number }) {
  const total = useMemo(() => kpisOf(sessions), [sessions]);
  const weeks = useMemo(() => weeklyKpis(sessions, 8), [sessions]);
  const to = useLinkTo();
  const strip = useRef<HTMLDivElement>(null);
  const meta = useExportMeta();
  // In "Export all": the six tiles as an image, and each tile's total plus its 8 weekly values as rows.
  useRegisterExport('V1', () => ({
    title: 'Key figures', element: strip.current,
    image: () => snapshotSvg({ title: 'Key figures', lines: [meta.caption, `${meta.stamp} · sparklines: last 8 weeks`], parts: [strip.current] }),
    csv: () => tableCsv<KpiCsvRow>(KPI_CSV, TILES.flatMap((t) => [
      { tile: t.label, period: 'all', value: t.value(total), n: t.n(total), unit: t.unit },
      ...weeks.map((w) => ({ tile: t.label, period: w.week, value: t.value(w.kpis), n: t.n(w.kpis), unit: t.unit })),
    ])),
  }));
  return (
    <div ref={strip} className={ui.kpis} data-chart="V1">
      {TILES.map((t) => {
        const n = t.n(total);
        const small = n < smallN;
        return (
          <Link key={t.id} to={to(t.to, t.extra)} className={ui.kpi} title={[t.def, small ? FEW : null].filter(Boolean).join('\n') || undefined}>
            <div className={ui.kpiLabel}>{t.label}</div>
            <div className={`${ui.kpiValue} ${small ? ui.smallN : ''}`}>{t.fmt(t.value(total))}</div>
            <div className={ui.kpiFoot}>n = {n.toLocaleString()} {t.unit}{small ? ' (few)' : ''}</div>
            <Sparkline tile={t} weeks={weeks} smallN={smallN} />
          </Link>
        );
      })}
    </div>
  );
}

/** A weekly trend needs at least this many weeks with data; with fewer, a sparkline is one or two lonely dots. */
const MIN_TREND_WEEKS = 3;

function Sparkline({ tile, weeks, smallN }: { tile: Tile; weeks: { week: string; kpis: Kpis }[]; smallN: number }) {
  const rows = useMemo(() => weeks.map((w) => ({ week: w.week, v: tile.value(w.kpis), n: tile.n(w.kpis) })), [weeks, tile]);
  const render = useCallback((width: number) => {
    const pts = rows.filter((r) => r.v !== null);
    return plot({
      width, height: 36, margin: 4, marginLeft: 4, marginRight: 4, axis: null,
      x: { type: 'point', domain: rows.map((r) => r.week) },
      y: { insetTop: 2, insetBottom: 2, ...(tile.id === 'completed' || tile.id === 'pre' || tile.id === 'post' ? { domain: PCT_DOMAIN } : { zero: tile.id === 'sessions' }) },
      marks: [
        Plot.line(pts, { x: 'week', y: 'v', stroke: 'var(--seq-450)', strokeWidth: 1.5 }),
        Plot.dot(pts, { x: 'week', y: 'v', r: 2, fill: (d: { n: number }) => (d.n < smallN ? SMALL_N : 'var(--seq-450)') }),
        Plot.tip(rows, Plot.pointerX({
          x: 'week', y: (d: { v: number | null }) => d.v ?? 0, ...TIP,
          title: (d: { week: string; v: number | null; n: number }) => `${d.week}\n${tile.label}: ${tile.fmt(d.v)}\nn: ${d.n}${d.n < smallN ? ' (few)' : ''}`,
        })),
      ],
    });
  }, [rows, tile, smallN]);
  if (rows.filter((r) => r.n > 0 && r.v !== null).length < MIN_TREND_WEEKS) return null;
  return <div className={ui.kpiSpark}><PlotFigure draw="lines" render={render} label={`${tile.label} per week, last 8 weeks`} minWidth={100} /></div>;
}

// ---- V2 ------------------------------------------------------------------------------------------------------------

interface FunnelRow { module: ModuleId; name: string; started: number; completed: number; pct: number | null; label: string }

export function ModuleFunnel({ funnel, config, subtitle, smallN }: { funnel: OverviewStats['funnel']; config: ModulesConfig; subtitle: string; smallN: number }) {
  const go = useGo();
  const rows: FunnelRow[] = useMemo(() => funnel.map((f) => {
    const pct = f.started ? (100 * f.completed) / f.started : null;
    return { ...f, name: moduleName(config, f.module), pct, label: `${f.completed} / ${f.started} · ${fmtPct(pct)}` };
  }), [funnel, config]);
  const render = useCallback((width: number) => {
    const axis = rowAxis(width, { domain: rows.map((r) => r.name), step: 40, left: 190 });
    return plot({
      width, height: axis.height + 42, marginLeft: axis.marginLeft, marginRight: 120, marginBottom: axis.marginBottom,
      x: { label: 'sessions', grid: true, ...countAxis(maxOf(rows, (r) => r.started)) },
      y: axis.y,
      marks: [
        Plot.barX(rows, { y: 'name', x: 'started', fill: 'var(--seq-250)', rx2: 4 }),
        Plot.barX(rows, { y: 'name', x: 'completed', fill: (d: FunnelRow) => (d.started < smallN ? SMALL_N : 'var(--seq-600)'), rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(rows, { y: 'name', x: 'started', text: 'label', dx: 8, textAnchor: 'start', fill: 'var(--text)' }),
        Plot.tip(rows, Plot.pointerY({
          y: 'name', x: 'started', ...TIP,
          title: (d: FunnelRow) => `${d.name}\n${tipKey('var(--seq-250)')}started: ${d.started}\n${tipKey('var(--seq-600)')}completed: ${d.completed} (${fmtPct(d.pct)})${d.started < smallN ? `\n${FEW}` : ''}\nclick: module page`,
        })),
        ...axis.names,
      ],
    });
  }, [rows, smallN]);
  const columns: Column<FunnelRow>[] = [
    { key: 'module', label: 'Module', value: (r) => r.name },
    { key: 'started', label: 'Started', value: (r) => r.started, num: true },
    { key: 'completed', label: 'Completed', value: (r) => r.completed, num: true },
    { key: 'pct', label: 'Completion', value: (r) => r.pct, render: (r) => fmtPct(r.pct), num: true, small: (r) => r.started < smallN },
  ];
  return (
    <ChartCard
      id="V2" title="How far do people get?" subtitle={subtitle} n={rows[0]?.started ?? 0} nUnit="session"
      table={{ columns, rows, rowKey: (r) => r.module }}
      legend={<><Swatch color="var(--seq-250)" label="started" /><Swatch color="var(--seq-600)" label="completed" /></>}
    >
      <PlotFigure<FunnelRow> draw="barsX" render={render} label="Module funnel: sessions that started and completed each module" onPick={(d) => go(`/modules/${d.module}`)} />
    </ChartCard>
  );
}

// ---- V3 ------------------------------------------------------------------------------------------------------------

const STATUS_STYLE: Record<SessionStatus, { color: string; icon: LucideIcon; label: string }> = {
  completed: { color: 'var(--state-done-fill)', icon: STATUS_ICON.completed, label: 'completed' },
  stale: { color: 'var(--state-stale-fill)', icon: STATUS_ICON.stale, label: 'stale' },
  in_progress: { color: 'var(--state-progress-fill)', icon: STATUS_ICON.in_progress, label: 'in progress' },
  quit_early: { color: 'var(--state-left-fill)', icon: STATUS_ICON.quit_early, label: 'quit early' },
  unknown: { color: 'var(--neutral-fill)', icon: STATUS_ICON.unknown, label: 'unknown (no run row)' },
};

export function SessionsPerDay({ sessions, subtitle }: { sessions: readonly Session[]; subtitle: string }) {
  const [filters, setFilters] = useFilters();
  const rows = useMemo(() => sessionsPerDayByStatus(sessions), [sessions]);
  const days = useMemo(() => {
    if (rows.length === 0) return [];
    const first = dayToDate(rows[0].day).getTime(), last = dayToDate(rows[rows.length - 1].day).getTime();
    const out: string[] = [];
    // Every calendar day in range (≤ 400), so gaps in data collection are visible.
    for (let t = first, i = 0; t <= last + 3_600_000 && i < 400; t += 86_400_000, i++) out.push(localDay(t + 3_600_000));
    return [...new Set(out)];
  }, [rows]);
  const summary = useMemo(() => {
    const m = new Map<string, string>();
    for (const day of new Set(rows.map((r) => r.day))) {
      const rs = rows.filter((r) => r.day === day);
      m.set(day, `${fmtDate(dayToDate(day).getTime())} · ${rs[0].dayTotal} session${rs[0].dayTotal === 1 ? '' : 's'}\n`
        + rs.map((r) => `${tipKey(STATUS_STYLE[r.status].color)}${STATUS_STYLE[r.status].label}: ${r.n}${r.byHand ? ` (${r.byHand} set by hand)` : ''}`).join('\n'));
    }
    return m;
  }, [rows]);
  const present = DAY_STATUS_ORDER.filter((s) => rows.some((r) => r.status === s));
  const render = useCallback((width: number) => {
    const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(width / 90))));
    return plot({
      width, height: 240, marginLeft: 40, marginBottom: 30,
      x: { domain: days, label: null, tickFormat: (d: string, i: number) => (i % every ? '' : fmtDate(dayToDate(d).getTime())), tickSize: 0, padding: days.length > 60 ? 0.1 : 0.25 },
      y: { label: 'sessions', grid: true, ...countAxis(maxOf(rows, (r) => r.dayTotal)) },
      color: { domain: [...DAY_STATUS_ORDER], range: DAY_STATUS_ORDER.map((s) => STATUS_STYLE[s].color) },
      marks: [
        Plot.barY(rows, { x: 'day', y: 'n', fill: 'status', order: [...DAY_STATUS_ORDER], insetTop: 1, insetBottom: 1, ry2: days.length > 60 ? 0 : 2 }),
        Plot.ruleY([0], { stroke: 'var(--axis)' }),
        Plot.tip(rows, Plot.pointerX(Plot.stackY({
          x: 'day', y: 'n', z: 'status', order: [...DAY_STATUS_ORDER], ...TIP,
          title: (d: DayStatusRow) => `${summary.get(d.day) ?? ''}\nclick: show this day · shift-click: extend range`,
        }))),
      ],
    });
  }, [rows, days, summary]);
  const pickDay = (d: DayStatusRow, e: MouseEvent) => {
    // Click = that day; shift-click = range from the current start (or end) to that day.
    if (e.shiftKey && (filters.from || filters.to)) {
      const anchor = filters.from ?? filters.to ?? d.day;
      set(anchor < d.day ? anchor : d.day, anchor < d.day ? d.day : anchor);
    } else set(d.day, d.day);
  };
  const set = (from: string, to: string) => setFilters({ from, to });
  const columns: Column<DayStatusRow>[] = [
    { key: 'day', label: 'Day', value: (r) => r.day },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <span className={ui.withIcon}><Icon icon={STATUS_STYLE[r.status].icon} size={14} />{STATUS_STYLE[r.status].label}</span>, csv: (r) => STATUS_STYLE[r.status].label },
    { key: 'n', label: 'Sessions', value: (r) => r.n, num: true },
    { key: 'dayTotal', label: 'Day total', value: (r) => r.dayTotal, num: true },
  ];
  return (
    <ChartCard
      id="V3" wide title="When did data come in, and how did those sessions end?" subtitle={subtitle} n={sessions.length} nUnit="session"
      table={{ columns, rows, rowKey: (r) => `${r.day}|${r.status}` }}
      legend={present.map((s) => <Swatch key={s} title={s === 'stale' ? TERMS.stale.def : undefined} color={STATUS_STYLE[s].color} icon={STATUS_STYLE[s].icon} label={STATUS_STYLE[s].label} />)}
      controls={filters.from || filters.to ? <button type="button" className={styles.smallButton} onClick={() => setFilters({ from: undefined, to: undefined })}>Clear dates</button> : null}
    >
      <PlotFigure<DayStatusRow> draw="barsY" render={render} label="Sessions per day, stacked by final status" onPick={pickDay} />
      <p className={ui.note} data-export-skip>Click a day to filter every page to it; shift-click to extend the range.</p>
    </ChartCard>
  );
}

// ---- V4 ------------------------------------------------------------------------------------------------------------

/** "gain 0.42 · n 5": the module's learning gain and how many sessions it averages (pre = 100 % left out: tooltip, table). */
const gainLabel = (d: { meanGain: number | null; gainN: number }): string => `gain ${fmtGain(d.meanGain)} · n ${d.gainN}`;

type DumbbellRow = PairedModuleRow & { name: string };

export function PrePostByModule({ sessions, config, subtitle, smallN }: { sessions: readonly Session[]; config: ModulesConfig; subtitle: string; smallN: number }) {
  const go = useGo();
  const rows: DumbbellRow[] = useMemo(() => pairedModuleMeans(sessions).map((r) => ({ ...r, name: moduleName(config, r.module) })), [sessions, config]);
  const render = useCallback((width: number) => {
    const col = (phase: 'pre' | 'post') => (d: DumbbellRow) => (d.pairedN < smallN ? SMALL_N : `var(--phase-${phase})`);
    const ci = rows.flatMap((r) => (['pre', 'post'] as const).flatMap((p) => (r[p].lo !== null && r[p].hi !== null ? [{ name: r.name, p, lo: r[p].lo, hi: r[p].hi }] : [])));
    const axis = rowAxis(width, { domain: rows.map((r) => r.name), step: 44, left: 190 });
    return plot({
      width, height: axis.height + 56, marginLeft: axis.marginLeft, marginRight: 110, marginBottom: 44,
      // Axis title centred below the ticks, clear of the 100 % label.
      x: { domain: PCT_DOMAIN, ticks: pctTicks, tickFormat: pctFormat, grid: true, label: 'mean % correct (people with pre + post)', labelAnchor: 'center', labelArrow: 'none', labelOffset: 36 },
      y: axis.y,
      marks: [
        fifty('x'),
        Plot.ruleY(rows, { y: 'name', x1: (d: DumbbellRow) => d.pre.mean, x2: (d: DumbbellRow) => d.post.mean, stroke: 'var(--axis)', strokeWidth: 2, className: 'draw-connector' }),
        Plot.ruleY(ci.filter((d) => d.p === 'pre'), { y: 'name', x1: 'lo', x2: 'hi', dy: -8, stroke: 'var(--phase-pre)', strokeWidth: 1.5, className: 'draw-pre' }),
        Plot.ruleY(ci.filter((d) => d.p === 'post'), { y: 'name', x1: 'lo', x2: 'hi', dy: 8, stroke: 'var(--phase-post)', strokeWidth: 1.5, className: 'draw-post' }),
        Plot.dot(rows, { y: 'name', x: (d: DumbbellRow) => d.pre.mean, r: 6, fill: col('pre'), stroke: 'var(--surface)', strokeWidth: 2, className: 'draw-pre' }),
        Plot.dot(rows, { y: 'name', x: (d: DumbbellRow) => d.post.mean, r: 6, fill: col('post'), stroke: 'var(--surface)', strokeWidth: 2, className: 'draw-post' }),
        Plot.text(rows, { y: 'name', x: 100, dx: 10, textAnchor: 'start', text: (d: DumbbellRow) => fmtPts(d.deltaPts), fill: 'var(--text)', fontWeight: 600, dy: -7 }),
        // B6: the module's learning gain with its n under the Δ.
        Plot.text(rows, { y: 'name', x: 100, dx: 10, dy: 8, textAnchor: 'start', text: (d: DumbbellRow) => gainLabel(d), fill: 'var(--text-2)' }),
        Plot.tip(rows, Plot.pointerY({
          y: 'name', x: (d: DumbbellRow) => d.post.mean, ...TIP,
          title: (d: DumbbellRow) => `${d.name}\npeople with pre + post: ${d.pairedN}${d.pairedN < smallN ? ' (few)' : ''}\n`
            + `${tipKey('var(--phase-pre)')}pre: ${fmtPct(d.pre.mean)}${d.pre.lo !== null ? ` (likely range ${fmtPct(d.pre.lo)}–${fmtPct(d.pre.hi)})` : ''}\n`
            + `${tipKey('var(--phase-post)')}post: ${fmtPct(d.post.mean)}${d.post.lo !== null ? ` (likely range ${fmtPct(d.post.lo)}–${fmtPct(d.post.hi)})` : ''}\n`
            + `avg. improvement: ${fmtPts(d.deltaPts)}\nlearning gain: ${fmtGain(d.meanGain)} (n ${d.gainN})${d.gainLeftOut ? `\n${d.gainLeftOut} left out of the gain (100 % pre)` : ''}\nclick: per-session view`,
        })),
        ...axis.names,
      ],
    });
  }, [rows, smallN]);
  const columns: Column<DumbbellRow>[] = [
    { key: 'module', label: 'Module', value: (r) => r.name },
    { key: 'n', label: TERMS.paired.label, title: TERMS.paired.def, value: (r) => r.pairedN, num: true, small: (r) => r.pairedN < smallN },
    { key: 'pre', label: 'Mean pre', value: (r) => r.pre.mean, render: (r) => fmtPct(r.pre.mean), num: true },
    { key: 'post', label: 'Mean post', value: (r) => r.post.mean, render: (r) => fmtPct(r.post.mean), num: true },
    { key: 'delta', label: TERMS.improvement.label, title: TERMS.improvement.def, value: (r) => r.deltaPts, render: (r) => fmtPts(r.deltaPts), num: true },
    { key: 'gain', label: TERMS.gain.label, title: TERMS.gain.def, value: (r) => r.meanGain, render: (r) => fmtGain(r.meanGain), num: true, small: (r) => r.gainN < smallN },
    { key: 'gainN', label: 'Gain n', value: (r) => r.gainN, num: true },
    { key: 'gainLeftOut', label: 'Left out (100 % pre)', value: (r) => r.gainLeftOut, num: true },
  ];
  return (
    <ChartCard
      id="V4" title="Did people learn, module by module?" subtitle={`${subtitle} · sessions with both pre and post only`}
      n={rows.reduce((s, r) => s + r.pairedN, 0)} nUnit="module visit" table={{ columns, rows, rowKey: (r) => r.module }}
      legend={<><Swatch color="var(--phase-pre)" label="pre" /><Swatch color="var(--phase-post)" label="post" /><span title={TERMS.likelyRange.def}>{TERMS.likelyRange.label}</span></>}
    >
      <PlotFigure<DumbbellRow> draw="dumbbell" render={render} label="Mean pre and post score per module" onPick={(d) => go(`/modules/${d.module}`)} />
    </ChartCard>
  );
}

// ---- V6 ------------------------------------------------------------------------------------------------------------

const STATE_STYLE: Record<ModuleState, { icon: string; label: string; cls: string }> = {
  completed: { icon: '✓', label: 'completed', cls: styles.cellDone },
  in_progress: { icon: '●', label: 'in progress', cls: styles.cellProgress },
  moved_on: { icon: '→', label: 'moved on', cls: styles.cellMoved },
  left: { icon: '⏏', label: 'quit here', cls: styles.cellLeft },
  not_started: { icon: '', label: 'not started', cls: styles.cellEmpty },
};

/** `status` / `override`: the session's final status and, when set by hand, the override (the row's "manual" tag, B1). */
interface MatrixRow { runId: string; participantId: string; startedMs: number; cells: MatrixCell[]; status: SessionStatus; override?: Session['override'] }

const manualTag = (r: MatrixRow) => (r.override ? <OverrideMark mark={r.override} recorded={`${statusWord(r.override.statusOriginal)} (final: ${statusWord(r.status)})`} /> : null);

export function SessionMatrix({ sessions, subtitle }: { sessions: readonly Session[]; subtitle: string }) {
  const to = useLinkTo();
  const go = useGo();
  const { bind } = useHoverTip();
  const body = useRef<HTMLDivElement>(null);
  const filterKey = useFilterKey();
  const dev = useDevTrials();
  const rows: MatrixRow[] = useMemo(() => {
    const cells = sessionMatrix(sessions);
    const byId = new Map(sessions.map((s) => [s.runId, s]));
    const out: MatrixRow[] = [];
    for (let i = 0; i < cells.length; i += STUDY_MODULES.length) {
      const c = cells.slice(i, i + STUDY_MODULES.length);
      const s = byId.get(c[0].runId);
      out.push({ runId: c[0].runId, participantId: c[0].participantId, startedMs: c[0].startedMs, cells: c, status: s?.status ?? 'unknown', ...(s?.override ? { override: s.override } : {}) });
    }
    return out;
  }, [sessions]);
  // The cells draw in when the matrix scrolls into view and again on filter changes (lib/chartDraw.ts); a module
  // cell flashes when live data changes its state.
  useKeyedDraw(body, planMatrix);
  useCellFlash(body, () => new Map(rows.flatMap((r) => r.cells.map((c) => [`${r.runId}|${c.module}`, c.state] as [string, string]))), filterKey);
  const columns: Column<MatrixRow>[] = [
    { key: 'p', label: 'Participant', value: (r) => r.participantId, render: (r) => <><DevTrialMark reason={dev.reason(r.runId)} />{r.participantId}{manualTag(r)}</>, csv: (r) => r.participantId },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <>{statusWord(r.status)}{manualTag(r)}</>, csv: (r) => `${statusWord(r.status)}${r.override ? ' (manual)' : ''}` },
    { key: 'start', label: 'Start', value: (r) => r.startedMs, render: (r) => fmtDateTime(r.startedMs) },
    ...STUDY_MODULES.map((m, i): Column<MatrixRow> => ({
      key: m, label: m, value: (r) => r.cells[i].state, render: (r) => `${STATE_STYLE[r.cells[i].state].icon} ${STATE_STYLE[r.cells[i].state].label}`,
    })),
  ];
  return (
    <ChartCard
      id="V6" wide title="Who got where?" subtitle={`${subtitle} · newest first`} n={rows.length} nUnit="session"
      table={{ columns, rows, rowKey: (r) => r.runId, rowClassName: (r) => dev.rowClass(r.runId) }}
      legend={<>
        <Swatch color="var(--state-done-fill)" icon="✓" label="completed" /><Swatch color="var(--state-progress-fill)" icon="●" label="in progress" />
        <Swatch color="var(--neutral-fill)" icon="→" label="moved on (unfinished, went on)" />
        <Swatch color="var(--state-left-fill)" icon="⏏" label="quit here" /><span>empty = not started</span>
      </>}
    >
      <div className={styles.matrix} role="table" aria-label="Module state per session">
        <div className={styles.matrixHead} role="row">
          <span role="columnheader">Participant</span>
          {STUDY_MODULES.map((m) => <span key={m} role="columnheader" className={styles.matrixCol}>{m}</span>)}
        </div>
        <div ref={body} className={styles.matrixBody}>
          {rows.map((r) => (
            <div
              key={r.runId} data-row={r.runId} className={`${styles.matrixRow} ${dev.reason(r.runId) !== null ? styles.matrixDev : ''}`} role="row"
              onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) pressThen(e.currentTarget, () => go(`/sessions/${r.runId}`)); }}
            >
              <Link role="rowheader" to={to(`/sessions/${r.runId}`)} className={styles.matrixLabel} title={`${r.participantId} · ${fmtDateTime(r.startedMs)}`}>
                <DevTrialMark reason={dev.reason(r.runId)} />{clip(r.participantId, 18)} <span className={ui.meta}>{fmtDate(r.startedMs)}</span>{manualTag(r)}
              </Link>
              {r.cells.map((c) => {
                const st = STATE_STYLE[c.state];
                const text = `${c.participantId} · ${c.module}\nstate: ${st.label}`
                  + (c.activeMin !== null ? `\nactive: ${fmtMin(c.activeMin)}` : '')
                  + (c.prePct !== null || c.postPct !== null ? `\npre: ${fmtPct(c.prePct)}\npost: ${fmtPct(c.postPct)}` : '');
                return (
                  <span key={c.module} role="cell" tabIndex={0} aria-label={text} data-cell={`${r.runId}|${c.module}`} className={`${styles.cell} ${st.cls}`} {...bind(text)}>
                    <span aria-hidden="true">{st.icon}</span>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </ChartCard>
  );
}
