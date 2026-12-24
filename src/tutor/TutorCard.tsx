// Session page: what the AI tutor did in this session, beside each scene visit's own length.
import { useMemo } from 'react';
import { Link } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import ui from '../components/ui.module.css';
import { fmtPct, fmtSecAsMin } from '../lib/format.ts';
import { costUsd, hasTutor, ratingKinds, summarizeTutor, tutorByVisit, type Session, type VisitTutor } from '../model/index.ts';
import { useLinkTo } from '../state/url.ts';
import { confidenceText, costText, failurePct, failureText, INTRO_TEXT, ratingText, TUTOR_DEFS } from './tutorText.ts';
import { useTutorRuns } from './useTutorRuns.ts';

/** Nothing on sessions without the tutor: no read either. */
export function TutorCard({ session }: { session: Session }) {
  return hasTutor(session) ? <Card session={session} /> : null;
}

const share = (v: VisitTutor): number | null => (v.durationSec ? v.summary.tutorTimeMs / 10 / v.durationSec : null);

function Card({ session }: { session: Session }) {
  const to = useLinkTo();
  const { runs, errors, retry } = useTutorRuns(useMemo(() => [session], [session]));
  const run = runs.get(session.runId);
  const error = errors.get(session.runId);
  const rows = useMemo(() => (run ? tutorByVisit(session, run) : []), [session, run]);
  const kinds = ratingKinds(run?.questions ?? []);
  const all = run && summarizeTutor({ key: session.runId }, run.questions, run.hints);
  return (
    <section className={ui.card} aria-labelledby="tutor-card-title">
      <header className={ui.cardHead}>
        <div>
          <h2 id="tutor-card-title" className={ui.cardTitle}>How much did they use the AI tutor?</h2>
          {all ? (
            <p className={ui.cardSub}>
              {all.questions} question{all.questions === 1 ? '' : 's'}{kinds.confidence ? <> · confidence: {confidenceText(all)}</> : null}{kinds.yesNo ? <> · helpful: {ratingText(all.helpfulYes, all.helpfulNo, all.helpfulPct)}</> : null} · tutor time {fmtSecAsMin(all.tutorTimeMs / 1000)}{costUsd(all.cost) !== undefined ? <> · <span title={TUTOR_DEFS.cost}>estimated cost {costText(all.cost, all.questions)}</span></> : null}{run?.intro ? <> · shown how to ask {INTRO_TEXT[run.intro]}</> : null}
              {all.questions ? <> · <Link className={ui.textLink} to={to('/tutor', { session: session.runId })}>See every question</Link></> : null}
            </p>
          ) : null}
        </div>
      </header>
      {error ? <p className={`${ui.notice} ${ui.error}`} role="alert">Could not load the tutor events: {error}. <button type="button" className={ui.linkButton} onClick={retry}>Try again</button></p> : null}
      {!run && !error ? <p className={ui.note}>Loading tutor events…</p> : null}
      {run ? (
        <DataTable<VisitTutor>
          rows={rows} rowKey={(r) => `${r.seq}-${r.scene}`} caption="Tutor use per scene visit" empty="No tutor questions in this session."
          download={{ id: `tutor-${session.runId}`, title: `AI tutor per scene visit ${session.runId}` }}
          columns={[
            { key: 'seq', label: '#', value: (r) => r.seq, num: true },
            { key: 'scene', label: 'Scene', value: (r) => r.scene },
            { key: 'duration', label: 'Scene duration', value: (r) => r.durationSec, render: (r) => fmtSecAsMin(r.durationSec), num: true },
            { key: 'time', label: 'Tutor time', value: (r) => r.summary.tutorTimeMs / 1000, render: (r) => fmtSecAsMin(r.summary.tutorTimeMs / 1000), num: true, title: TUTOR_DEFS.time },
            { key: 'share', label: 'Share of scene', value: share, render: (r) => fmtPct(share(r)), num: true },
            { key: 'questions', label: 'Questions', value: (r) => r.summary.questions, num: true, title: TUTOR_DEFS.questions },
            { key: 'failure', label: 'Failure rate', value: (r) => failurePct(r.summary), render: (r) => failureText(r.summary), num: true, title: TUTOR_DEFS.failed },
            ...(kinds.confidence ? [{ key: 'confidence', label: 'Confidence', value: (r: VisitTutor) => r.summary.confidenceMedian, render: (r: VisitTutor) => confidenceText(r.summary), num: true, title: TUTOR_DEFS.confidence }] : []),
            ...(kinds.yesNo ? [{ key: 'helpful', label: 'Helpful', value: (r: VisitTutor) => r.summary.helpfulPct, render: (r: VisitTutor) => ratingText(r.summary.helpfulYes, r.summary.helpfulNo, r.summary.helpfulPct), num: true, title: TUTOR_DEFS.helpful }] : []),
          ]}
        />
      ) : null}
    </section>
  );
}
