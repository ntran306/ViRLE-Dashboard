import { createContext, useContext } from 'react';
import type { Dataset } from '../model/index.ts';

export type DataState =
  | { phase: 'loading'; source?: string }
  | { phase: 'ready'; source: string; dataset: Dataset }
  | { phase: 'error'; source?: string; error: Error };

export const DataContext = createContext<DataState>({ phase: 'loading' });

export function useData(): DataState {
  return useContext(DataContext);
}
