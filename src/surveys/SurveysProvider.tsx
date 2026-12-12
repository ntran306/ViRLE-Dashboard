// Loads the survey datasets (dashboard/surveys) and the active pointers (dashboard/surveyActive) live once signed in,
// and writes them through src/data/surveys.ts (D4). Same pattern as NotesProvider, plus a browser copy:
//   - firebase: the last snapshot is cached in IndexedDB (surveyCache.ts) and shown first, then replaced live;
//   - read refused (rules not published): the cache is dropped and uploads are kept in this browser only (IndexedDB),
//     labelled "not saved";
//   - fixtures: everything in memory in this tab.
// "Archive" hides a dataset in this browser (localStorage): the rules have no archive node, and nothing is deleted.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext.ts';
import { USE_FIXTURES } from '../data/index.ts';
import { isPermissionDenied, type FlagsStatus } from '../flags/flagState.ts';
import type { SurveyDataset, SurveyDatasetDraft } from '../model/survey.ts';
import { activeSurveys, surveyFlowIds } from '../model/surveyScores.ts';
import { clearSurveyCache, readSurveyCache, writeSurveyCache, type CachedPointer } from './surveyCache.ts';
import { SurveysContext, type SurveysValue } from './SurveysContext.ts';
import {
  EMPTY_SIDE, localDatasetId, mergeSurveys, readArchived, surveysErrorMessage, writeArchived, type SurveySide,
} from './surveyState.ts';

const loadFirebase = () => Promise.all([import('../data/firebase.ts'), import('../data/surveys.ts')]);
const FIXTURE_AUTHOR = 'you (fixture, not saved)';

interface ServerSnap extends Partial<SurveySide> { uid: string; cached: boolean; error?: string; denied?: boolean }

let deniedLogged = false;

