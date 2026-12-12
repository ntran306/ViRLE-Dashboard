import { useMemo } from 'react';
import { useFlags } from '../flags/FlagsContext.ts';
import { flowCounts, type FlowCounts } from '../model/flow.ts';
import type { Analysis } from '../state/analysis.ts';
import { useSurveys } from '../surveys/SurveysContext.ts';

/**
 * The V26 flow counts of an analysis, with the live flags' exclusion reasons and the active survey datasets' IDs
 * (Enrolled ∪ survey IDs, and the "Surveys only" note, §5.3). Memoized in flowCounts.
 */
export function useFlowCounts(a: Analysis): FlowCounts {
  const { flags } = useFlags();
  const { flowIds } = useSurveys();
  return useMemo(() => flowCounts(a, flags, flowIds), [a, flags, flowIds]);
}
