// `/sessions/:runId` (PLAN.md §5, §5a.6): header, V21 timeline, V22 answer grid, then each module's scene visits as
// rows, each expandable to answers / tasks / metrics / results / JSON (visit row → table: two layers at most).
import { ArrowLeft, CircleCheck, CircleX, TriangleAlert } from 'lucide-react';
import { useCallback } from 'react';
import { Link, useParams } from 'react-router';
import { AnswerGrid, Timeline } from '../charts/session.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { Icon } from '../components/Icon.tsx';
import { ModuleChip } from '../components/ModuleChip.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import ui from '../components/ui.module.css';
import { FlagControl } from '../flags/FlagControl.tsx';
import { FlagHistory } from '../flags/FlagHistory.tsx';
import { fmtDateTime, fmtPct, fmtPts, fmtSecAsMin, phaseTag } from '../lib/format.ts';
import { StatusControl } from '../status/StatusControl.tsx';
import { StatusHistory } from '../status/StatusHistory.tsx';
import { NotesBox } from '../notes/NotesBox.tsx';
import { LabelHistory } from '../labels/LabelHistory.tsx';
import { SessionLabels } from '../labels/SessionLabels.tsx';
import { SurveyScoresBlock } from '../surveys/SurveyViews.tsx';
import { endLabel, endReason, type EndInfo } from '../model/endReason.ts';
import { TutorCard } from '../tutor/TutorCard.tsx';
import { EventLog } from './EventLog.tsx';
import { etClock, etDateTime } from '../model/sceneTimeline.ts';
import { SceneTimelineTable } from './SceneTimelineTable.tsx';
import { MODULE_IDS, moduleDef, type AnswerRec, type MetricRec, type ModuleVisit, type SceneVisit, type Session, type TaskRec } from '../model/index.ts';
import { BRANCH_DEF } from '../charts/module.tsx';
import { statusWord } from '../model/statusOverride.ts';
import { statusFacts } from '../status/statusState.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { useLinkTo } from '../state/url.ts';
import styles from './SessionDetailPage.module.css';

const json = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));
const bool = (b: boolean | null): string => (b === null ? '–' : b ? '✓ yes' : '✗ no');
/** The same yes / no in a table cell, with CircleCheck / CircleX in place of the text glyph. */
const boolCell = (b: boolean | null) => (b === null ? '–' : <span style={{ whiteSpace: 'nowrap' }}><Icon icon={b ? CircleCheck : CircleX} size={14} /> {b ? 'yes' : 'no'}</span>);

