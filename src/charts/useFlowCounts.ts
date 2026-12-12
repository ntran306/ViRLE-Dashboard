import { useMemo } from 'react';
import { useFlags } from '../flags/FlagsContext.ts';
import { flowCounts, type FlowCounts } from '../model/flow.ts';
import type { Analysis } from '../state/analysis.ts';

/** The V26 flow counts of an analysis, with the live flags' exclusion reasons (memoized in flowCounts). */
export function useFlowCounts(a: Analysis): FlowCounts {
  const { flags } = useFlags();
  return useMemo(() => flowCounts(a, flags), [a, flags]);
}
