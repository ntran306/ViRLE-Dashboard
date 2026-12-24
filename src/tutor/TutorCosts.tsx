// "What does the tutor cost?": the totals and what they leave out. An estimate at list price from the tokens headsets
// recorded (model/tutorCost.ts); a question without counts is never shown as $0. For the team only: viewers never get here.
import { CsvButton } from '../components/CsvButton.tsx';
import ui from '../components/ui.module.css';
import { tableCsv } from '../export/tableCsv.ts';
import { costRows, costUsd, medianCost, TUTOR_PRICES, type CostSummary, type TutorQuestion } from '../model/index.ts';
import { QUESTION_CSV } from './questionCsv.ts';
import { Stat } from './Stat.tsx';
import { fmtUsd, missingCostText, TUTOR_DEFS } from './tutorText.ts';

const each = (c: CostSummary | undefined): string => (c?.known ? fmtUsd(c.usd / c.known) : '–');

export function TutorCosts({ questions, cost, perSession, perPerson, hiddenTests }: {
  questions: readonly TutorQuestion[]; cost: CostSummary; perSession: readonly CostSummary[]; perPerson: readonly CostSummary[]; hiddenTests: number;
}) {
  const rows = costRows(questions, () => 'all');
  const asked = rows.find((r) => r.reason === 'asked'), auto = rows.find((r) => r.reason === 'automatic');
  const session = medianCost(perSession), person = medianCost(perPerson);
  const missing = missingCostText(cost);
  const any = costUsd(cost) !== undefined;
  const checked = TUTOR_PRICES.map((p) => p.checked).sort().at(-1);
  return (
    <section className={ui.card} aria-labelledby="tutor-cost-title">
      <header className={ui.cardHead}>
        <div>
          <h2 id="tutor-cost-title" className={ui.cardTitle}>What does the tutor cost?</h2>
          <p className={ui.cardSub}>
            {any ? <>Estimated at list price for {cost.known} of {questions.length} questions{cost.noAi ? <>. {cost.noAi} used no AI ($0)</> : null}{missing ? <>. Left out: {missing}</> : null}</> : 'No costs yet: these questions came without token counts.'}
          </p>
        </div>
        <CsvButton id="tutor-questions" title="AI tutor: every question with its cost" rows={questions.length} csv={() => tableCsv(QUESTION_CSV, questions)} />
      </header>
      {any ? (
        <div className={ui.stats} style={{ margin: '12px 0' }}>
          <Stat label="Total" value={fmtUsd(cost.usd)} title={TUTOR_DEFS.cost} />
          <Stat label="Average question asked" value={each(asked)} title={`${TUTOR_DEFS.asked} ${asked?.known ?? 0} with a cost, ${fmtUsd(asked?.usd ?? 0)} in all.`} />
          <Stat label="Average automatic hint" value={each(auto)} title={`${TUTOR_DEFS.automatic} ${auto?.known ?? 0} with a cost, ${fmtUsd(auto?.usd ?? 0)} in all.`} />
          {perSession.length > 1 ? <Stat label="Median session" value={fmtUsd(session.usd)} title={`The middle session of ${session.n} with a cost.`} /> : null}
          {perPerson.length > 1 ? <Stat label="Median participant" value={fmtUsd(person.usd)} title={`The middle participant of ${person.n} with a cost.`} /> : null}
          <Stat label="Spent without an answer" value={fmtUsd(cost.noAnswerUsd)} title={TUTOR_DEFS.noAnswerCost} />
          <Stat label="Tokens in / out" value={`${cost.tokIn.toLocaleString()} / ${cost.tokOut.toLocaleString()}`} title={`${TUTOR_DEFS.tokens} ${cost.tokCached.toLocaleString()} of the input came from the cache.`} />
        </div>
      ) : null}
      {any ? (
        <p className={ui.note}>
          The bill itself is Google’s and can differ; within its free tier the tutor may cost nothing.{cost.tokCached ? ' Storage of cached text is not included.' : ''}{' '}
          <a className={ui.textLink} href={TUTOR_PRICES[0].source} target="_blank" rel="noreferrer">Prices</a> checked {checked}.
          {hiddenTests ? <> {hiddenTests} dev trial{hiddenTests === 1 ? ' is' : 's are'} not included: turn on “Show dev trials” to add {hiddenTests === 1 ? 'it' : 'them'}.</> : null}
        </p>
      ) : null}
    </section>
  );
}
