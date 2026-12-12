// Loads the researcher notes (dashboard/notes/, D2) live once signed in, and writes them through src/data/notes.ts.
// Same pattern as StatusProvider: fixture mode keeps notes in memory only (this tab), a denied read (rules not
// published) hides the notes box quietly, and a new note appears once the server accepted it.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import type { Note } from '../data/dashboardRecords.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { isPermissionDenied, type FlagsStatus } from '../flags/flagState.ts';
import { NotesContext, type NotesValue } from './NotesContext.ts';
import { noteProblem, notesErrorMessage } from './notesState.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/notes.ts')]);
const FIXTURE_AUTHOR = 'you (fixture, not saved)';
const NONE: ReadonlyMap<string, readonly Note[]> = new Map();

interface Snapshot { uid: string; notes: ReadonlyMap<string, readonly Note[]>; error?: string; denied?: boolean }

// Logged once per page load, dev builds only: the hidden box is otherwise silent.
let deniedLogged = false;
let memSeq = 0;

/** A push-id-shaped key for a fixture note (sorts by creation, like a real push id). */
const memId = (): string => `-fixture${String(Date.now()).padStart(8, '0').slice(-8)}${String(memSeq++).padStart(4, '0')}`.slice(0, 20);

export function NotesProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [mem, setMem] = useState<ReadonlyMap<string, readonly Note[]>>(NONE);
  const current = !USE_FIXTURES && snap && snap.uid === uid ? snap : null;
  const notes = USE_FIXTURES ? mem : current?.notes ?? NONE;
  const error = current?.error;
  const readDenied = !USE_FIXTURES && Boolean(current?.denied);
  const status: FlagsStatus = USE_FIXTURES ? 'ready' : !uid ? 'off' : !current ? 'loading' : error ? 'error' : 'ready';

  useEffect(() => {
    if (USE_FIXTURES || !uid) return;
    let cancelled = false;
    let off: (() => void) | undefined;
    const fail = (err: unknown) => {
      if (cancelled) return;
      const denied = isPermissionDenied(err);
      if (denied && import.meta.env.DEV && !deniedLogged) {
        deniedLogged = true;
        console.info('Notes: reading dashboard/notes/ was denied, so the notes box is hidden until database.rules.json is published.');
      }
      setSnap((prev) => ({ uid, notes: prev?.uid === uid ? prev.notes : NONE, error: notesErrorMessage(err), denied }));
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeAllNotes }]) => {
        if (cancelled) return;
        off = subscribeAllNotes(getFirebase().db, (all) => { if (!cancelled) setSnap({ uid, notes: all }); }, fail);
      },
      fail,
    );
    return () => {
      cancelled = true;
      off?.();
    };
  }, [uid]);

  const addNote = useCallback(async (runId: string, text: string) => {
    const why = noteProblem(text);
    if (why) throw new Error(why);
    if (USE_FIXTURES) {
      const note: Note = { id: memId(), text: text.trim(), by: FIXTURE_AUTHOR, atMs: Date.now() };
      setMem((prev) => new Map(prev).set(runId, [...(prev.get(runId) ?? []), note]));
      return;
    }
    if (!email) throw new Error('Sign in to add a note.');
    try {
      const [{ getFirebase }, { writeNote }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to add a note.');
      await writeNote(db, runId, text, email);
    } catch (err) {
      throw new Error(notesErrorMessage(err));
    }
  }, [email]);

  const value = useMemo<NotesValue>(() => ({
    mode: USE_FIXTURES ? 'fixture' : 'firebase', status, error, readDenied, notes, email: USE_FIXTURES ? FIXTURE_AUTHOR : email, addNote,
  }), [status, error, readDenied, notes, email, addNote]);

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}
