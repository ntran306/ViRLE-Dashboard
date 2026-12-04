import { createContext, useContext } from 'react';
import { INITIAL_DATA_STATE, type DataState } from './dataState.ts';

export type { Connection, DataState, LiveStatus } from './dataState.ts';
export type { DataErrorKind } from './errors.ts';

export const DataContext = createContext<DataState>(INITIAL_DATA_STATE);

/**
 * The current data: `phase` loading | ready | error, the source label, and (since M2) `live`
 * (connection, offlineSinceMs, lastUpdateMs) and, on errors, `kind`.
 */
export function useData(): DataState {
  return useContext(DataContext);
}
