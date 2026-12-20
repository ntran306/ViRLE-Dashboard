// Loads the custom labels (dashboard/labelDefs + dashboard/sessionLabels, PLAN §14) live once signed in, and writes
// them through src/data/labels.ts. Same pattern as FlagsProvider / StatusProvider: fixture mode keeps everything in
// memory only, a denied read hides every label control quietly (no error text), and a pending write keeps the old
// value until the server confirmed it. The client-only limits (≤ 50 defs, ≤ 15 labels per session, unique names) are
// checked here before anything is written.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { useData } from '../data/useData.ts';
import { isPermissionDenied, type FlagsStatus } from '../flags/flagState.ts';
import {
  assignProblem, labelDefProblem, normalizeLabelName, type LabelAssign, type LabelAssignHistory, type LabelData, type LabelDef, type LabelDefInput,
} from '../model/labels.ts';
import { LabelsContext, type LabelsValue } from './LabelsContext.ts';
import { assignKey, demoLabelData, labelErrorMessage, visibleLabels } from './labelState.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/labels.ts')]);
const FIXTURE_AUTHOR = 'you (fixture, not saved)';
const EMPTY: LabelData = { defs: new Map(), assigns: new Map() };
/** `VITE_FIXTURE_LABELS=1` (npm run dev:labels): fixture mode starts with 10 demo labels on 60 sessions. */
const DEMO = USE_FIXTURES && import.meta.env.VITE_FIXTURE_LABELS === '1';

interface Snapshot { uid: string; defs?: Map<string, LabelDef>; assigns?: Map<string, Map<string, LabelAssign>>; error?: string; denied?: boolean }

// Fixture mode: ids of defs created in this tab (20 characters, like a push id).
let memIds = 0;
// Logged once per page load, dev builds only: the hidden controls are otherwise silent.
let deniedLogged = false;

