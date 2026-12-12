// The published viewer summary (D5): the live dashboard/summary/latest and the publish action, written through
// src/data/summary.ts. Readers and viewers can both read it. Like Freeze dataset, the button stays hidden
// (readDenied) while the database refuses the read: the viewer rules are not published yet. Fixture mode keeps the
// summary in memory, in this tab only (and `npm run dev:viewer` fills it from the fixture, see fixtureSummary.ts).
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import type { PublishedSummary, SummaryInput } from '../data/summary.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { flagErrorMessage, isPermissionDenied } from '../flags/flagState.ts';
import { parseSummaryJson } from '../model/summary.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/summary.ts')]);
export const FIXTURE_AUTHOR = 'you (fixture, not saved)';

// ---- Fixture mode: one in-memory summary shared by every mount in this tab ---------------------------------------
let memLatest: PublishedSummary | null = null;
const memListeners = new Set<() => void>();
const memSubscribe = (l: () => void) => { memListeners.add(l); return () => { memListeners.delete(l); }; };
const memSnapshot = () => memLatest;

/** Fixture mode: sets the in-memory summary (the publish button, and dev:viewer's fixture summary). */
export function setFixtureSummary(input: SummaryInput, by = FIXTURE_AUTHOR, atMs = Date.now()): string {
  const body = parseSummaryJson(input.json);
  if (!body) throw new Error('Not a summary (schema 1).');
  memLatest = { by, atMs, dashboardVersion: input.dashboardVersion, rulesVersion: input.rulesVersion, body };
  memListeners.forEach((l) => l());
  return `-Fixture${String(atMs).padStart(12, '0')}`;
}

export type SummaryStatus = 'off' | 'loading' | 'ready' | 'error';

export interface SummaryValue {
  mode: 'firebase' | 'fixture';
  status: SummaryStatus;
  /** Reading dashboard/summary was refused (rules not published, or on neither list). */
  readDenied: boolean;
  error?: string;
  /** null = never published. */
  latest: PublishedSummary | null;
  email: string | null;
  /** Resolves with the history id once the server accepted it. */
  publish(input: SummaryInput): Promise<string>;
}

interface Snap { uid: string; latest: PublishedSummary | null; error?: string; denied?: boolean }

export function useSummary(): SummaryValue {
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
      setSnap((prev) => ({ uid, latest: prev?.uid === uid ? prev.latest : null, error: flagErrorMessage(err), denied: isPermissionDenied(err) }));
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeSummary }]) => {
        if (!cancelled) off = subscribeSummary(getFirebase().db, (latest) => { if (!cancelled) setSnap({ uid, latest }); }, fail);
      },
      fail,
    );
    return () => { cancelled = true; off?.(); };
  }, [uid]);

  const publish = useCallback(async (input: SummaryInput): Promise<string> => {
    if (USE_FIXTURES) return setFixtureSummary(input);
    if (!email) throw new Error('Sign in to publish the summary.');
    try {
      const [{ getFirebase }, { writeSummary }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to publish the summary.');
      return await writeSummary(db, input, email);
    } catch (err) {
      throw new Error(isPermissionDenied(err)
        ? 'The database refused this (permission denied). Your email must be on the reader list, and the viewer rules must be published.'
        : flagErrorMessage(err));
    }
  }, [email]);

  if (USE_FIXTURES) return { mode: 'fixture', status: 'ready', readDenied: false, latest: mem, email: FIXTURE_AUTHOR, publish };
  const status: SummaryStatus = !uid ? 'off' : !current ? 'loading' : current.error ? 'error' : 'ready';
  return {
    mode: 'firebase', status, readDenied: Boolean(current?.denied), latest: current?.latest ?? null, email, publish,
    ...(current?.error ? { error: current.error } : {}),
  };
}
