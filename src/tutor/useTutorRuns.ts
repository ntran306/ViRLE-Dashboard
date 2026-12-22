import { useEffect, useRef, useSyncExternalStore } from 'react';
import { TUTOR_REFRESH_MS, tutorEvents, type TutorEventsSnapshot, type TutorRun } from '../data/tutorEvents.ts';

/** Reads the tutor events of `sessions` and keeps live runs up to date while mounted. Memoize `sessions`. */
export function useTutorRuns(sessions: readonly TutorRun[]): TutorEventsSnapshot & { retry: () => void } {
  const latest = useRef(sessions);
  useEffect(() => {
    latest.current = sessions;
    tutorEvents.want(sessions);
  }, [sessions]);
  useEffect(() => {
    const timer = setInterval(() => tutorEvents.want(latest.current, true), TUTOR_REFRESH_MS);
    return () => { clearInterval(timer); tutorEvents.want([]); };
  }, []);
  const snap = useSyncExternalStore(tutorEvents.subscribe, tutorEvents.get);
  return { ...snap, retry: () => tutorEvents.want(latest.current, true) };
}
