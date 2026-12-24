// `/sessions` (PLAN.md §5): newest first, sortable, global filters + an optional click-through subset.
import { X } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useFlowCounts } from '../charts/useFlowCounts.ts';
import { DataTable, type Column } from '../components/DataTable.tsx';
import { DevTrialMark } from '../components/DevTrialMark.tsx';
import { useDevTrials } from '../components/devTrials.ts';
import { ExportMenu } from '../components/ExportMenu.tsx';
import { Icon } from '../components/Icon.tsx';
import { ModuleChip } from '../components/ModuleChip.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { StudyBadge } from '../components/StudyBadge.tsx';
import { decisionLabel, reasonsText } from '../model/studyFilter.ts';
import { endReason } from '../model/endReason.ts';
import ui from '../components/ui.module.css';
import { fmtDateTime, fmtSecAsMin } from '../lib/format.ts';
import { STUDY_MODULES, type Session } from '../model/index.ts';
import { flowBox } from '../model/flow.ts';
import { findStep } from '../model/choices.ts';
import { findPath } from '../model/paths.ts';
import { choicesText, pathOf } from '../model/sessionPath.ts';
import { applySubset, describeSubset, isEmptySubset, parseSubset, SUBSET_KEYS } from '../model/subset.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters, useGo, useLinkTo } from '../state/url.ts';
import { useSurveyColumns } from '../surveys/useSurveyColumns.ts';
import { LabelCell } from '../labels/LabelCell.tsx';
import { useLabels } from '../labels/LabelsContext.ts';
import { sessionLabelChips, type LabelChip } from '../model/labels.ts';

const replayed = (s: Session) => s.sceneVisits.filter((v) => v.sceneAttempt > 1);
/** "3 (M1, M3)": repeat visits and the modules they were in. */
const replaysText = (s: Session): string => {
  const v = replayed(s);
  return v.length ? `${v.length} (${[...new Set(v.map((x) => x.module))].sort().join(', ')})` : '0';
};
const STATE_RANK = { not_started: 0, left: 1, moved_on: 2, in_progress: 3, completed: 4 } as const;

