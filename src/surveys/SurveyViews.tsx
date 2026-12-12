// Survey scores next to participants (D4): the session page's "Surveys" block, and the Sessions page's column
// picker (the columns themselves: useSurveyColumns.ts).
import { ClipboardList } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import ui from '../components/ui.module.css';
import { usePopoverClose } from '../components/usePopoverClose.ts';
import { fmtScore, participantScores, type ScoreColumn } from '../model/surveyScores.ts';
import type { Session } from '../model/types.ts';
import { useLinkTo } from '../state/url.ts';
import { useSurveys } from './SurveysContext.ts';
import styles from './surveys.module.css';

/** The session page's block: the participant's scores in each dataset in use. Nothing when no dataset is in use. */
export function SurveyScoresBlock({ session }: { session: Session }) {
  const { active } = useSurveys();
  const to = useLinkTo();
  const blocks = useMemo(() => participantScores(active, session.participantId), [active, session.participantId]);
  if (!blocks.length) return null;
  return (
    <section className={styles.block} aria-labelledby="survey-block">
      <h2 id="survey-block" className={ui.sectionTitle}>Surveys</h2>
      <div className={styles.blockGrid}>
        {blocks.map((b) => (
          <div key={b.datasetId} className={styles.instrument}>
            <h3 title={b.datasetName}>{b.instrument}</h3>
            {b.matched ? (
              <dl className={styles.scores}>
                {b.cells.map((c) => <div key={c.column.key} style={{ display: 'contents' }}><dt>{c.column.label}</dt><dd>{fmtScore(c.value)}</dd></div>)}
              </dl>
            ) : <p className={ui.meta}>No {b.instrument} row for {session.participantId}.</p>}
          </div>
        ))}
      </div>
      <p className={ui.note}><Link to={to('/surveys')} className={ui.textLink}>Surveys</Link> · matched on the participant ID</p>
    </section>
  );
}

/** The Sessions page's "Survey columns" menu: one checkbox per score column of the datasets in use. */
export function ScorePicker({ all, picked, toggle }: { all: readonly ScoreColumn[]; picked: ReadonlySet<string>; toggle: (id: string, on: boolean) => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  usePopoverClose(menu);
  const shown = all.filter((c) => picked.has(c.id)).length;
  return (
    <details ref={menu} className={styles.picker} data-popover>
      <summary title="Show survey score columns (datasets in use)"><Icon icon={ClipboardList} />Survey columns{shown ? ` (${shown})` : ''}</summary>
      <div className={styles.pickerPanel}>
        {all.map((c, i) => {
          const head = i === 0 || all[i - 1].instrument !== c.instrument ? <div className={styles.pickerGroup}>{c.instrument}</div> : null;
          return (
            <div key={c.id}>
              {head}
              <label><input type="checkbox" checked={picked.has(c.id)} onChange={(e) => toggle(c.id, e.currentTarget.checked)} />{c.label}</label>
            </div>
          );
        })}
      </div>
    </details>
  );
}
