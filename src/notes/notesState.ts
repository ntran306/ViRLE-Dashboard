// Pure helpers behind the researcher-notes UI (D2): whether a note can be added, error text, the draft check. No
// React, no Firebase (the record limits come from src/data/dashboardRecords.ts, which has no Firebase import).
import { NOTE_TEXT_MAX } from '../data/dashboardRecords.ts';
import { editBlocker, isPermissionDenied, type BlockerWords, type EditContext } from '../flags/flagState.ts';

const NOTE_WORDS: BlockerWords = {
  signIn: 'Sign in to add a note.',
  failed: 'Notes could not be loaded, so none can be added.',
  loading: 'Loading notes…',
  offline: 'Offline: notes can be added once the connection is back.',
};

/** Why a note can't be added right now, or null when it can (same conditions as the flag and status controls). */
export function noteEditBlocker(c: EditContext): string | null {
  return editBlocker(c, NOTE_WORDS);
}

/** A readable message for a failed notes read or write. */
export function notesErrorMessage(err: unknown): string {
  if (isPermissionDenied(err)) {
    return 'The database refused this (permission denied). Your email must be on the reader list, and the notes rules must be published.';
  }
  const message = err instanceof Error ? err.message : String(err);
  return message || 'Unknown error.';
}

/** Why `text` can't be saved as a note, or null when it can (1–1000 characters once trimmed, as the rules require). */
export function noteProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return 'Write the note first.';
  if (t.length > NOTE_TEXT_MAX) return `A note is at most ${NOTE_TEXT_MAX} characters.`;
  return null;
}
