// `/tutor` (PLAN §16.1): how learners use the AI tutor, from the tutor events of the runs in view (one read per run,
// src/data/tutorEvents.ts). `?module=` and `?session=` narrow it; one session also lists its questions, with the
// answer text on the lab laptop. No build sends tutor events yet: until one does the page says so.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import { DevTrialMark } from '../components/DevTrialMark.tsx';
import { useDevTrials } from '../components/devTrials.ts';
import ui from '../components/ui.module.css';
import { fmtDateTime, fmtPct, fmtSecAsMin } from '../lib/format.ts';
import { CONFIDENCE_LOW, costSummary, costUsd, hasTutor, introSummary, isLowRated, ratingKinds, summarizeTutor, summarizeTutorBy, TUTOR_DAYS, tutorByBuild, tutorPresence, tutorScope, type Session, type TutorIntro, type TutorQuestion, type TutorSummary } from '../model/index.ts';
import { STUDY_MODULES } from '../model/types.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { describeFilters, useGo, useLinkTo, useParam } from '../state/url.ts';
import { AskedForChart, ConfidenceCounts, CostByDay, CostByModule, CostPerSession } from '../charts/tutor.tsx';
import { Stat } from '../tutor/Stat.tsx';
import { TutorCosts } from '../tutor/TutorCosts.tsx';
import { AnswersCsv } from '../tutor/AnswersCsv.tsx';
import { QuestionList } from '../tutor/QuestionList.tsx';
import styles from '../tutor/Tutor.module.css';
import { TutorBuilds } from '../tutor/TutorBuilds.tsx';
import { TutorChecks } from '../tutor/TutorChecks.tsx';
import { TutorSummaryTable } from '../tutor/TutorSummaryTable.tsx';
import { TutorTabs } from '../tutor/TutorTabs.tsx';
import { confidenceMedianText, confidenceText, costText, failurePct, failureText, fmtSec, INTRO_TEXT, ratingText, statusText, TUTOR_DEFS, usdCell } from '../tutor/tutorText.ts';
import { useTutorRuns } from '../tutor/useTutorRuns.ts';

export function TutorPage() {
  const a = useAnalysis();
  // The one look past the filters, for the empty states' wording; every number comes from the filtered sessions.
  const { exists, devTrials } = useMemo(() => tutorPresence(a.allSessions, (id) => a.study(id).included), [a]);
  return (
    <main className={ui.page}>
      <div className={ui.pageHead}>
        <h1>How do learners use the AI tutor?</h1>
        <TutorTabs active="insights" />
        {exists ? <span className={ui.meta}>{describeFilters(a.filters)}</span> : null}
      </div>
      {exists ? <Insights hiddenDev={a.filters.dev ? 0 : devTrials} /> : <NoSessions />}
    </main>
  );
}

function NoSessions() {
  const to = useLinkTo();
  return (
    <div className={ui.notice}>
      <strong>No tutor sessions yet.</strong>
      <p>Questions, ratings and response times will appear here once headsets run a build with the AI tutor switched on.</p>
      <p style={{ marginBottom: 0 }}><Link className={ui.textLink} to={to('/tutor/pair')}>Pair headsets with the tutor</Link></p>
    </div>
  );
}

interface SessionRow { s: Session; summary: TutorSummary; intro?: TutorIntro }

