// Every tutor question of one session, in order. On the lab laptop each one also shows the tutor's answer, asked from
// the tutor on this computer (useAnswers.ts). The answer text is only ever rendered here: the CSV is made from the
// questions, which have no text (answerText.test.ts keeps it that way).
import { Fragment } from 'react';
import { CsvButton } from '../components/CsvButton.tsx';
import ui from '../components/ui.module.css';
import { tableCsv } from '../export/tableCsv.ts';
import { isLocate, isRatable, ratingKinds, reasonOf, tutorTimeMs, type TutorQuestion } from '../model/index.ts';
import { etClockSec } from '../model/sceneTimeline.ts';
import type { AnswersSnapshot } from './answersPoller.ts';
import { QUESTION_CSV } from './questionCsv.ts';
import { endedText, fmtSec, kindText, questionCostText, statusText, TUTOR_DEFS } from './tutorText.ts';
import styles from './Tutor.module.css';
import { useAnswers } from './useAnswers.ts';

const WHERE: Record<AnswersSnapshot['state'], string> = {
  no_key: 'Answer text is on the lab laptop: open the dashboard there from the tutor launcher to read it here.',
  loading: 'Asking the tutor on this computer for the answer text…',
  ready: 'Answer text comes from the tutor on this computer. It is shown here only: it is not saved, uploaded or exported.',
  unreachable: 'The tutor on this computer isn’t answering, so the answer text may be missing. Trying again every 5 seconds.',
  off: 'The tutor on this computer isn’t keeping answers, so there is no text to show.',
};

function answerLine(q: TutorQuestion, answers: AnswersSnapshot): { text: string; quiet: boolean } | null {
  if (answers.state === 'no_key') return null;
  if (!q.requestId) return { text: 'no link id (older build)', quiet: true };
  const text = answers.text.get(q.requestId);
  if (text !== undefined) return { text: text || 'empty answer', quiet: !text };
  return answers.state === 'ready' ? { text: 'not on this laptop', quiet: true } : null;
}

export function QuestionList({ runId, questions }: { runId: string; questions: TutorQuestion[] }) {
  const answers = useAnswers(questions.flatMap((q) => (q.requestId ? [q.requestId] : [])));
  const kinds = ratingKinds(questions);
  const costs = questions.some((q) => q.usage || isLocate(q));
  const answerKinds = questions.some((q) => q.answerKind);
  const columns = 11 + (answerKinds ? 1 : 0) + (costs ? 1 : 0) + (kinds.confidence ? 1 : 0) + (kinds.yesNo ? 2 : 0);
  return (
    <section className={ui.card} aria-labelledby="tutor-questions-title">
      <header className={ui.cardHead}>
        <div>
          <h2 id="tutor-questions-title" className={ui.cardTitle}>What did they ask about, in order?</h2>
          <p className={ui.cardSub}>n = {questions.length} · times in America/New_York (ET) · headsets never send the question itself, only its topic</p>
          {questions.length ? <p className={ui.cardSub} role="status">{WHERE[answers.state]}</p> : null}
        </div>
        <CsvButton id={`tutor-questions-${runId}`} title={`Tutor questions ${runId}`} rows={questions.length} csv={() => tableCsv(QUESTION_CSV, questions)} />
      </header>
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th className={ui.num}>#</th><th>Ended (ET)</th><th>Scene</th><th>Asked by</th><th>Topic</th><th>Trigger</th>{answerKinds ? <th title={TUTOR_DEFS.kind}>Asked for</th> : null}<th>Result</th><th>Ended by</th>
              <th className={ui.num}>Sources</th><th className={ui.num} title={TUTOR_DEFS.response}>Response</th><th className={ui.num} title={TUTOR_DEFS.time}>Tutor time</th>
              {kinds.confidence ? <th className={ui.num} title={TUTOR_DEFS.confidence}>Confidence</th> : null}
              {kinds.yesNo ? <><th>Helpful</th><th>Clear</th></> : null}
              {costs ? <th className={ui.num} title={TUTOR_DEFS.cost}>Cost</th> : null}
            </tr>
          </thead>
          <tbody>
            {questions.map((q) => {
              const answer = answerLine(q, answers);
              return (
                <Fragment key={q.seq}>
                  <tr data-row={q.seq} className={answer ? styles.asked : undefined}>
                    <td className={ui.num}>{q.n ?? '–'}</td>
                    <td className={ui.nowrap}>{q.tMs === undefined ? '–' : etClockSec(q.tMs)}</td>
                    <td>{q.scene ?? 'unknown'}</td><td>{q.mode}</td><td>{q.concept || '–'}</td><td>{q.trigger || '–'}</td>
                    {answerKinds ? <td>{reasonOf(q) === 'automatic' ? '–' : kindText(q)}</td> : null}
                    <td>{statusText(q)}</td><td>{endedText(q.endedBy)}</td>
                    <td className={ui.num}>{q.citations}</td><td className={ui.num}>{fmtSec(q.latencyMs || undefined)}</td><td className={ui.num}>{fmtSec(tutorTimeMs(q))}</td>
                    {kinds.confidence ? <td className={ui.num}>{q.confidence ?? (isRatable(q) ? 'unrated' : '–')}</td> : null}
                    {kinds.yesNo ? <><td>{q.helpful ?? '–'}</td><td>{q.clear ?? '–'}</td></> : null}
                    {costs ? <td className={ui.num}>{questionCostText(q)}</td> : null}
                  </tr>
                  {answer ? (
                    <tr className={styles.answerRow}>
                      <td />
                      <td colSpan={columns - 1}><p className={answer.quiet ? styles.quiet : styles.answer}>{answer.text}</p></td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {questions.length ? null : <tr><td colSpan={columns} className={ui.empty}>No tutor questions in this session.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
