import { createContext, useContext } from 'react';
import type { Note } from '../data/dashboardRecords.ts';
import type { FlagsMode, FlagsStatus } from '../flags/flagState.ts';

export interface NotesValue {
  /** firebase = dashboard/notes/ in the database; fixture = kept in memory in this tab, never saved. */
  mode: FlagsMode;
  status: FlagsStatus;
  /** Why loading the notes failed (status 'error'). */
  error?: string;
  /** Reading dashboard/notes/ was refused (rules not published): no notes box, no notes in the exports. */
  readDenied: boolean;
  /** Every run's notes, oldest first, as confirmed by the server. */
  notes: ReadonlyMap<string, readonly Note[]>;
  /** Signed-in email (firebase mode). */
  email: string | null;
  /** Adds a note to one run. Rejects with a readable Error; nothing is written then. */
  addNote(runId: string, text: string): Promise<void>;
}

const NONE: ReadonlyMap<string, readonly Note[]> = new Map();

const off: NotesValue = {
  mode: 'firebase', status: 'off', readDenied: false, notes: NONE, email: null,
  addNote: () => Promise.reject(new Error('Sign in to add a note.')),
};

export const NotesContext = createContext<NotesValue>(off);

export function useNotes(): NotesValue {
  return useContext(NotesContext);
}
