import { createContext, useContext } from 'react';
import type { StatusInput } from '../data/statusOverrides.ts';
import type { FlagsMode, FlagsStatus } from '../flags/flagState.ts';
import type { StatusOverride } from '../model/statusOverride.ts';

export interface StatusValue {
  /** firebase = dashboardStatus/ in the database; fixture = kept in memory in this tab, never saved. */
  mode: FlagsMode;
  status: FlagsStatus;
  /** Why loading the overrides failed (status 'error'). */
  error?: string;
  /** Reading dashboardStatus/ was refused (rules not published): computed values only, no control. */
  readDenied: boolean;
  /** Overrides by runId (cleared ones included), as confirmed by the server. */
  overrides: ReadonlyMap<string, StatusOverride>;
  /** Signed-in email (firebase mode). */
  email: string | null;
  /** Sets or clears the override of one run. Rejects with a readable Error; nothing changes then. */
  setStatus(runId: string, input: StatusInput): Promise<void>;
  /** Live history of one run, oldest first; returns unsubscribe. */
  watchHistory(runId: string, onHistory: (entries: StatusOverride[]) => void, onError: (message: string) => void): () => void;
}

const off: StatusValue = {
  mode: 'firebase', status: 'off', readDenied: false, overrides: new Map(), email: null,
  setStatus: () => Promise.reject(new Error('Sign in to set a status.')),
  watchHistory: () => () => {},
};

export const StatusContext = createContext<StatusValue>(off);

export function useStatusOverrides(): StatusValue {
  return useContext(StatusContext);
}
