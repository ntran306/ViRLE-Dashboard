// "Data checks" strip on the Overview (was the /health page, PLAN.md §5, §5a.7 V25): dev trials grouped by reason,
// warnings by code, the warning list, stale and orphan sessions, statuses set by hand (status overrides), data size
// and last update. All data, before filters; statuses are the ones in effect (overrides applied).
// Collapsed by default; `?checks=1` opens it (the old /health route redirects there). The body (tables, V25, data
// size) is built only while open, so the strip costs the Overview's first paint nothing but four counts.
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { Plot, plot, TIP } from '../charts/plot.ts';
import { rowAxis } from '../charts/rows.ts';
import { countAxis, maxOf } from '../charts/ticks.ts';
import { useData } from '../data/useData.ts';
import { fmtBytes, fmtDateTime, fmtSecAsMin } from '../lib/format.ts';
import { TERMS } from '../lib/terms.ts';
import type { DataWarning, Session } from '../model/index.ts';
import { STUDY_MODULES } from '../model/types.ts';
import { overriddenSessions, statusWord } from '../model/statusOverride.ts';
import { decisionLabel, reasonsText } from '../model/studyFilter.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo, useParam } from '../state/url.ts';
import { ChartCard, Swatch } from './ChartCard.tsx';
import { DataTable, type Column } from './DataTable.tsx';
import { DevTrialMark } from './DevTrialMark.tsx';
import { useDevTrials } from './devTrials.ts';
import { Icon } from './Icon.tsx';
import { PlotFigure } from './PlotFigure.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { TutorChecks } from '../tutor/TutorChecks.tsx';
import ui from './ui.module.css';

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
  W_STATUS_MISMATCH: 'the headset’s run status disagrees with the module states (completed but not every module is, or quit early but every module is)',
  W_MISSING_ROW: 'a scene row the run lists, or the seq numbering implies, is not in the data',
};

/** The B4 activity window in words: "30 min", "6 h". */
const windowText = (hours: number): string => (hours < 1 ? `${Math.round(hours * 60)} min` : `${hours} h`);

interface CodeRow { code: string; n: number }

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function DataChecks() {
  const a = useAnalysis();
  const [checks, setChecks] = useParam('checks');
  const open = checks === '1';
  const { warnings } = a.dataset;
  const sessions = a.allSessions;
  const stale = sessions.filter((s) => s.status === 'stale').length;
  const orphans = sessions.filter((s) => s.orphan).length;
  const clean = warnings.length + stale + orphans === 0;
  const overridden = overriddenSessions(sessions).length;
  const summary = [
    plural(warnings.length, 'warning'), plural(stale, 'stale session'), `${orphans.toLocaleString()} without a run row`, plural(a.devCount, 'dev trial'),
    ...(overridden ? [`Overridden statuses: ${overridden.toLocaleString()}`] : []),
  ].join(' · ');
  return (
    // Open state lives in the URL and React renders the body in the same commit, so the height transition has content.
    <details className={ui.strip} open={open}>
      <summary onClick={(e) => { e.preventDefault(); setChecks(open ? null : '1'); }}>
        <span className={ui.stripTitle}>Is the data clean?</span>
        {/* The counts' status: TriangleAlert when anything needs a look (warnings, stale or orphan sessions). */}
        <span className={`${ui.meta} ${ui.withIcon}`}>
          <span style={{ display: 'inline-flex', color: clean ? 'var(--good)' : 'var(--warning)' }}><Icon icon={clean ? ShieldCheck : TriangleAlert} size={14} /></span>
          {summary}
        </span>
      </summary>
      {open ? <ChecksBody /> : null}
    </details>
  );
}

