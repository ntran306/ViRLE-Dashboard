import { createContext, useContext } from 'react';
import type { FlagRecord } from '../data/flagRecord.ts';
import type { FlagInput } from '../data/flags.ts';
import type { FlagsMode, FlagsStatus } from './flagState.ts';

export interface FlagsValue {
  /** firebase = dashboardFlags/ in the database; fixture = kept in memory in this tab, never saved. */
  mode: FlagsMode;
  status: FlagsStatus;
  /** Why loading the flags failed (status 'error'). */
  error?: string;
  /** Reading dashboardFlags/ was refused (rules not published): show only the automatic label, no control. */
  readDenied: boolean;
  /** Flags by runId, as confirmed by the server (a pending write keeps the old value until it succeeds). */
  flags: ReadonlyMap<string, FlagRecord>;
  /** Signed-in email (firebase mode). */
  email: string | null;
  /** Writes the label of one run. Rejects with a readable Error; the label then stays as it was. */
  setFlag(runId: string, input: FlagInput): Promise<void>;
  /** Live history of one run, oldest first; returns unsubscribe. */
  watchHistory(runId: string, onHistory: (entries: FlagRecord[]) => void, onError: (message: string) => void): () => void;
}

const off: FlagsValue = {
  mode: 'firebase', status: 'off', readDenied: false, flags: new Map(), email: null,
  setFlag: () => Promise.reject(new Error('Sign in to change labels.')),
  watchHistory: () => () => {},
};

export const FlagsContext = createContext<FlagsValue>(off);

export function useFlags(): FlagsValue {
  return useContext(FlagsContext);
}
