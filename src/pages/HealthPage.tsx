// `/health` (PLAN.md §5, §5a.7 V25): warnings by code, the warning list, stale and orphan sessions, data size, last update.
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { bandPadding, Plot, plot, TIP } from '../charts/plot.ts';
import { ChartCard, Swatch } from '../components/ChartCard.tsx';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { PlotFigure } from '../components/PlotFigure.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { decisionLabel, reasonsText } from '../model/studyFilter.ts';
import ui from '../components/ui.module.css';
import { useData } from '../data/useData.ts';
import { fmtBytes, fmtDateTime, fmtSecAsMin } from '../lib/format.ts';
import type { DataWarning, Session } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';

const MEANING: Record<string, string> = {
  W_BAD_ROOT: 'the virle node is not an object',
  W_BAD_GROUP: 'a group node is not an object',
  W_BAD_ROW: 'scene row missing runId / module / scene / startedAtMs (dropped)',
  W_BAD_RUN: 'run row unusable (dropped)',
  W_BAD_RECORD: 'an answers/ or tasks/ entry is not an object (dropped)',
  W_UNKNOWN_MODULE: 'module is not M0–M4 / unlisted (shown under unlisted)',
  W_UNKNOWN_SCENE: 'scene not in its module’s list in modules.json',
  W_ORPHAN_ROW: 'scene rows whose run has no runs/<runId> row',
  W_UNPAIRED_QUESTION: 'a pre/post question with no partner',
};

interface CodeRow { code: string; n: number }