export function SessionDetailPage() {
  const { runId = '' } = useParams();
  const a = useAnalysis();
  const to = useLinkTo();
  const s = a.byRunId(runId);
  const openVisit = useCallback((seq: number) => {
    const el = document.getElementById(`visit-${seq}`);
    if (el instanceof HTMLDetailsElement) el.open = true;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector('summary')?.focus({ preventScroll: true });
  }, []);

  if (!s) {
    return (
      <main className={ui.page}>
        <div className={ui.notice} role="alert">
          <strong>No session with run id <span className={ui.mono}>{runId}</span>.</strong>
          <p><Link to={to('/sessions')} className={ui.textLink}>Back to all sessions</Link></p>
        </div>
      </main>
    );
  }

  const hidden = !a.sessions.includes(s);
  const decision = a.study(s.runId);
  const warnings = a.dataset.warnings.filter((w) => w.path.includes(s.runId));
  const modules = MODULE_IDS.flatMap((m) => (s.modules[m] ? [s.modules[m]] : [])) as ModuleVisit[];
  const end = endReason(s, a.dataset.loadedAtMs);
  const status = statusFacts(s);
  const finalStatus = `${statusWord(status.final)}${status.byHand ? ' (manual)' : ''}`;

  return (
    <main className={ui.page}>
      <Link to={to('/sessions')} className={`${ui.textLink} ${ui.back}`}><Icon icon={ArrowLeft} size={14} /> All sessions</Link>
      <div className={ui.pageHead}>
        <h1>What did <Link to={to(`/participants/${encodeURIComponent(s.participantId)}`)} className={ui.textLink} title="Every session of this participant">{s.participantId}</Link> do in this session?</h1>
        <span className={ui.mono}>{s.runId}</span>
        {/* Status badge and the status-override control (src/status/). */}
        <span className={styles.studyGroup}>
          <StatusControl session={s} />
        </span>
        {/* Study / dev-trial group: the badge and the flag control (src/flags/). */}
        <span className={styles.studyGroup}>
          <FlagControl runId={s.runId} participantId={s.participantId} decision={decision} config={a.config.studyFilter} />
        </span>
        {/* Custom labels (src/labels/, PLAN §14): chips + "Label" picker, hidden when labels can't be read. */}
        <SessionLabels session={s} />
      </div>
      <EndLine end={end} />
      <div className={styles.histories}>
        <StatusHistory runId={s.runId} />
        <FlagHistory runId={s.runId} />
        <LabelHistory runId={s.runId} />
      </div>
      {hidden ? (
        <p className={ui.note}>
          {!decision.included && !a.filters.dev ? 'This is a dev trial, hidden unless “Show dev trials” is on' : 'This session is hidden by the current filters'};
          {' '}the “everyone” numbers below use the {a.filters.dev ? 'filtered sessions' : 'filtered study sessions'}.
        </p>
      ) : null}
      <div className={ui.stats}>
        <Stat label="Start" value={fmtDateTime(s.startedMs)} />
        <Stat label="Duration" value={fmtSecAsMin(s.durationSec)} />
        <Stat label="Scene visits" value={String(s.sceneVisits.length)} />
        {s.headsetId ? <Stat label="Headset" value={s.headsetId} /> : null}
        <Stat label="App build" value={s.build} />
      </div>
      {status.differ ? (
        <p className={styles.statusDiff}>
          <Icon icon={TriangleAlert} size={14} />
          <span>
            The statuses differ: automatic <strong>{statusWord(status.automatic)}</strong> · final <strong>{finalStatus}</strong>
            {status.headset ? <> · recorded by headset <strong>{statusWord(status.headset)}</strong></> : null}
          </span>
        </p>
      ) : null}
      <details className={styles.facts}>
        <summary>Details</summary>
        <div className={ui.stats}>
          <Stat label="Environment" value={s.environment} />
          <Stat label="End" value={fmtDateTime(s.endedMs)} />
          <Stat label="Pauses" value={`${s.pauseCount} · ${fmtSecAsMin(s.pausedTotalSec)}`} />
          <Stat label="Replays" value={String(s.sceneVisits.filter((v) => v.sceneAttempt > 1).length)} />
          <Stat label="Automatic status" value={statusWord(status.automatic)} />
          <Stat label="Final status" value={finalStatus} />
          {status.headset ? <Stat label="Recorded by headset" value={statusWord(status.headset)} /> : null}
          <Stat label="End reason" value={endLabel(end)} />
          <Stat label="Last activity" value={fmtDateTime(s.lastActivityMs)} />
          {/* schemaVersion 3 run-row fields (absent on older runs). */}
          {s.participantIdSource ? <Stat label="Participant ID from" value={ID_SOURCE[s.participantIdSource] ?? s.participantIdSource} /> : null}
          {s.headsetDevTrial !== undefined ? <Stat label="Headset dev trial" value={s.headsetDevTrial ? 'yes' : 'no'} /> : null}
          {s.site ? <Stat label="Site" value={s.site} /> : null}
          {s.course && s.course !== 'unset' ? <Stat label="Course" value={s.course} /> : null}
          {s.schemaVersion !== undefined && s.schemaVersion >= 3 ? <Stat label="M4 questions" value={s.m4QuestionsVersion !== undefined ? `version ${s.m4QuestionsVersion}` : 'built-in'} /> : null}
          {s.buildCode !== undefined ? <Stat label="Build code" value={String(s.buildCode)} /> : null}
          {s.devBuild !== undefined ? <Stat label="Development build" value={s.devBuild ? 'yes (info only)' : 'no'} /> : null}
          {s.deviceModel ? <Stat label="Device" value={s.deviceModel} /> : null}
        </div>
      </details>
      {s.resumeOf ? (
        <p className={ui.note}>
          Continues session <Link to={to(`/sessions/${s.resumeOf}`)} className={`${ui.textLink} ${ui.mono}`}>{s.resumeOf}</Link>
          {' '}(“Continue where you stopped?”). Modules done there count for the participant: see{' '}
          <Link to={to(`/participants/${encodeURIComponent(s.participantId)}`)} className={ui.textLink}>all sessions of {s.participantId}</Link>.
        </p>
      ) : null}
      {s.loginVisit ? (
        <p className={ui.note}>
          Login: the {s.loginVisit.scene} row #{s.loginVisit.seq} ({fmtSecAsMin(s.loginVisit.durationSec)}) only covers the login panel of this
          resumed session, so it is not counted as an M0 visit.
        </p>
      ) : null}
      {warnings.length ? (
        <div className={`${ui.notice} ${styles.warnings}`}>
          <strong className={ui.withIcon}><span style={{ display: 'inline-flex', color: 'var(--warning)' }}><Icon icon={TriangleAlert} /></span> {warnings.length} data warning{warnings.length === 1 ? '' : 's'} for this run</strong>
          <ul>{warnings.map((w, i) => <li key={i}><span className={ui.mono}>{w.code}</span> {w.path} — {w.detail}</li>)}</ul>
        </div>
      ) : null}

      <NotesBox session={s} />
      <SurveyScoresBlock session={s} />

      <div className={ui.stack}>
        {s.sceneVisits.length ? <Timeline session={s} onPick={openVisit} /> : null}
        {s.sceneVisits.length ? <SceneTimelineTable session={s} onPick={openVisit} /> : null}
        <TutorCard session={s} />
        <AnswerGrid session={s} cohort={a.all().questions} cohortSessions={a.sessions.length} smallN={a.config.smallN} />
        <EventLog session={s} />
      </div>

      <h2 className={ui.sectionTitle}>Which scenes did they visit?</h2>
      {modules.map((mv) => <ModuleSection key={mv.module} mv={mv} s={s} />)}
    </main>
  );
}