export function LabelsProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const data = useData();
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  // Fixture mode: null until the first write (then the demo set or nothing, plus every write in this tab).
  const [mem, setMem] = useState<LabelData | null>(null);
  const dataset = data.phase === 'ready' ? data.dataset : null;
  const seed = useMemo(() => (DEMO && dataset ? demoLabelData(dataset.sessions.map((s) => s.runId), dataset.loadedAtMs) : EMPTY), [dataset]);
  const current = !USE_FIXTURES && snap && snap.uid === uid ? snap : null;
  const serverData = useMemo<LabelData>(
    () => (USE_FIXTURES ? mem ?? seed : current?.defs && current.assigns ? { defs: current.defs, assigns: current.assigns } : EMPTY),
    [mem, seed, current],
  );
  const error = current?.error;
  const readDenied = !USE_FIXTURES && Boolean(current?.denied);
  const loaded = Boolean(current?.defs && current.assigns);
  const status: FlagsStatus = USE_FIXTURES ? 'ready' : !uid ? 'off' : error ? 'error' : !loaded ? 'loading' : 'ready';
  const [pendingDefs, setPendingDefs] = useState<ReadonlyMap<string, LabelDef | null>>(() => new Map());
  const [pendingAssigns, setPendingAssigns] = useState<ReadonlyMap<string, LabelAssign | null>>(() => new Map());
  const view = useMemo(() => visibleLabels(serverData, pendingDefs, pendingAssigns), [serverData, pendingDefs, pendingAssigns]);
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  const memHistory = useRef(new Map<string, LabelAssignHistory[]>());
  const memListeners = useRef(new Map<string, Set<(e: LabelAssignHistory[]) => void>>());

  useEffect(() => {
    if (USE_FIXTURES || !uid) return;
    let cancelled = false;
    const offs: (() => void)[] = [];
    const fail = (err: unknown) => {
      if (cancelled) return;
      const denied = isPermissionDenied(err);
      if (denied && import.meta.env.DEV && !deniedLogged) {
        deniedLogged = true;
        console.info('Labels: reading dashboard/labelDefs was denied, so custom labels are hidden until database.rules.json is published.');
      }
      setSnap((prev) => ({ ...(prev?.uid === uid ? prev : {}), uid, error: labelErrorMessage(err), denied }));
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeLabelDefs, subscribeSessionLabels }]) => {
        if (cancelled) return;
        const { db } = getFirebase();
        offs.push(subscribeLabelDefs(db, (defs) => { if (!cancelled) setSnap((prev) => ({ ...(prev?.uid === uid ? prev : {}), uid, defs, error: undefined, denied: false })); }, fail));
        offs.push(subscribeSessionLabels(db, (assigns) => { if (!cancelled) setSnap((prev) => ({ ...(prev?.uid === uid ? prev : {}), uid, assigns, error: undefined, denied: false })); }, fail));
      },
      fail,
    );
    return () => {
      cancelled = true;
      for (const off of offs) off();
    };
  }, [uid]);

  const saveDef = useCallback(async (labelId: string | undefined, input: LabelDefInput): Promise<string> => {
    const why = labelDefProblem(input, viewRef.current.defs, labelId);
    if (why) throw new Error(why);
    if (USE_FIXTURES) {
      const id = labelId ?? `-Omem${String(++memIds).padStart(15, '0')}`;
      const description = input.description?.trim();
      const rec: LabelDef = { name: normalizeLabelName(input.name), color: input.color, archived: input.archived, by: FIXTURE_AUTHOR, atMs: Date.now(), ...(description ? { description } : {}) };
      setMem((prev) => {
        const base = prev ?? seed;
        return { defs: new Map(base.defs).set(id, rec), assigns: base.assigns };
      });
      return id;
    }
    if (!email) throw new Error('Sign in to edit labels.');
    const key = labelId ?? '';
    if (labelId) setPendingDefs((p) => new Map(p).set(key, viewRef.current.defs.get(key) ?? null));
    try {
      const [{ getFirebase }, { saveLabelDef }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to edit labels.');
      return await saveLabelDef(db, labelId, input, email);
    } catch (err) {
      throw new Error(labelErrorMessage(err));
    } finally {
      if (labelId) setPendingDefs((p) => { const next = new Map(p); next.delete(key); return next; });
    }
  }, [email, seed]);

  const setLabel = useCallback(async (runId: string, labelId: string, on: boolean, note?: string): Promise<void> => {
    const why = assignProblem(runId, labelId, on, viewRef.current);
    if (why) throw new Error(why);
    if (USE_FIXTURES) {
      const n = note?.trim().slice(0, 200);
      const rec: LabelAssign = { on, by: FIXTURE_AUTHOR, atMs: Date.now(), ...(n ? { note: n } : {}) };
      setMem((prev) => {
        const base = prev ?? seed;
        const assigns = new Map(base.assigns);
        assigns.set(runId, new Map(assigns.get(runId) ?? []).set(labelId, rec));
        return { defs: base.defs, assigns };
      });
      const list = [...(memHistory.current.get(runId) ?? []), { labelId, ...rec }];
      memHistory.current.set(runId, list);
      memListeners.current.get(runId)?.forEach((l) => l(list));
      return;
    }
    if (!email) throw new Error('Sign in to change labels.');
    const key = assignKey(runId, labelId);
    setPendingAssigns((p) => new Map(p).set(key, viewRef.current.assigns.get(runId)?.get(labelId) ?? null));
    try {
      const [{ getFirebase }, { setSessionLabel }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== email) throw new Error('Sign in to change labels.');
      await setSessionLabel(db, runId, labelId, on, email, note);
    } catch (err) {
      throw new Error(labelErrorMessage(err));
    } finally {
      setPendingAssigns((p) => { const next = new Map(p); next.delete(key); return next; });
    }
  }, [email, seed]);

  const watchHistory = useCallback((runId: string, onHistory: (e: LabelAssignHistory[]) => void, onError: (m: string) => void) => {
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
      ([{ getFirebase }, { subscribeSessionLabelHistory }]) => {
        if (!cancelled) off = subscribeSessionLabelHistory(getFirebase().db, runId, onHistory, (err) => onError(labelErrorMessage(err)));
      },
      (err: unknown) => { if (!cancelled) onError(labelErrorMessage(err)); },
    );
    return () => { cancelled = true; off?.(); };
  }, [uid]);

  const value = useMemo<LabelsValue>(() => ({
    mode: USE_FIXTURES ? 'fixture' : 'firebase', status, error, readDenied, visible: status === 'ready' && !readDenied,
    data: view, email: USE_FIXTURES ? FIXTURE_AUTHOR : email, saveDef, setLabel, watchHistory,
  }), [status, error, readDenied, view, email, saveDef, setLabel, watchHistory]);

  return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>;
}