function Insights({ hiddenDev }: { hiddenDev: number }) {
  const a = useAnalysis();
  const to = useLinkTo();
  const go = useGo();
  const dev = useDevTrials();
  const [nowMs] = useState(() => Date.now());
  const [module, setModule] = useParam('module');
  const [picked, setPicked] = useParam('session');
  const [dates, setDates] = useParam('dates');
  const dated = Boolean(a.filters.from || a.filters.to) || dates === 'all';

  const inView = useMemo(() => tutorScope(a.sessions, dated, nowMs), [a.sessions, dated, nowMs]);
  const one = picked ? a.byRunId(picked) : undefined;
  // A session asked for by name opens even when the filters or the study rule hide it, as its own page does.
  const scope = useMemo(() => (picked ? (one && hasTutor(one) ? [one] : []) : inView), [picked, one, inView]);
  const { runs, errors, retry } = useTutorRuns(scope);

  const loaded = scope.filter((s) => runs.has(s.runId) || errors.has(s.runId)).length;
  const failed = scope.filter((s) => errors.has(s.runId));
  const { questions, hints, sessions, builds, intro } = useMemo(() => {
    const mine = scope.flatMap((s) => { const r = runs.get(s.runId); return r ? [{ s, r }] : []; });
    const here = <T extends { module?: string }>(xs: readonly T[]) => (module ? xs.filter((x) => x.module === module) : [...xs]);
    return {
      questions: mine.flatMap(({ r }) => here(r.questions)),
      hints: mine.flatMap(({ r }) => here(r.hints)),
      sessions: mine.map(({ s, r }): SessionRow => ({ s, summary: summarizeTutor({ key: s.runId }, here(r.questions), here(r.hints)), intro: r.intro })),
      builds: tutorByBuild(mine.map(({ s, r }) => ({ build: s.build, startedMs: s.startedMs, questions: here(r.questions), hints: here(r.hints) }))),
      // Whatever the module: the introduction plays in a scene of its own.
      intro: introSummary(mine.map(({ s, r }) => ({ participantId: s.participantId, run: r }))),
    };
  }, [scope, runs, module]);
  const all = useMemo(() => summarizeTutor({ key: 'all' }, questions, hints), [questions, hints]);
  const byModule = useMemo(() => summarizeTutorBy('module', questions, hints), [questions, hints]);
  const byScene = useMemo(() => summarizeTutorBy('scene', questions, hints), [questions, hints]);
  const kinds = useMemo(() => ratingKinds(questions), [questions]);
  // One person can have several runs; an unnamed one counts by itself.
  const perPerson = useMemo(() => {
    const m = new Map<string, TutorQuestion[]>();
    for (const q of questions) { const id = a.byRunId(q.runId)?.participantId ?? q.runId; m.set(id, [...(m.get(id) ?? []), q]); }
    return [...m.values()].map((qs) => costSummary(qs));
  }, [questions, a]);
  const kindsAsked = useMemo(() => questions.some((q) => q.answerKind), [questions]);
  const low = useMemo(() => questions.filter(isLowRated), [questions]);
  const who = (runId: string) => a.byRunId(runId)?.participantId ?? runId;
  // The picked session stays in the list even when the filters hide it.
  const options = one && hasTutor(one) && !inView.includes(one) ? [one, ...inView] : inView;

  return (
    <>
      <div className={styles.controls}>
        <label className={ui.meta}>Module{' '}
          <select className={ui.select} value={module ?? ''} onChange={(e) => setModule(e.target.value || null)}>
            <option value="">All</option>
            {STUDY_MODULES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className={ui.meta}>Session{' '}
          <select className={ui.select} value={picked ?? ''} onChange={(e) => setPicked(e.target.value || null)}>
            <option value="">All {inView.length}</option>
            {options.map((s) => <option key={s.runId} value={s.runId}>{s.participantId} · {fmtDateTime(s.startedMs)}</option>)}
          </select>
        </label>
        {picked ? null : dated ? (
          dates === 'all' && !a.filters.from && !a.filters.to
            ? <span className={ui.meta}>All dates. <button type="button" className={ui.linkButton} onClick={() => setDates(null)}>Last {TUTOR_DAYS} days only</button></span> : null
        ) : (
          <span className={ui.meta}>Last {TUTOR_DAYS} days. <button type="button" className={ui.linkButton} onClick={() => setDates('all')}>Show all dates</button></span>
        )}
      </div>

      {picked && !scope.length ? <p className={ui.notice} role="alert">Session <span className={ui.mono}>{picked}</span> has no AI tutor, or isn’t in the data.</p> : null}
      {!picked && !scope.length ? (
        <div className={ui.notice}>
          <strong>No tutor sessions in view.</strong>
          <p style={{ marginBottom: 0 }}>
            Change the filters{dated ? '' : ' or show all dates'}.
            {hiddenDev ? <> {hiddenDev} dev trial{hiddenDev === 1 ? ' is' : 's are'} hidden: turn on “Show dev trials” to see {hiddenDev === 1 ? 'it' : 'them'}.</> : null}
          </p>
        </div>
      ) : null}

      {scope.length ? (
        <>
          {loaded < scope.length ? (
            <p className={styles.progress} role="status"><progress max={scope.length} value={loaded} aria-label="Sessions loaded" /> Loaded {loaded} of {scope.length} sessions</p>
          ) : null}
          {failed.length ? (
            <p className={`${ui.notice} ${ui.error}`} role="alert">
              Could not load {failed.length} of {scope.length} sessions ({errors.get(failed[0].runId)}). The numbers leave them out. <button type="button" className={ui.linkButton} onClick={retry}>Try again</button>
            </p>
          ) : null}

          <div className={ui.stats}>
            <Stat label="Questions" value={String(all.questions)} title={TUTOR_DEFS.questions} />
            <Stat label="Answered" value={String(all.answered)} title={`${TUTOR_DEFS.answered} Skipped part-way: ${all.skipped}.`} />
            <Stat label="Declined" value={String(all.refused)} title={TUTOR_DEFS.refused} />
            <Stat label="Abandoned" value={String(all.abandoned)} title={TUTOR_DEFS.abandoned} />
            <Stat label="Failure rate" value={failureText(all)} title={TUTOR_DEFS.failed} />
            <Stat label="Median response" value={fmtSec(all.latencyMedianMs)} title={`${TUTOR_DEFS.response} Average ${fmtSec(all.latencyAvgMs)}; 9 of 10 within ${fmtSec(all.latencyP90Ms)}.`} />
            <Stat label="With sources" value={fmtPct(all.citedPct)} title={TUTOR_DEFS.cited} />
            {kinds.confidence ? (
              <Stat label="Confidence" value={all.confidenceRated ? confidenceMedianText(all.confidenceMedian) : all.confidenceUnrated ? 'unrated' : '–'}
                title={`${TUTOR_DEFS.confidence} ${all.confidenceRated} rated, ${all.confidenceUnrated} answers unrated. Ratings 1 to 7: ${all.confidenceCounts.join(', ')}.`} />
            ) : null}
            {kinds.yesNo ? (
              <>
                <Stat label="Helpful" value={ratingText(all.helpfulYes, all.helpfulNo, all.helpfulPct)} title={`${TUTOR_DEFS.helpful} ${all.helpfulUnrated} unrated.`} />
                <Stat label="Clear" value={ratingText(all.clearYes, all.clearNo, all.clearPct)} title={`${TUTOR_DEFS.clear} ${all.clearUnrated} unrated.`} />
              </>
            ) : null}
            <Stat label="Hints 1 / 2 / 3" value={all.hintsByLevel.join(' / ')} title={TUTOR_DEFS.hints} />
            <Stat label="Tutor time" value={fmtSecAsMin(all.tutorTimeMs / 1000)} title={TUTOR_DEFS.time} />
            {intro.people && !one ? (
              <>
                <Stat label="Shown how to ask" value={`${intro.people} ${intro.people === 1 ? 'person' : 'people'}`} title={`${TUTOR_DEFS.shown} By Elia: ${intro.byElia}.`} />
                <Stat label="… but never asked" value={`${intro.neverAsked} of ${intro.people}`} title={TUTOR_DEFS.neverAsked} />
              </>
            ) : null}
          </div>

          {/* A new selection starts fresh tables: a cell flash means new data, not another session. */}
          <div className={ui.stack} key={`${picked}|${module}|${dates}`}>
            {one ? (
              <>
                <p className={ui.note}>
                  Session <Link className={`${ui.textLink} ${ui.mono}`} to={to(`/sessions/${one.runId}`)}>{one.runId}</Link> of {one.participantId}
                  {a.study(one.runId).included ? '' : ' (dev trial)'} only{sessions[0]?.intro ? <>, shown how to ask {INTRO_TEXT[sessions[0].intro]}</> : null}. <button type="button" className={ui.linkButton} onClick={() => setPicked(null)}>All sessions</button>
                </p>
                {runs.has(one.runId) ? <QuestionList key={one.runId} runId={one.runId} questions={questions} /> : null}
              </>
            ) : null}
            <TutorCosts questions={questions} cost={all.cost} perSession={sessions.map((r) => r.summary.cost)} perPerson={perPerson} hiddenTests={picked ? 0 : hiddenDev} />
            {all.cost.known || all.confidenceRated || kindsAsked ? (
              <div className={ui.grid}>
                {kindsAsked ? <AskedForChart questions={questions} /> : null}
                {all.cost.known && !one ? <CostByDay questions={questions} /> : null}
                {all.cost.known && !one && !module ? <CostByModule questions={questions} /> : null}
                {all.cost.known && !one ? <CostPerSession sessions={sessions} module={module} /> : null}
                {all.confidenceRated ? <ConfidenceCounts all={all} /> : null}
              </div>
            ) : null}
            <TutorSummaryTable by="module" rows={byModule} kinds={kinds} />
            <TutorSummaryTable by="scene" rows={byScene} kinds={kinds} />
            {one ? null : <TutorBuilds rows={builds} />}
            <section className={ui.card} aria-labelledby="tutor-low-title">
              <h2 id="tutor-low-title" className={ui.cardTitle}>{kinds.yesNo ? 'Which answers were rated low?' : 'Which answers did learners doubt?'}</h2>
              <p className={ui.cardSub}>{[kinds.confidence ? `confidence ${CONFIDENCE_LOW} or less out of 7` : null, kinds.yesNo ? '“no” to helpful or clear' : null].filter(Boolean).join(', or ').replace(/^c/, 'C')}.</p>
              <DataTable<TutorQuestion>
                rows={low} rowKey={(q) => `${q.runId}-${q.seq}`} initialSort={{ key: 'time', dir: -1 }} caption="Low-rated replies" empty="No low ratings."
                download={{ id: 'tutor-low-rated', title: 'AI tutor: low-rated replies' }} rowClassName={(q) => dev.rowClass(q.runId)}
                columns={[
                  { key: 'time', label: 'Time', value: (q) => q.tMs, render: (q) => <span className={ui.nowrap}>{fmtDateTime(q.tMs)}</span>, csv: (q) => (q.tMs === undefined ? null : new Date(q.tMs).toISOString()) },
                  { key: 'session', label: 'Session', value: (q) => q.runId, render: (q) => <Link className={ui.textLink} to={to('/tutor', { session: q.runId })} title={q.runId}>{who(q.runId)}</Link> },
                  { key: 'module', label: 'Module', value: (q) => q.module ?? 'unknown' },
                  { key: 'scene', label: 'Scene', value: (q) => q.scene ?? 'unknown' },
                  { key: 'topic', label: 'Topic', value: (q) => q.concept },
                  { key: 'trigger', label: 'Trigger', value: (q) => q.trigger },
                  { key: 'result', label: 'Result', value: statusText },
                  { key: 'response', label: 'Response', value: (q) => q.latencyMs || null, render: (q) => fmtSec(q.latencyMs || undefined), num: true, title: TUTOR_DEFS.response },
                  ...(kinds.confidence ? [{ key: 'confidence', label: 'Confidence', value: (q: TutorQuestion) => q.confidence, num: true, title: TUTOR_DEFS.confidence }] : []),
                  ...(kinds.yesNo ? [
                    { key: 'helpful', label: 'Helpful', value: (q: TutorQuestion) => q.helpful ?? '' },
                    { key: 'clear', label: 'Clear', value: (q: TutorQuestion) => q.clear ?? '' },
                  ] : []),
                ]}
              />
            </section>
            {one ? null : (
              <section className={ui.card} aria-labelledby="tutor-sessions-title">
                <div className={ui.cardHead}>
                  <div>
                    <h2 id="tutor-sessions-title" className={ui.cardTitle}>Who used it most?</h2>
                    <p className={ui.cardSub}>Click a session to see its questions in order.</p>
                  </div>
                </div>
                <DataTable<SessionRow>
                  rows={sessions} rowKey={(r) => r.s.runId} initialSort={{ key: 'start', dir: -1 }} caption="Tutor use per session" empty="Loading…"
                  onRowClick={(r) => go('/tutor', { session: r.s.runId, module: module ?? undefined })} rowClassName={(r) => dev.rowClass(r.s.runId)}
                  download={{ id: 'tutor-sessions', title: 'AI tutor per session' }}
                  columns={[
                    { key: 'participant', label: 'Participant', value: (r) => r.s.participantId, render: (r) => <><DevTrialMark reason={dev.reason(r.s.runId)} /><Link className={ui.textLink} to={to('/tutor', { session: r.s.runId, module: module ?? undefined })}>{r.s.participantId}</Link></> },
                    { key: 'run', label: 'Session', value: (r) => r.s.runId, render: (r) => <span className={ui.mono}>{r.s.runId}</span> },
                    { key: 'start', label: 'Start', value: (r) => r.s.startedMs, render: (r) => <span className={ui.nowrap}>{fmtDateTime(r.s.startedMs)}</span>, csv: (r) => new Date(r.s.startedMs).toISOString() },
                    { key: 'questions', label: 'Questions', value: (r) => r.summary.questions, num: true, title: TUTOR_DEFS.questions },
                    { key: 'failure', label: 'Failure rate', value: (r) => failurePct(r.summary), render: (r) => failureText(r.summary), num: true, title: TUTOR_DEFS.failed },
                    ...(kinds.confidence ? [{ key: 'confidence', label: 'Confidence', value: (r: SessionRow) => r.summary.confidenceMedian, render: (r: SessionRow) => confidenceText(r.summary), num: true, title: TUTOR_DEFS.confidence }] : []),
                    ...(kinds.yesNo ? [{ key: 'helpful', label: 'Helpful', value: (r: SessionRow) => r.summary.helpfulPct, render: (r: SessionRow) => ratingText(r.summary.helpfulYes, r.summary.helpfulNo, r.summary.helpfulPct), num: true, title: TUTOR_DEFS.helpful }] : []),
                    { key: 'time', label: 'Tutor time', value: (r) => r.summary.tutorTimeMs / 1000, render: (r) => fmtSecAsMin(r.summary.tutorTimeMs / 1000), num: true, title: TUTOR_DEFS.time },
                    ...(intro.people ? [{ key: 'intro', label: 'Shown how to ask', value: (r: SessionRow) => (r.intro ? INTRO_TEXT[r.intro] : null), title: TUTOR_DEFS.shown }] : []),
                    ...(costUsd(all.cost) !== undefined ? [{ key: 'cost', label: 'Cost', value: (r: SessionRow) => costUsd(r.summary.cost), render: (r: SessionRow) => costText(r.summary.cost, r.summary.questions), csv: (r: SessionRow) => usdCell(costUsd(r.summary.cost)), num: true, title: TUTOR_DEFS.cost }] : []),
                  ]}
                />
              </section>
            )}
          </div>
          <TutorChecks />
          <AnswersCsv />
        </>
      ) : null}
    </>
  );
}
