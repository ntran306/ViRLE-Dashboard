// Researcher notes on a session (D2). One of the writing files listed in src/data/readOnly.test.ts; it writes ONLY
// notes:
//   dashboard/notes/<runId>/<noteId>   a write-once note { text, by, atMs }
// in one root update(). push() is called without a value, only to generate the note id. A note is never edited or
// deleted: a correction is a new note. No set / remove / transactions / onDisconnect; database.rules.json refuses
// anything else (and a note on a run that is not in the study data).
import { onValue, push, ref, serverTimestamp, update, type Database } from 'firebase/database';
import { NOTE_TEXT_MAX, parseAllNotes, parseNotes, PUSH_ID, RUN_ID, type Note } from './dashboardRecords.ts';

export const NOTES_PATH = 'dashboard/notes';

/** The record written for `text` by `email`; atMs is the server's clock (the rules require `atMs == now`). */
export function noteValue(text: string, email: string): Record<string, unknown> {
  const t = text.trim();
  if (!t) throw new Error('The note is empty.');
  if (t.length > NOTE_TEXT_MAX) throw new Error(`The note is longer than ${NOTE_TEXT_MAX} characters.`);
  return { text: t, by: email, atMs: serverTimestamp() };
}

/** The one path of a note write. Throws on an unsafe key. */
export function notePaths(runId: string, noteId: string): [string] {
  if (!RUN_ID.test(runId)) throw new Error(`Not a valid run id: ${runId}`);
  if (!PUSH_ID.test(noteId)) throw new Error(`Not a valid note id: ${noteId}`);
  return [`${NOTES_PATH}/${runId}/${noteId}`];
}

/**
 * Adds a note to `runId` as the signed-in `email`. Resolves with the note id once the server accepted it; rejects
 * with the server's error (e.g. PERMISSION_DENIED) otherwise, and then nothing was written.
 */
export async function writeNote(db: Database, runId: string, text: string, email: string): Promise<string> {
  if (!email) throw new Error('Sign in to add a note.');
  if (!RUN_ID.test(runId)) throw new Error(`Not a valid run id: ${runId}`);
  const value = noteValue(text, email);
  const noteId = push(ref(db, `${NOTES_PATH}/${runId}`)).key;
  if (!noteId) throw new Error('Could not create a note id.');
  const [notePath] = notePaths(runId, noteId);
  await update(ref(db), { [notePath]: value });
  return noteId;
}

/** Live notes of one run, oldest first. */
export function subscribeNotes(db: Database, runId: string, onNotes: (notes: Note[]) => void, onError: (err: Error) => void): () => void {
  if (!RUN_ID.test(runId)) {
    onNotes([]);
    return () => {};
  }
  return onValue(ref(db, `${NOTES_PATH}/${runId}`), (snap) => onNotes(parseNotes(snap.val())), onError);
}

/** Live notes of every run, keyed by runId (for note counts in tables). */
export function subscribeAllNotes(db: Database, onNotes: (notes: Map<string, Note[]>) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, NOTES_PATH), (snap) => onNotes(parseAllNotes(snap.val())), onError);
}
