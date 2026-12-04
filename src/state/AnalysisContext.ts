import { createContext, useContext } from 'react';
import type { Analysis } from './analysis.ts';

export const AnalysisContext = createContext<Analysis | null>(null);

/** The filtered data + lazily computed aggregates. Only valid under <Layout> once data is ready. */
export function useAnalysis(): Analysis {
  const a = useContext(AnalysisContext);
  if (!a) throw new Error('useAnalysis() outside a ready <Layout>');
  return a;
}
