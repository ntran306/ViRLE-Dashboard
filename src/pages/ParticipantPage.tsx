// `/participants/:participantId` (B8, PLAN §15 #6, §15.3 #3): every session of one person, from the participant index
// virleParticipants/<id> (read once on open, src/data/events.ts) plus the loaded runs with that participantId (old
// User<N> runs have no index entry). Start, status, which run it resumes; module completion = the union over the runs.
// Dev trials (the headset's devTrial mark, e.g. the test code 999999) are hidden unless shown.
import { ArrowLeft } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import ui from '../components/ui.module.css';
import { loadParticipantIndex } from '../data/events.ts';
import { useOnDemand } from '../data/useOnDemand.ts';
import { fmtDateTime } from '../lib/format.ts';
import { isValidStudyId, parseParticipantIndex, participantView, STUDY_MODULES, TEST_CODE, type ParticipantRun } from '../model/index.ts';
import { choicesOf, pathOf } from '../model/sessionPath.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';

/** Only 6-digit ids have an index entry (typed study IDs and the test code). */
const hasIndex = (id: string): boolean => /^[0-9]{6}$/.test(id);

export function ParticipantPage() {
  const { participantId = '' } = useParams();
  const a = useAnalysis();
  const to = useLinkTo();
  const [showDev, setShowDev] = useState(false);
  const load = useCallback((id: string) => loadParticipantIndex(id).then(parseParticipantIndex), []);
  const index = useOnDemand(participantId, hasIndex(participantId), load);
  const entries = index.state === 'ready' ? index.value : [];
  const view = participantView(participantId, a.allSessions, entries, showDev);
  const picks = (r: ParticipantRun) => (r.session ? choicesOf(pathOf(r.session, a.config)) : {});
  const idNote = participantId === TEST_CODE ? 'test code (dev trials)'
    : hasIndex(participantId) ? (isValidStudyId(participantId) ? 'study ID, check digit OK' : 'not a valid study ID (site or check digit)')
    : 'older participant label (no index entry)';

  return (
    <main className={ui.page}>
      <Link to={to('/sessions')} className={`${ui.textLink} ${ui.back}`}><Icon icon={ArrowLeft} size={14} /> All sessions</Link>
      <div className={ui.pageHead}>
        <h1>Which sessions did participant {participantId} have?</h1>
        <span className={ui.meta}>{idNote}</span>
      </div>
      {index.state === 'loading' ? <p className={ui.note}>Loading the participant index…</p> : null}
      {index.state === 'error' ? <p className={`${ui.notice} ${ui.error}`} role="alert">Could not load the participant index: {index.error}. Showing the loaded runs only.</p> : null}

      <div className={ui.stats}>
        <div className={ui.stat}><div className={ui.statLabel}>Sessions</div><div className={ui.statValue}>{view.runs.length}</div></div>
        <div className={ui.stat}>
          <div className={ui.statLabel}>Modules complete (any session)</div>
          <div className={ui.statValue}>{STUDY_MODULES.filter((m) => view.completedIn[m]).join(' ') || 'none'}{view.allComplete ? ' · all' : ''}</div>
        </div>
      </div>
      <p className={ui.chipRow}>
        <label className={ui.meta}>
          <input type="checkbox" checked={showDev} onChange={(ev) => setShowDev(ev.target.checked)} />{' '}
          Show this participant's dev trials{!showDev && view.hiddenDevTrials ? ` (${view.hiddenDevTrials} hidden)` : ''}
        </label>
      </p>

      <DataTable<ParticipantRun>
        rows={view.runs} rowKey={(r) => r.runId}
        download={{ id: `participant-${participantId}`, title: `Participant ${participantId}: sessions` }}
        empty={view.hiddenDevTrials ? 'Only dev trials: use “Show dev trials”.' : 'No sessions for this participant.'}
        columns={[
          { key: 'start', label: 'Start', value: (r) => r.startedMs ?? null, render: (r) => <span className={ui.nowrap}>{fmtDateTime(r.startedMs)}</span> },
          { key: 'run', label: 'Session', value: (r) => r.runId, render: (r) => (r.session ? <Link to={to(`/sessions/${r.runId}`)} className={`${ui.textLink} ${ui.mono}`}>{r.runId}</Link> : <span className={ui.mono}>{r.runId}</span>) },
          { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => (r.session ? <StatusBadge status={r.session.status} endReason={r.session.endReason} override={r.session.override} recorded={r.session.recordedStatus} /> : <span className={ui.meta}>not loaded yet</span>) },
          { key: 'resumes', label: 'Resumes', value: (r) => r.resumeOf ?? '', render: (r) => (r.resumeOf ? <Link to={to(`/sessions/${r.resumeOf}`)} className={`${ui.textLink} ${ui.mono}`}>{r.resumeOf}</Link> : '') },
          { key: 'modules', label: 'Complete here', value: (r) => STUDY_MODULES.filter((m) => r.session?.modules[m]?.completed).join(' ') },
          { key: 'm1', label: 'M1 trade', value: (r) => picks(r).m1 ?? '', render: (r) => <span className={ui.nowrap}>{picks(r).m1}</span> },
          { key: 'm3', label: 'M3 task', value: (r) => picks(r).m3 ?? '', render: (r) => <span className={ui.nowrap}>{picks(r).m3}</span> },
          { key: 'm4', label: 'M4 scenario', value: (r) => picks(r).m4 ?? '', render: (r) => <span className={ui.nowrap}>{picks(r).m4}</span>, title: 'Empty in the older app version, where M4 had nothing to choose' },
          { key: 'repeats', label: 'Repeat visits', value: (r) => (r.session ? pathOf(r.session, a.config).repeats : null), num: true },
          { key: 'dev', label: 'Dev trial', value: (r) => (r.devTrial ? 'yes' : '') },
          { key: 'build', label: 'Build', value: (r) => r.build ?? '' },
          { key: 'headset', label: 'Headset', value: (r) => r.headsetId ?? '' },
          { key: 'site', label: 'Site', value: (r) => r.site ?? '' },
          { key: 'source', label: 'Found in', value: (r) => (r.source === 'index+data' ? 'index + data' : r.source), title: 'index = virleParticipants/<id>; data = a run with this participantId' },
        ]}
      />
    </main>
  );
}
