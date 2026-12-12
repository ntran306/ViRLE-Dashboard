// Loads the status overrides (dashboardStatus/) live once signed in, and writes them through
// src/data/statusOverrides.ts. Same pattern as FlagsProvider: fixture mode keeps overrides in memory only, a denied
// read hides the control quietly, and a pending write keeps the old value until the server confirmed it.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import type { StatusInput } from '../data/statusOverrides.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { isPermissionDenied, visibleFlags, type FlagsStatus } from '../flags/flagState.ts';
import type { StatusOverride } from '../model/statusOverride.ts';
import { StatusContext, type StatusValue } from './StatusContext.ts';
import { assertReason, statusErrorMessage } from './statusState.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/statusOverrides.ts')]);
const FIXTURE_AUTHOR = 'you (fixture, not saved)';
const NONE: ReadonlyMap<string, StatusOverride> = new Map();

interface Snapshot { uid: string; overrides: ReadonlyMap<string, StatusOverride>; error?: string; denied?: boolean }

// Logged once per page load, dev builds only: the hidden control is otherwise silent.
let deniedLogged = false;

/** The record fixture mode keeps for `input` (what the server would store). */
function fixtureRecord(input: StatusInput): StatusOverride {
  const note = input.note?.trim().slice(0, 200);
  const tail = { by: FIXTURE_AUTHOR, atMs: Date.now(), ...(note ? { note } : {}) };
  if (input.cleared) return { cleared: true, ...tail };
  return { status: input.status, ...tail };
}

export function StatusProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [mem, setMem] = useState<ReadonlyMap<string, StatusOverride>>(NONE);
  const current = !USE_FIXTURES && snap && snap.uid === uid ? snap : null;
  const server = USE_FIXTURES ? mem : current?.overrides ?? NONE;
  const error = current?.error;
  const readDenied = !USE_FIXTURES && Boolean(current?.denied);
  const status: FlagsStatus = USE_FIXTURES ? 'ready' : !uid ? 'off' : !current ? 'loading' : error ? 'error' : 'ready';
  const [pending, setPending] = useState<ReadonlyMap<string, StatusOverride | null>>(() => new Map());
  const serverRef = useRef(server);
  useEffect(() => { serverRef.current = server; }, [server]);
  const memHistory = useRef(new Map<string, StatusOverride[]>());
  const memListeners = useRef(new Map<string, Set<(e: StatusOverride[]) => void>>());

  useEffect(() => {
    if (USE_FIXTURES || !uid) return;
    let cancelled = false;
    let off: (() => void) | undefined;
    const fail = (err: unknown) => {
      if (cancelled) return;
      const denied = isPermissionDenied(err);
      if (denied && import.meta.env.DEV && !deniedLogged) {
        deniedLogged = true;
        console.info('Status: reading dashboardStatus/ was denied, so Set status is hidden until database.rules.json is published.');
      }
      setSnap((prev) => ({ uid, overrides: prev?.uid === uid ? prev.overrides : NONE, error: statusErrorMessage(err), denied }));
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeStatuses }]) => {
        if (cancelled) return;
        off = subscribeStatuses(getFirebase().db, (overrides) => { if (!cancelled) setSnap({ uid, overrides }); }, fail);
      },
      fail,
    );
    return () => {
      cancelled = true;
      off?.();
    };
  }, [uid]);

  const setStatus = useCallback(async (runId: string, input: StatusInput) => {
    // B1: every override (and every clear) carries a reason; the rules don't check it, so this is the last gate.
    assertReason(input);
    if (USE_FIXTURES) {
      const rec = fixtureRecord(input);
      setMem((prev) => new Map(prev).set(runId, rec));
      const list = [...(memHistory.current.get(runId) ?? []), rec];
      memHistory.current.set(runId, list);
      memListeners.current.get(runId)?.forEach((l) => l(list));
      return;
    }
    if (!email) throw new Error('Sign in to set a status.');
    const before = serverRef.current.get(runId) ?? null;
    setPending((p) => new Map(p).set(runId, before));
    try {
      const [{ getFirebase }, { writeStatus }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to set a status.');
      await writeStatus(db, runId, input, email);
    } catch (err) {
      throw new Error(statusErrorMessage(err));
    } finally {
      setPending((p) => {
        const next = new Map(p);
        next.delete(runId);
        return next;
      });
    }
  }, [email]);

  const watchHistory = useCallback((runId: string, onHistory: (e: StatusOverride[]) => void, onError: (m: string) => void) => {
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
      ([{ getFirebase }, { subscribeStatusHistory }]) => {
        if (!cancelled) off = subscribeStatusHistory(getFirebase().db, runId, onHistory, (err) => onError(statusErrorMessage(err)));
      },
      (err: unknown) => { if (!cancelled) onError(statusErrorMessage(err)); },
    );
    return () => { cancelled = true; off?.(); };
  }, [uid]);

  const overrides = useMemo(() => visibleFlags(server, pending), [server, pending]);
  const value = useMemo<StatusValue>(() => ({
    mode: USE_FIXTURES ? 'fixture' : 'firebase', status, error, readDenied, overrides, email: USE_FIXTURES ? FIXTURE_AUTHOR : email, setStatus, watchHistory,
  }), [status, error, readDenied, overrides, email, setStatus, watchHistory]);

  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}