function ChecksBody() {
  const a = useAnalysis();
  const dev = useDevTrials();
  const devRow = (s: Session) => dev.rowClass(s.runId);
  const data = useData();
  const to = useLinkTo();
  const { warnings } = a.dataset;
  const sessions = a.allSessions;
  const overridden = useMemo(() => overriddenSessions(sessions), [sessions]);
  const counts: CodeRow[] = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of warnings) m.set(w.code, (m.get(w.code) ?? 0) + 1);
    return [...m].map(([code, n]) => ({ code, n })).sort((x, y) => y.n - x.n || x.code.localeCompare(y.code));
  }, [warnings]);
  // The source hands over parsed JSON, not bytes; the normalized data re-serialized is a close stand-in.
  const size = useMemo(() => new Blob([JSON.stringify(sessions)]).size, [sessions]);
  const stale = sessions.filter((s) => s.status === 'stale');
  const orphans = sessions.filter((s) => s.orphan);
  // B4: runs whose headset status disagrees with the module states (one W_STATUS_MISMATCH each).
  const mismatched = useMemo(() => {
    const ids = new Set(warnings.filter((w) => w.code === 'W_STATUS_MISMATCH').map((w) => w.path.replace(/^runs\//, '')));
    return sessions.filter((s) => ids.has(s.runId));
  }, [warnings, sessions]);
  // C2: sessions with scene rows missing, with the count.
  const missing = useMemo(() => sessions.filter((s) => s.missingRows > 0), [sessions]);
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

  const render = useCallback((width: number) => {
    const axis = rowAxis(width, { domain: counts.map((c) => c.code), step: 32, left: 190 });
    return plot({
      width, height: axis.height + 46, marginLeft: axis.marginLeft, marginRight: 60, marginBottom: axis.marginBottom,
      x: { label: 'warnings', grid: true, ...countAxis(maxOf(counts, (c) => c.n)) },
      y: axis.y,
      marks: [
        // Warning counts are absolute, not estimates: no small-n greying here.
        Plot.barX(counts, { y: 'code', x: 'n', fill: 'var(--warning)', rx2: 4 }),
        Plot.ruleX([0], { stroke: 'var(--axis)' }),
        Plot.text(counts, { y: 'code', x: 'n', text: (d: CodeRow) => `⏱ ${d.n}`, dx: 6, textAnchor: 'start', fill: 'var(--text)' }),
        Plot.tip(counts, Plot.pointerY({ y: 'code', x: 'n', ...TIP, title: (d: CodeRow) => `${d.code}\n${MEANING[d.code] ?? ''}\nwarnings: ${d.n}` })),
        ...axis.names,
      ],
    });
  }, [counts]);

  const wCols: Column<DataWarning>[] = [
    { key: 'code', label: 'Code', value: (w) => w.code, render: (w) => <span className={ui.mono}>{w.code}</span> },
    { key: 'path', label: 'Path', value: (w) => w.path, render: (w) => <span className={ui.mono}>{w.path}</span> },
    { key: 'detail', label: 'Detail', value: (w) => w.detail },
  ];
  const sCols: Column<Session>[] = [
    { key: 'p', label: 'Participant', value: (s) => s.participantId, render: (s) => <><DevTrialMark reason={dev.reason(s.runId)} /><Link to={to(`/sessions/${s.runId}`)} className={ui.textLink}>{s.participantId}</Link></> },
    { key: 'run', label: 'Run', value: (s) => s.runId, render: (s) => <span className={ui.mono}>{s.runId}</span> },
    { key: 'start', label: 'Start', value: (s) => s.startedMs, render: (s) => fmtDateTime(s.startedMs) },
    { key: 'dur', label: 'Duration', value: (s) => s.durationSec, render: (s) => fmtSecAsMin(s.durationSec), num: true },
    { key: 'status', label: 'Status', value: (s) => s.status, render: (s) => <StatusBadge status={s.status} endReason={s.endReason} override={s.override} /> },
    { key: 'env', label: 'Env', value: (s) => s.environment },
    { key: 'last', label: 'Last scene', value: (s) => s.lastScene },
  ];
  const mCols: Column<Session>[] = [
    sCols[0], sCols[1],
    { key: 'recorded', label: 'Recorded by headset', value: (s) => (s.recordedStatus ? statusWord(s.recordedStatus) : '') },
    { key: 'status', label: 'Status in effect', value: (s) => s.status, render: (s) => <StatusBadge status={s.status} override={s.override} recorded={s.recordedStatus} /> },
    { key: 'modules', label: 'Modules complete', value: (s) => STUDY_MODULES.filter((m) => s.modules[m]?.state === 'completed').join(', ') || 'none' },
  ];
  const rCols: Column<Session>[] = [
    sCols[0], sCols[1], sCols[2],
    { key: 'missing', label: 'Missing scene rows', value: (s) => s.missingRows, num: true },
    { key: 'visits', label: 'Scene rows', value: (s) => s.sceneVisits.length, num: true },
  ];
  const oCols: Column<Session>[] = [
    sCols[0], sCols[1],
    { key: 'status', label: 'Status in effect', value: (s) => s.status, render: (s) => <StatusBadge status={s.status} override={s.override} /> },
    { key: 'recorded', label: 'Recorded as', value: (s) => statusWord(s.override?.statusOriginal ?? s.status) },
    { key: 'by', label: 'Set by', value: (s) => s.override?.by ?? '' },
    { key: 'at', label: 'On', value: (s) => s.override?.atMs, render: (s) => fmtDateTime(s.override?.atMs) },
    { key: 'note', label: 'Note', value: (s) => s.override?.note ?? '' },
  ];
  const rule = a.config.studyFilter;

  return (
      <div className={ui.stripBody}>
        <p className={ui.note}>
          All data, before filters · {data.source} · {plural(sessions.length, 'session')}, {plural(sessions.reduce((t, s) => t + s.sceneVisits.length, 0), 'scene visit')}
          {' '}· data size ≈ {fmtBytes(size)} (normalized; the raw download is somewhat larger) · last update {fmtDateTime(data.live?.lastUpdateMs ?? a.dataset.loadedAtMs)}
        </p>

        <h3 className={ui.subTitle}>Dev trials ({a.devCount}), hidden unless “Show dev trials” is on</h3>
        <p className={ui.note}>
          {rule ? (
            <>
              Study data = {rule.environments.join(' / ') || 'any environment'}
              {rule.startedOnOrAfter ? `, started on or after ${rule.startedOnOrAfter}` : ''}
              {rule.minParticipantNumber !== null ? `, participant User${rule.minParticipantNumber} or above` : ''} (modules.json studyFilter).
            </>
          ) : 'No studyFilter in modules.json: every session is study data.'}
        </p>
        {devGroups.map(([why, list]) => (
          <div key={why} className={ui.group}>
            <h4 className={ui.groupTitle}>{decisionLabel(a.study(list[0].runId), false)}: {why} <span className={ui.meta}>· {plural(list.length, 'session')}</span></h4>
            <DataTable columns={sCols} rows={list} rowKey={(s) => s.runId} rowClassName={devRow} caption={`Dev trials: ${why}`} maxHeight={320} download={{ id: `dev-trials-${why}`, title: `Dev trials: ${why}` }} />
          </div>
        ))}

        <div className={ui.grid}>
          <ChartCard id="V25" title="What data-quality problems are there?" subtitle="warnings by code, all data" n={warnings.length} nUnit="warning"
            table={{ columns: [{ key: 'code', label: 'Code', value: (r: CodeRow) => r.code }, { key: 'm', label: 'Meaning', value: (r: CodeRow) => MEANING[r.code] ?? '' }, { key: 'n', label: 'n', value: (r: CodeRow) => r.n, num: true }], rows: counts, rowKey: (r) => r.code }}
            legend={<Swatch color="var(--warning)" icon="⏱" label="warnings" />}>
            <PlotFigure<CodeRow> render={render} label="Data warnings by code" />
          </ChartCard>
        </div>
        {warnings.length ? (
          <>
            <h3 className={ui.subTitle}>Warnings</h3>
            <DataTable columns={wCols} rows={warnings} rowKey={(w, i) => `${w.code}|${w.path}|${i}`} maxHeight={320} caption="Warnings" download={{ id: 'warnings', title: 'Warnings' }} empty="No warnings in the data." />
          </>
        ) : null}
        <h3 className={ui.subTitle}>Status mismatches: {mismatched.length}</h3>
        <p className={ui.note}>The headset’s run status disagrees with the modules: it says completed but not every module M0–M4 is, or it says quit early but every module is. The dashboard counts the status from the modules (W_STATUS_MISMATCH).</p>
        <DataTable columns={mCols} rows={mismatched} rowKey={(s) => s.runId} rowClassName={devRow} caption="Status mismatches" download={{ id: 'status-mismatches', title: 'Status mismatches' }} empty="Every headset status agrees with the modules." />
        <h3 className={ui.subTitle}>Missing scene rows: {missing.reduce((t, s) => t + s.missingRows, 0)} in {plural(missing.length, 'session')}</h3>
        <p className={ui.note}>Scene rows the run lists under runs/&lt;id&gt;/scenes but that are not in the data, or gaps in the scene seq numbers (W_MISSING_ROW). Untracked scenes never write a row and are not counted.</p>
        <DataTable columns={rCols} rows={missing} rowKey={(s) => s.runId} rowClassName={devRow} caption="Missing scene rows" download={{ id: 'missing-rows', title: 'Missing scene rows' }} empty="No scene rows are missing." />
        <h3 className={ui.subTitle}>Stale sessions (the headset says in progress, no activity for {windowText(a.config.staleAfterHours)})</h3>
        <DataTable columns={sCols} rows={stale} rowKey={(s) => s.runId} rowClassName={devRow} caption="Stale sessions" download={{ id: 'stale', title: 'Stale sessions' }} empty="No stale sessions in the data." />
        <h3 className={ui.subTitle}>Overridden statuses: {overridden.length}</h3>
        <p className={ui.note}>Sessions whose overall status was set by hand (Set status on the session page). Every count and export uses the status set by hand; the CSVs keep the recorded one too. Module data is never set by hand.</p>
        <DataTable columns={oCols} rows={overridden} rowKey={(s) => s.runId} rowClassName={devRow} caption="Overridden statuses" download={{ id: 'overridden-statuses', title: 'Overridden statuses' }} empty="No status was set by hand." />
        <h3 className={ui.subTitle}>Sessions without a run row: {orphans.length}</h3>
        <p className={ui.note}>{TERMS.noRunRow.def}</p>
        <DataTable columns={sCols} rows={orphans} rowKey={(s) => s.runId} rowClassName={devRow} caption="Sessions without a run row" download={{ id: 'orphans', title: 'Sessions without a run row' }} empty="Every session has its run row." />
        <TutorChecks />
        <p className={ui.note}>Consider the incremental cache when the data passes 5 MB.</p>
      </div>
  );
}