export function HealthPage() {
  const a = useAnalysis();
  const data = useData();
  const to = useLinkTo();
  const { warnings, sessions } = a.dataset;
  const counts: CodeRow[] = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of warnings) m.set(w.code, (m.get(w.code) ?? 0) + 1);
    return [...m].map(([code, n]) => ({ code, n })).sort((x, y) => y.n - x.n || x.code.localeCompare(y.code));
  }, [warnings]);
  // The source hands over parsed JSON, not bytes; the normalized data re-serialized is a close stand-in.
  const size = useMemo(() => new Blob([JSON.stringify(sessions)]).size, [sessions]);
  const stale = sessions.filter((s) => s.status === 'stale');
  const orphans = sessions.filter((s) => s.orphan);
  // Dev trials grouped by the full set of rules they failed, so each session is listed once.
  const devGroups = useMemo(() => {
    const m = new Map<string, Session[]>();
    for (const s of sessions) {
      const d = a.study(s.runId);
      if (d.included) continue;
      const k = reasonsText(d, a.config.studyFilter);
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]));
  }, [sessions, a]);

  const render = useCallback((width: number) => plot({
    width, height: counts.length * 32 + 34, marginLeft: 190, marginRight: 60,
    x: { label: 'warnings', grid: true, nice: true, tickFormat: (d: number) => (Number.isInteger(d) ? String(d) : '') },
    y: { domain: counts.map((c) => c.code), label: null, padding: bandPadding(32) },
    marks: [
      // Warning counts are absolute, not estimates: no small-n greying here.
      Plot.barX(counts, { y: 'code', x: 'n', fill: 'var(--warning)', rx2: 4 }),
      Plot.ruleX([0], { stroke: 'var(--axis)' }),
      Plot.text(counts, { y: 'code', x: 'n', text: (d: CodeRow) => `⏱ ${d.n}`, dx: 6, textAnchor: 'start', fill: 'var(--text)' }),
      Plot.tip(counts, Plot.pointerY({ y: 'code', x: 'n', ...TIP, title: (d: CodeRow) => `${d.code}\n${MEANING[d.code] ?? ''}\nn = ${d.n}` })),
    ],
  }), [counts]);

  const wCols: Column<DataWarning>[] = [
    { key: 'code', label: 'Code', value: (w) => w.code, render: (w) => <span className={ui.mono}>{w.code}</span> },
    { key: 'path', label: 'Path', value: (w) => w.path, render: (w) => <span className={ui.mono}>{w.path}</span> },
    { key: 'detail', label: 'Detail', value: (w) => w.detail },
  ];
  const sCols: Column<Session>[] = [
    { key: 'p', label: 'Participant', value: (s) => s.participantId, render: (s) => <Link to={to(`/sessions/${s.runId}`)} className={ui.textLink}>{s.participantId}</Link> },
    { key: 'run', label: 'Run', value: (s) => s.runId, render: (s) => <span className={ui.mono}>{s.runId}</span> },
    { key: 'start', label: 'Start', value: (s) => s.startedMs, render: (s) => fmtDateTime(s.startedMs) },
    { key: 'dur', label: 'Duration', value: (s) => s.durationSec, render: (s) => fmtSecAsMin(s.durationSec), num: true },
    { key: 'status', label: 'Status', value: (s) => s.status, render: (s) => <StatusBadge status={s.status} endReason={s.endReason} /> },
    { key: 'env', label: 'Env', value: (s) => s.environment },
    { key: 'last', label: 'Last scene', value: (s) => s.lastScene },
  ];
  const stat = (label: string, value: string) => <div className={ui.stat}><div className={ui.statLabel}>{label}</div><div className={ui.statValue}>{value}</div></div>;

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Health</h1>
        <span className={ui.meta}>All data, before filters · {data.source}</span>
      </div>
      <div className={ui.stats}>
        {stat('Sessions', sessions.length.toLocaleString())}
        {stat('Study sessions', a.studyCount.toLocaleString())}
        {stat('Dev trials', a.devCount.toLocaleString())}
        {stat('Scene visits', sessions.reduce((t, s) => t + s.sceneVisits.length, 0).toLocaleString())}
        {stat('Warnings', warnings.length.toLocaleString())}
        {stat('Stale sessions', String(stale.length))}
        {stat('Orphan sessions', String(orphans.length))}
        {stat('Data size (≈, normalized)', fmtBytes(size))}
        {stat('Last update', fmtDateTime(data.live?.lastUpdateMs ?? a.dataset.loadedAtMs))}
      </div>
      <div className={ui.grid}>
        <ChartCard id="V25" title="What data-quality problems are there?" subtitle="warnings by code, all data" n={warnings.length}
          table={{ columns: [{ key: 'code', label: 'Code', value: (r: CodeRow) => r.code }, { key: 'm', label: 'Meaning', value: (r: CodeRow) => MEANING[r.code] ?? '' }, { key: 'n', label: 'n', value: (r: CodeRow) => r.n, num: true }], rows: counts, rowKey: (r) => r.code }}
          legend={<Swatch color="var(--warning)" icon="⏱" label="warnings" />}>
          <PlotFigure<CodeRow> render={render} label="Data warnings by code" />
        </ChartCard>
      </div>
      <h2 className={ui.sectionTitle}>Dev trials (hidden unless “Show dev trials” is on)</h2>
      {a.config.studyFilter ? (
        <p className={ui.note}>
          Study data = {a.config.studyFilter.environments.join(' / ') || 'any environment'}
          {a.config.studyFilter.startedOnOrAfter ? `, started on or after ${a.config.studyFilter.startedOnOrAfter}` : ''}
          {a.config.studyFilter.minParticipantNumber !== null ? `, participant User${a.config.studyFilter.minParticipantNumber} or above` : ''}
          {' '}(modules.json studyFilter). {a.devCount} of {sessions.length} sessions are dev trials.
        </p>
      ) : <p className={ui.note}>No studyFilter in modules.json: every session is study data.</p>}
      {devGroups.map(([why, list]) => (
        <details key={why} className={ui.card} style={{ marginBottom: 8 }}>
          <summary><strong>{decisionLabel(a.study(list[0].runId))}: {why}</strong> <span className={ui.meta}>· {list.length} session{list.length === 1 ? '' : 's'}</span></summary>
          <DataTable columns={sCols} rows={list} rowKey={(s) => s.runId} caption={`Dev trials: ${why}`} />
        </details>
      ))}
      <h2 className={ui.sectionTitle}>Warnings</h2>
      <DataTable columns={wCols} rows={warnings} rowKey={(w, i) => `${w.code}|${w.path}|${i}`} maxHeight={480} caption="Warnings" />
      <h2 className={ui.sectionTitle}><span aria-hidden="true">⏱</span> Stale sessions (in progress, no activity for {a.config.staleAfterHours} h)</h2>
      <DataTable columns={sCols} rows={stale} rowKey={(s) => s.runId} caption="Stale sessions" />
      <h2 className={ui.sectionTitle}>Orphan sessions (scene rows without a run row)</h2>
      <DataTable columns={sCols} rows={orphans} rowKey={(s) => s.runId} caption="Orphan sessions" />
      <p className={ui.note}>Data size is the normalized data re-serialized; the raw download is somewhat larger. Plan §6.3: consider the incremental cache when it passes 5 MB.</p>
    </main>
  );
}
