// "Dev trial (auto)" badge with its reasons; renders nothing for study data unless `showStudy`.
import { decisionLabel, reasonsText, type StudyDecision } from '../model/studyFilter.ts';
import type { StudyFilterConfig } from '../model/types.ts';
import ui from './ui.module.css';

export function StudyBadge({ decision, config, showStudy = false, withReasons = true }: {
  decision: StudyDecision; config: StudyFilterConfig | null | undefined; showStudy?: boolean; withReasons?: boolean;
}) {
  if (decision.included && !showStudy) return null;
  const why = reasonsText(decision, config);
  return (
    <span style={{ whiteSpace: 'nowrap' }} title={why || undefined}>
      <span className={ui.tag}>{decisionLabel(decision)}</span>
      {withReasons && why ? <span style={{ color: 'var(--text-2)' }}> {why}</span> : null}
    </span>
  );
}
