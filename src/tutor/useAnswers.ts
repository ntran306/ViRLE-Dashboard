import { useEffect, useState, useSyncExternalStore } from 'react';
import { createLabApi } from '../data/labApi.ts';
import { createAnswersPoller, type AnswersSnapshot } from './answersPoller.ts';
import { tutorKeys } from './keyStore.ts';

/** Answer text for these request ids while mounted, from the tutor on this computer. */
export function useAnswers(requestIds: readonly string[]): AnswersSnapshot {
  const [poller] = useState(() => createAnswersPoller({ keys: tutorKeys, api: (key) => createLabApi(key), visible: () => document.visibilityState === 'visible' }));
  const ids = requestIds.join(',');
  useEffect(() => {
    poller.start();
    return () => poller.stop();
  }, [poller]);
  useEffect(() => { poller.setIds(ids ? ids.split(',') : []); }, [poller, ids]);
  return useSyncExternalStore(poller.subscribe, poller.get);
}