export function SurveysProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const email = auth.status === 'signed-in' ? auth.user.email : null;
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const [server, setServer] = useState<ServerSnap | null>(null);
  /** This browser's side; `dirty` = changed here, to be written to IndexedDB. */
  const [local, setLocal] = useState<{ uid: string | null; side: SurveySide; dirty?: boolean }>({ uid: null, side: EMPTY_SIDE });
  const [archived, setArchivedSet] = useState<ReadonlySet<string>>(() => (USE_FIXTURES ? new Set() : readArchived()));

  const current = !USE_FIXTURES && server && server.uid === uid ? server : null;
  const readDenied = Boolean(current?.denied);
  const localSide = USE_FIXTURES || local.uid === uid ? local.side : EMPTY_SIDE;
  const serverDatasets = current && !current.error ? current.datasets : undefined;
  const serverPointers = current && !current.error ? current.pointers : undefined;
  const status: FlagsStatus = USE_FIXTURES ? 'ready' : !uid ? 'off' : current?.error ? 'error' : !current || current.cached ? 'loading' : 'ready';
  const storage = USE_FIXTURES || readDenied ? 'browser' : 'database';

  useEffect(() => {
    if (USE_FIXTURES || !uid) return;
    let cancelled = false;
    const offs: (() => void)[] = [];
    readSurveyCache(`server:${uid}`).then((c) => {
      if (cancelled || !c) return;
      setServer((prev) => (prev?.uid === uid && !prev.cached ? prev : { uid, cached: true, datasets: new Map(c.datasets), pointers: new Map(c.pointers) }));
    });
    readSurveyCache(`local:${uid}`).then((c) => {
      if (!cancelled) setLocal({ uid, side: c ? { datasets: new Map(c.datasets), pointers: new Map(c.pointers) } : EMPTY_SIDE });
    });
    const fail = (err: unknown) => {
      if (cancelled) return;
      const denied = isPermissionDenied(err);
      if (denied) {
        void clearSurveyCache(`server:${uid}`);
        if (import.meta.env.DEV && !deniedLogged) {
          deniedLogged = true;
          console.info('Surveys: reading dashboard/surveys was denied, so uploads stay in this browser until database.rules.json is published.');
        }
      }
      setServer({ uid, cached: false, error: surveysErrorMessage(err), denied });
    };
    loadFirebase().then(
      ([{ getFirebase }, { subscribeSurveys, subscribeActiveSurveys }]) => {
        if (cancelled) return;
        const { db } = getFirebase();
        let datasets: Map<string, SurveyDataset> | undefined;
        let pointers: Map<string, CachedPointer> | undefined;
        const publish = () => {
          if (cancelled || !datasets || !pointers) return;
          setServer({ uid, cached: false, datasets, pointers });
          void writeSurveyCache(`server:${uid}`, datasets, pointers);
        };
        offs.push(subscribeSurveys(db, (m) => { datasets = m; publish(); }, fail));
        offs.push(subscribeActiveSurveys(db, (p) => { pointers = p; publish(); }, fail));
      },
      fail,
    );
    return () => {
      cancelled = true;
      for (const off of offs) off();
    };
  }, [uid]);

  // This browser's side: memory with fixtures, IndexedDB (per account) otherwise.
  const updateLocal = useCallback((change: (s: SurveySide) => SurveySide) => {
    setLocal((prev) => ({ uid, side: change(USE_FIXTURES || prev.uid === uid ? prev.side : EMPTY_SIDE), dirty: true }));
  }, [uid]);
  useEffect(() => {
    if (!USE_FIXTURES && local.dirty && local.uid) void writeSurveyCache(`local:${local.uid}`, local.side.datasets, local.side.pointers);
  }, [local]);

  const merged = useMemo(
    () => mergeSurveys(serverDatasets && serverPointers ? { datasets: serverDatasets, pointers: serverPointers } : null, localSide),
    [serverDatasets, serverPointers, localSide],
  );
  const active = useMemo(() => activeSurveys(merged.datasets, merged.pointers), [merged]);
  const flowIds = useMemo(() => surveyFlowIds(active), [active]);
  const author = USE_FIXTURES ? FIXTURE_AUTHOR : email;

  const save = useCallback(async (draft: SurveyDatasetDraft): Promise<string> => {
    if (!author) throw new Error('Sign in to upload a survey.');
    if (storage === 'browser') {
      const id = localDatasetId(Date.now());
      updateLocal((s) => ({ ...s, datasets: new Map(s.datasets).set(id, { ...draft, by: author, atMs: Date.now() }) }));
      return id;
    }
    try {
      const [{ getFirebase }, { saveSurvey }] = await loadFirebase();
      const { auth: fbAuth, db } = getFirebase();
      if (!fbAuth.currentUser || fbAuth.currentUser.email !== author) throw new Error('Sign in to upload a survey.');
      return await saveSurvey(db, draft, author);
    } catch (err) {
      throw new Error(surveysErrorMessage(err));
    }
  }, [author, storage, updateLocal]);

  const setActive = useCallback(async (instrument: string, datasetId: string): Promise<void> => {
    if (!author) throw new Error('Sign in to change the active survey.');
    const entry = merged.datasets.get(datasetId);
    if (!entry) throw new Error('That dataset is no longer there.');
    if (entry.instrument !== instrument) throw new Error(`That dataset is ${entry.instrument}, not ${instrument}.`);
    const dropLocalPointer = () => updateLocal((s) => {
      if (!s.pointers.has(instrument)) return s;
      const pointers = new Map(s.pointers);
      pointers.delete(instrument);
      return { ...s, pointers };
    });
    if (entry.saved && storage === 'database') {
      try {
        const [{ getFirebase }, { setActiveSurvey }] = await loadFirebase();
        const { auth: fbAuth, db } = getFirebase();
        if (!fbAuth.currentUser || fbAuth.currentUser.email !== author) throw new Error('Sign in to change the active survey.');
        await setActiveSurvey(db, instrument, datasetId, author);
      } catch (err) {
        throw new Error(surveysErrorMessage(err));
      }
      dropLocalPointer();
      return;
    }
    updateLocal((s) => ({ ...s, pointers: new Map(s.pointers).set(instrument, { datasetId, by: author, atMs: Date.now() }) }));
  }, [author, merged, storage, updateLocal]);

  const setArchived = useCallback((datasetId: string, on: boolean) => {
    setArchivedSet((prev) => {
      const next = new Set(prev);
      if (on) next.add(datasetId); else next.delete(datasetId);
      if (!USE_FIXTURES) writeArchived(next);
      return next;
    });
  }, []);

  const value = useMemo<SurveysValue>(() => ({
    mode: USE_FIXTURES ? 'fixture' : 'firebase', status, error: current?.error, readDenied, storage,
    fromCache: Boolean(current?.cached), datasets: merged.datasets, pointers: merged.pointers, active, flowIds, archived,
    email: author, save, setActive, setArchived,
  }), [status, current?.error, current?.cached, readDenied, storage, merged, active, flowIds, archived, author, save, setActive, setArchived]);

  return <SurveysContext.Provider value={value}>{children}</SurveysContext.Provider>;
}
