// Frozen datasets (C5): the live list under dashboard/frozen/ and the freeze action, written through
// src/data/frozen.ts. Like Change label, it stays hidden (readDenied) while the database refuses the read: the
// dashboard/ rules are not published yet. Fixture mode keeps frozen datasets in memory, in this tab only.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import type { Frozen } from '../data/dashboardRecords.ts';
import type { FreezeInput } from '../data/frozen.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { flagErrorMessage, isPermissionDenied } from '../flags/flagState.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/frozen.ts')]);
export const FIXTURE_AUTHOR = 'you (fixture, not saved)';

// ---- Fixture mode: an in-memory list shared by every mount in this tab -----------------------------------------
let memList: Frozen[] = [];
const memListeners = new Set<() => void>();
const memSubscribe = (l: () => void) => { memListeners.add(l); return () => { memListeners.delete(l); }; };
const memSnapshot = () => memList;
let memSeq = 0;

/** Fixture-mode freeze: the same id shape and record as the real writer, kept in memory (newest first). */
async function freezeInMemory(input: FreezeInput): Promise<string> {
  const now = new Date();
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const id = `${ymd}_-Fixture${String(++memSeq).padStart(12, '0')}`;
  const { dashboardVersion, rulesVersion, rawSha256, analysisCsv } = input;
  const rec: Frozen = { id, by: FIXTURE_AUTHOR, atMs: now.getTime(), dashboardVersion, rulesVersion, rawSha256, analysisCsv };
  memList = [rec, ...memList];
  memListeners.forEach((l) => l());
  return id;
}

export type FrozenStatus = 'off' | 'loading' | 'ready' | 'error';

export interface FrozenValue {
  mode: 'firebase' | 'fixture';
  status: FrozenStatus;
  /** Reading dashboard/frozen was refused (rules not published, or not a reader): hide the feature. */
  readDenied: boolean;
  error?: string;
  /** Newest first. */
  list: readonly Frozen[];
  email: string | null;
  /** Resolves with the new id once the server accepted it. */
  freeze(input: FreezeInput): Promise<string>;
}

interface Snap { uid: string; list: Frozen[]; error?: string; denied?: boolean }

export function useFrozen(): FrozenValue {
  const auth = useAuth();
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const mem = useSyncExternalStore(memSubscribe, memSnapshot);
  const [snap, setSnap] = useState<Snap | null>(null);
  const current = !USE_FIXTURES && snap && snap.uid === uid ? snap : null;

  useEffect(() => {
    if (USE_FIXTURES || !uid) return;
    let cancelled = false;
    let off: (() => void) | undefined;
    const fail = (err: unknown) => {
      if (cancelled) return;
      setSnap((prev) => ({ uid, list: prev?.uid === uid ? prev.list : [], error: flagErrorMessage(err), denied: isPermissionDenied(err) }));
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeFrozen }]) => {
        if (!cancelled) off = subscribeFrozen(getFirebase().db, (list) => { if (!cancelled) setSnap({ uid, list }); }, fail);
      },
      fail,
    );
    return () => { cancelled = true; off?.(); };
  }, [uid]);

  const freeze = useCallback(async (input: FreezeInput): Promise<string> => {
    if (USE_FIXTURES) return freezeInMemory(input);
    if (!email) throw new Error('Sign in to freeze a dataset.');
    try {
      const [{ getFirebase }, { writeFrozen }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to freeze a dataset.');
      return await writeFrozen(db, input, email);
    } catch (err) {
      throw new Error(isPermissionDenied(err)
        ? 'The database refused this (permission denied). Your email must be on the reader list, and the dashboard/ rules must be published.'
        : flagErrorMessage(err));
    }
  }, [email]);

  if (USE_FIXTURES) return { mode: 'fixture', status: 'ready', readDenied: false, list: mem, email: FIXTURE_AUTHOR, freeze };
  const status: FrozenStatus = !uid ? 'off' : !current ? 'loading' : current.error ? 'error' : 'ready';
  return {
    mode: 'firebase', status, readDenied: Boolean(current?.denied), list: current?.list ?? [], email, freeze,
    ...(current?.error ? { error: current.error } : {}),
  };
}