const ID_SOURCE: Record<string, string> = {
  typed: 'typed study ID', test_code: 'test code', none: 'no login', editor: 'editor', counter: 'User counter (older build)',
};

/** B7: "Ended: app closed · last activity 14:32 ET" ("last heartbeat" once the run sends one, Unity A5). */
function EndLine({ end }: { end: EndInfo }) {
  const head = end.kind === 'running' ? 'Still running' : end.kind === 'no_end' ? 'No end recorded'
    : end.kind === 'crash' ? (end.recordedBy ? `Ended: ${endLabel(end)}` : 'Ended: crash (heartbeat stopped)') : `Ended: ${endLabel(end)}`;
  return (
    <p className={styles.ended}>
      <strong>{head}</strong>
      {end.lastMs !== undefined ? <> · <span title={etDateTime(end.lastMs)}>last {end.lastSource === 'heartbeat' ? 'heartbeat' : 'activity'} {etClock(end.lastMs)}</span></> : null}
    </p>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className={ui.stat}><div className={ui.statLabel}>{label}</div><div className={ui.statValue}>{value}</div></div>;
}

function ModuleSection({ mv, s }: { mv: ModuleVisit; s: Session }) {
  const a = useAnalysis();
  const to = useLinkTo();
  const def = moduleDef(a.config, mv.module);
  return (
    <section className={styles.module} aria-labelledby={`mod-${mv.module}`}>
      <header className={styles.moduleHead}>
        <h3 id={`mod-${mv.module}`} className={ui.cardTitle}>
          <span className={ui.modDot} style={{ background: `var(--mod-${mv.module})` }} />
          <Link to={to(`/modules/${mv.module}`)} className={ui.textLink}>{mv.module}</Link> {def?.subtitle ?? ''}
        </h3>
        <ModuleChip module={mv.module} state={mv.state} />
        {mv.completedSource ? <span className={ui.meta}>({mv.completedSource === 'headset' ? 'marked complete by the headset' : 'all required scenes done'})</span> : null}
      </header>
      <div className={styles.moduleFacts}>
        <span>Active <strong>{fmtSecAsMin(mv.activeSec)}</strong></span>
        <span>Wall <strong>{fmtSecAsMin(mv.wallSec)}</strong></span>
        {mv.pre || mv.post ? (
          <span>
            Pre <strong>{fmtPct(mv.pre?.pct)}</strong>{mv.pre ? ` (${mv.pre.correct}/${mv.pre.graded})` : ''} → Post <strong>{fmtPct(mv.post?.pct)}</strong>
            {mv.post ? ` (${mv.post.correct}/${mv.post.graded})` : ''}{mv.deltaPct !== null ? <> · Δ <strong>{fmtPts(mv.deltaPct)}</strong></> : null}
            {mv.gain !== null ? <> · g <strong>{mv.gain.toFixed(2)}</strong></> : null}
          </span>
        ) : null}
        {mv.replays ? <span>Replays <strong>{mv.replays}</strong></span> : null}
        {mv.version ? <span>Layout <strong>{mv.version}</strong></span> : null}
        {mv.module === 'M4' && s.m4Branch ? <span title={BRANCH_DEF}>Branch <strong>{s.m4Branch}</strong></span> : null}
        {/* Required scenes, and "one of A / B" (optional scenes) or "a post-test answer" (M4 old layout) when short. */}
        {mv.requiredMissing.length ? <span>Missing for the completion rule: <strong>{mv.requiredMissing.join(', ')}</strong></span> : null}
        {mv.optionalDone.length ? <span>Optional done: <strong>{mv.optionalDone.join(', ')}</strong></span> : null}
      </div>
      <div className={styles.visits}>
        {mv.scenes.map((v) => <VisitRow key={v.sceneVisitId} v={v} />)}
      </div>
    </section>
  );
}

function VisitRow({ v }: { v: SceneVisit }) {
  return (
    <details id={`visit-${v.seq}`} className={styles.visit}>
      <summary>
        <span className={styles.seq}>#{v.seq}</span>
        <span className={styles.scene}>{v.scene}</span>
        <span className={ui.meta}>attempt {v.sceneAttempt}</span>
        <span className={ui.meta}>{v.entry.replace(/_/g, ' ')}</span>
        <StatusBadge status={v.status} endReason={v.endReason === 'left_scene' ? undefined : v.endReason} />
        <span className={`tabular ${styles.dur}`}>{fmtSecAsMin(v.durationSec)}</span>
        <span className={ui.meta}>{v.answers.length} answers · {v.tasks.length} tasks · {v.metrics.length} metrics</span>
      </summary>
      <div className={styles.visitBody}>
        <p className={ui.note}>
          <span className={ui.mono}>{v.groupKey}/{v.sceneVisitId}</span> · started {fmtDateTime(v.startedMs)}
          {v.previousAttempt ? <> · previous attempt <span className={ui.mono}>{v.previousAttempt}</span></> : null}
        </p>
        {v.answers.length ? (
          <>
            <h4>Answers</h4>
            <DataTable<AnswerRec>
              rows={v.answers} rowKey={(r) => r.questionId} download={{ id: `${v.module}-${v.scene}-attempt${v.sceneAttempt}-answers`, title: `${v.scene} attempt ${v.sceneAttempt}: answers` }}
              columns={[
                { key: 'order', label: '#', value: (r) => r.order, num: true },
                { key: 'q', label: 'Question', value: (r) => r.questionText ?? r.questionId },
                { key: 'phase', label: 'Phase', value: (r) => phaseTag(r.phase) },
                { key: 'choice', label: 'Choice', value: (r) => r.choiceText ?? r.choice },
                { key: 'correct', label: 'Correct', value: (r) => (r.graded ? bool(r.correct) : 'ungraded'), render: (r) => (r.graded ? boolCell(r.correct) : 'ungraded') },
                { key: 'attempts', label: 'Attempts', value: (r) => r.attempts, num: true },
                { key: 'final', label: 'Final choice', value: (r) => r.finalChoice },
                { key: 't', label: 't (s)', value: (r) => r.tSec, num: true },
                { key: 'retries', label: 'Retries', value: (r) => (r.retries.length ? r.retries.map((x) => `#${x.attempt} ${json(x.value)}`).join('; ') : '') },
                { key: 'tries', label: 'Tries (run-wide #)', value: (r) => r.tries.map((x) => `#${x.n} ${x.choice}${x.correct === true ? ' ✓' : x.correct === false ? ' ✗' : ''}`).join('; ') },
              ]}
            />
          </>
        ) : null}
        {v.tasks.length ? (
          <>
            <h4>Tasks</h4>
            <DataTable<TaskRec>
              rows={v.tasks} rowKey={(r) => r.taskId} download={{ id: `${v.module}-${v.scene}-attempt${v.sceneAttempt}-tasks`, title: `${v.scene} attempt ${v.sceneAttempt}: tasks` }}
              columns={[
                { key: 'order', label: '#', value: (r) => r.order, num: true },
                { key: 'task', label: 'Task', value: (r) => r.taskId },
                { key: 'dur', label: 'Duration', value: (r) => r.durationSec, render: (r) => fmtSecAsMin(r.durationSec), num: true },
                { key: 'success', label: 'Success', value: (r) => bool(r.success), render: (r) => boolCell(r.success) },
                { key: 'attempts', label: 'Attempts', value: (r) => r.attempts, num: true },
                { key: 'errors', label: 'Errors', value: (r) => r.errors ?? null, num: true },
                { key: 'first', label: 'First correct (s)', value: (r) => (r.firstCorrectSec === undefined ? null : r.firstCorrectSec ?? 'never') },
                { key: 'extra', label: 'Extra', value: (r) => (r.extra ? json(r.extra) : '') },
              ]}
            />
          </>
        ) : null}
        {v.metrics.length ? (
          <>
            <h4>Metrics</h4>
            <DataTable<MetricRec>
              rows={v.metrics} rowKey={(r) => r.key} download={{ id: `${v.module}-${v.scene}-attempt${v.sceneAttempt}-metrics`, title: `${v.scene} attempt ${v.sceneAttempt}: metrics` }}
              columns={[{ key: 'key', label: 'Key', value: (r) => r.key }, { key: 'value', label: 'Value', value: (r) => json(r.value) }]}
            />
          </>
        ) : null}
        {v.results ? (<><h4>Results</h4><pre className={styles.json}>{JSON.stringify(v.results, null, 2)}</pre></>) : null}
        <details className={styles.raw}>
          <summary>JSON</summary>
          <pre className={styles.json}>{JSON.stringify(v, null, 2)}</pre>
        </details>
      </div>
    </details>
  );
}
