// Dev-trial rows in per-session tables (Sessions, V6, V14, data checks): with "Show dev trials" on, a dev trial's row
// is muted and its participant carries a FlaskConical (DevTrialMark). With the toggle off nothing is marked:
// dev trials are not in the data then.
import { useMemo } from 'react';
import { decisionLabel, reasonsText } from '../model/studyFilter.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import ui from './ui.module.css';

export interface DevTrials {
  /** Why this run is a dev trial ("before 2026-11-30, editor run"), or null for study data / toggle off. */
  reason: (runId: string) => string | null;
  /** The muted-row class for a dev trial, else undefined. */
  rowClass: (runId: string) => string | undefined;
}

export function useDevTrials(): DevTrials {
  const a = useAnalysis();
  return useMemo(() => {
    const on = a.filters.dev;
    const reason = (runId: string): string | null => {
      if (!on) return null;
      const d = a.study(runId);
      return d.included ? null : reasonsText(d, a.config.studyFilter) || decisionLabel(d);
    };
    return { reason, rowClass: (runId) => (reason(runId) === null ? undefined : ui.devRow) };
  }, [a]);
}
