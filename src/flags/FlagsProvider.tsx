// Loads the study / dev-trial flags (dashboardFlags/, PLAN.md §12) live once signed in, and writes them through
// src/data/flags.ts. Fixture mode keeps flags in memory only (nothing is saved anywhere). Missing flags are normal:
// a run without a flag gets the automatic rule.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import type { FlagRecord } from '../data/flagRecord.ts';
import type { FlagInput } from '../data/flags.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { FlagsContext, type FlagsValue } from './FlagsContext.ts';
import { flagErrorMessage, isPermissionDenied, visibleFlags, type FlagsStatus } from './flagState.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/flags.ts')]);
const FIXTURE_AUTHOR = 'you (fixture, not saved)';
const NONE: ReadonlyMap<string, FlagRecord> = new Map();

/** The latest snapshot of dashboardFlags/ for one signed-in user (a listener error keeps the last flags). */
interface Snapshot { uid: string; flags: ReadonlyMap<string, FlagRecord>; error?: string; denied?: boolean }

// Logged once per page load, dev builds only: the hidden control is otherwise silent.
let deniedLogged = false;

export function FlagsProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [memFlags, setMemFlags] = useState<ReadonlyMap<string, FlagRecord>>(NONE);
  const current = !USE_FIXTURES && snap && snap.uid === uid ? snap : null;
  const server = USE_FIXTURES ? memFlags : current?.flags ?? NONE;
  const error = current?.error;
  // Reading dashboardFlags/ refused: the flag rules aren't published yet. The UI then shows only the automatic label.
  const readDenied = !USE_FIXTURES && Boolean(current?.denied);
  const status: FlagsStatus = USE_FIXTURES ? 'ready' : !uid ? 'off' : !current ? 'loading' : error ? 'error' : 'ready';
  const [pending, setPending] = useState<ReadonlyMap<string, FlagRecord | null>>(() => new Map());
  const serverRef = useRef(server);
  useEffect(() => { serverRef.current = server; }, [server]);
  // Fixture mode: history in memory, with listeners per run.
  const memHistory = useRef(new Map<string, FlagRecord[]>());
  const memListeners = useRef(new Map<string, Set<(e: FlagRecord[]) => void>>());

  useEffect(() => {
    if (USE_FIXTURES || !uid) return;
    let cancelled = false;
    let off: (() => void) | undefined;
    const fail = (err: unknown) => {
      if (cancelled) return;
      const denied = isPermissionDenied(err);
      if (denied && import.meta.env.DEV && !deniedLogged) {
        deniedLogged = true;
        console.info('Flags: reading dashboardFlags/ was denied, so Change label is hidden until database.rules.json is published.');
      }
      setSnap((prev) => ({ uid, flags: prev?.uid === uid ? prev.flags : NONE, error: flagErrorMessage(err), denied }));
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeFlags }]) => {
        if (cancelled) return;
        off = subscribeFlags(getFirebase().db, (flags) => { if (!cancelled) setSnap({ uid, flags }); }, fail);
      },
      fail,
    );
    return () => {
      cancelled = true;
      off?.();
    };
  }, [uid]);

  const setFlag = useCallback(async (runId: string, input: FlagInput) => {
    if (USE_FIXTURES) {
      const note = input.note?.trim();
      const rec: FlagRecord = {
        devTrial: input.devTrial, by: FIXTURE_AUTHOR, atMs: Date.now(), ...(note ? { note: note.slice(0, 200) } : {}),
        ...(input.devTrial && input.reason ? { reason: input.reason } : {}),
      };
      setMemFlags((prev) => new Map(prev).set(runId, rec));
      const list = [...(memHistory.current.get(runId) ?? []), rec];
      memHistory.current.set(runId, list);
      memListeners.current.get(runId)?.forEach((l) => l(list));
      return;
    }
    if (!email) throw new Error('Sign in to change labels.');
    const before = serverRef.current.get(runId) ?? null;
    setPending((p) => new Map(p).set(runId, before));
    try {
      const [{ getFirebase }, { writeFlag }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to change labels.');
      await writeFlag(db, runId, input, email);
    } catch (err) {
      throw new Error(flagErrorMessage(err));
    } finally {
      setPending((p) => {
        const next = new Map(p);
        next.delete(runId);
        return next;
      });
    }
  }, [email]);

  const watchHistory = useCallback((runId: string, onHistory: (e: FlagRecord[]) => void, onError: (m: string) => void) => {
    if (USE_FIXTURES) {
      const set = memListeners.current.get(runId) ?? new Set();
      memListeners.current.set(runId, set.add(onHistory));
      onHistory(memHistory.current.get(runId) ?? []);
      return () => { set.delete(onHistory); };
    }
    if (!uid) return () => {};
    let cancelled = false;
    let off: (() => void) | undefined;
    loadFirebase().then(
      ([{ getFirebase }, { subscribeFlagHistory }]) => {
        if (!cancelled) off = subscribeFlagHistory(getFirebase().db, runId, onHistory, (err) => onError(flagErrorMessage(err)));
      },
      (err: unknown) => { if (!cancelled) onError(flagErrorMessage(err)); },
    );
    return () => { cancelled = true; off?.(); };
  }, [uid]);

  const flags = useMemo(() => visibleFlags(server, pending), [server, pending]);
  const value = useMemo<FlagsValue>(() => ({
    mode: USE_FIXTURES ? 'fixture' : 'firebase', status, error, readDenied, flags, email: USE_FIXTURES ? FIXTURE_AUTHOR : email, setFlag, watchHistory,
  }), [status, error, readDenied, flags, email, setFlag, watchHistory]);

  return <FlagsContext.Provider value={value}>{children}</FlagsContext.Provider>;
}
