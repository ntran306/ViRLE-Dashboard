import { createContext, useContext } from 'react';
import type { FlagsMode, FlagsStatus } from '../flags/flagState.ts';
import type { LabelAssignHistory, LabelData, LabelDefInput } from '../model/labels.ts';

export interface LabelsValue {
  /** firebase = dashboard/labelDefs + sessionLabels in the database; fixture = kept in memory in this tab, never saved. */
  mode: FlagsMode;
  status: FlagsStatus;
  /** Why loading the labels failed (status 'error'). */
  error?: string;
  /** Reading the label nodes was refused (rules not published, or not a reader): everything label-related is hidden. */
  readDenied: boolean;
  /** True when labels can be shown (and filtered on): loaded, readable. Every label control is hidden otherwise. */
  visible: boolean;
  /** Defs and assignments as confirmed by the server (a pending write keeps the old value until it succeeds). */
  data: LabelData;
  /** Signed-in email (firebase mode). */
  email: string | null;
  /** Creates (`labelId` undefined) or edits a def; resolves with its id. Rejects with a readable Error; nothing changes then. */
  saveDef(labelId: string | undefined, input: LabelDefInput): Promise<string>;
  /** Switches a label on or off for one session. Rejects with a readable Error; nothing changes then. */
  setLabel(runId: string, labelId: string, on: boolean, note?: string): Promise<void>;
  /** Live label history of one session, oldest first; returns unsubscribe. */
  watchHistory(runId: string, onHistory: (entries: LabelAssignHistory[]) => void, onError: (message: string) => void): () => void;
}

const EMPTY = { defs: new Map(), assigns: new Map() };
const off: LabelsValue = {
  mode: 'firebase', status: 'off', readDenied: false, visible: false, data: EMPTY, email: null,
  saveDef: () => Promise.reject(new Error('Sign in to edit labels.')),
  setLabel: () => Promise.reject(new Error('Sign in to change labels.')),
  watchHistory: () => () => {},
};

export const LabelsContext = createContext<LabelsValue>(off);

export function useLabels(): LabelsValue {
  return useContext(LabelsContext);
}