export function SessionsPage() {
  const a = useAnalysis();
  const go = useGo();
  const to = useLinkTo();
  const [params, setParams] = useSearchParams();
  const subset = useMemo(() => parseSubset(params), [params]);
  // `?flow=<box>` (V26 click-through): only the runs behind that flow-chart box.
  const flowKey = params.get('flow');
  const flow = useFlowCounts(a);
  const box = flowKey ? flowBox(flow, flowKey) : undefined;
  // `?path=<key>` (V27 click-through): only the runs that made that step.
  const pathParam = params.get('path');
  const step = useMemo(() => (pathParam ? findPath(a.sessions, a.config, pathParam) : undefined), [pathParam, a.sessions, a.config]);
  // `?step=<key>` (V29 click-through): only the runs that opened that step or option.
  const stepParam = params.get('step');
  const chosen = useMemo(() => (stepParam ? findStep(a.sessions, a.config, stepParam) : undefined), [stepParam, a.sessions, a.config]);
  const rows = useMemo(() => {
    if ((pathParam && !step) || (stepParam && !chosen)) return [];
    let sub = applySubset(a.sessions, subset);
    for (const ids of [box?.runIds, step?.runIds, chosen?.runIds]) if (ids) { const keep = new Set(ids); sub = sub.filter((s) => keep.has(s.runId)); }
    return sub;
  }, [a.sessions, subset, box, step, pathParam, chosen, stepParam]);
  const dev = useDevTrials();
  const survey = useSurveyColumns();
  // Custom labels (PLAN §14): one column, only while labels can be read.
  const lab = useLabels();
  const chipMap = useMemo(() => new Map<string, LabelChip[]>(lab.visible ? rows.map((s) => [s.runId, sessionLabelChips(s.runId, lab.data)]) : []), [rows, lab.data, lab.visible]);
  const chipsOf = (s: Session): LabelChip[] => chipMap.get(s.runId) ?? [];
  const labelColumn: Column<Session>[] = lab.visible ? [{
    key: 'labels', label: 'Labels', title: 'Custom labels on the session (sorts by how many); hover for the full list',
    value: (s) => chipsOf(s).length || null, render: (s) => <LabelCell chips={chipsOf(s)} />,
    csv: (s) => chipsOf(s).map((c) => c.name).join('; '),
  }] : [];

  const columns: Column<Session>[] = [
    { key: 'participant', label: 'Participant', value: (s) => s.participantId, render: (s) => <><DevTrialMark reason={dev.reason(s.runId)} /><Link to={to(`/sessions/${s.runId}`)} className={ui.textLink}>{s.participantId}</Link></> },
    { key: 'start', label: 'Start (local)', value: (s) => s.startedMs, render: (s) => <span className="tabular" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(s.startedMs)}</span> },
    { key: 'duration', label: 'Duration', value: (s) => s.durationSec, render: (s) => fmtSecAsMin(s.durationSec), num: true },
    { key: 'status', label: 'Status', value: (s) => s.status, render: (s) => <StatusBadge status={s.status} endReason={s.endReason} override={s.override} recorded={s.recordedStatus} /> },
    ...labelColumn,
    ...STUDY_MODULES.map((m): Column<Session> => ({
      key: m, label: m, value: (s) => STATE_RANK[s.modules[m]?.state ?? 'not_started'],
      render: (s) => <ModuleChip module={m} state={s.modules[m]?.state ?? 'not_started'} iconOnly />,
    })),
    { key: 'choices', label: 'Choices', title: 'What they played where the app lets them choose: the M1 trade, the M3 task and the M4 scenario. M2 has no choice, nor had M4 in the older app version.', value: (s) => choicesText(pathOf(s, a.config)), render: (s) => <span className={ui.nowrap}>{choicesText(pathOf(s, a.config))}</span> },
    { key: 'end', label: 'End reason', title: 'How the session ended: the headset’s end reason, else still running / no end recorded', value: (s) => endReason(s, a.dataset.loadedAtMs).label, render: (s) => <span style={{ whiteSpace: 'nowrap' }}>{endReason(s, a.dataset.loadedAtMs).label}</span> },
    { key: 'build', label: 'App build', title: 'The app build the run recorded; runs without one are the first iteration, 1.0', value: (s) => s.build },
    { key: 'visits', label: 'Scene visits', value: (s) => s.sceneVisits.length, num: true },
    { key: 'replays', label: 'Replays', title: 'Visits to a scene they had already opened, and the modules those were in', value: (s) => replayed(s).length, render: replaysText, num: true },
    // Env only when the shown rows differ (in the study view every session is a headset session).
    ...(new Set(rows.map((s) => s.environment)).size > 1 ? [{ key: 'env', label: 'Env', value: (s: Session) => s.environment }] : []),
    ...survey.columns,
    // Run id: muted, monospace, last: for looking a session up, not for reading.
    { key: 'run', label: 'Run id', value: (s) => s.runId, render: (s) => <span className={ui.mono}>{s.runId}{s.orphan ? ' (no run row)' : ''}</span> },
  ];
  if (a.filters.dev) {
    columns.splice(4, 0, {
      key: 'data', label: 'Data', value: (s) => `${decisionLabel(a.study(s.runId))} ${reasonsText(a.study(s.runId), a.config.studyFilter)}`,
      render: (s) => (a.study(s.runId).included ? 'Study' : <StudyBadge decision={a.study(s.runId)} config={a.config.studyFilter} withReasons={false} />),
    });
  }

  const clearSubset = () => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const k of SUBSET_KEYS) next.delete(k);
    next.delete('flow');
    next.delete('path');
    next.delete('step');
    return next;
  }, { replace: true });

  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>Who took part, and how far did they get?</h1>
        <span className={ui.meta}>{describeFilters(a.filters)} · {rows.length} shown · click a row to open it</span>
        {survey.picker}
        <ExportMenu />
      </div>
      {!isEmptySubset(subset) || box || pathParam || stepParam ? (
        <div className={ui.chipRow}>
          <span className={ui.filterChip}>
            Only sessions: {[box ? `flow chart · ${box.label}` : '', pathParam ? `path · ${step?.label ?? 'no session made this step'}` : '', stepParam ? chosen?.label ?? 'no session opened this step' : '', describeSubset(subset)].filter(Boolean).join(' · ')}
            <button type="button" onClick={clearSubset} aria-label="Show all sessions" title="Show all sessions"><Icon icon={X} size={14} /></button>
          </span>
        </div>
      ) : null}
      <DataTable
        columns={columns} rows={rows} rowKey={(s) => s.runId} initialSort={{ key: 'start', dir: -1 }}
        onRowClick={(s) => go(`/sessions/${s.runId}`)} rowClassName={(s) => dev.rowClass(s.runId)} caption="Sessions"
        download={{ id: 'sessions', title: 'Sessions' }}
      />
    </main>
  );
}
