// VITE_DATA_SOURCE=firebase (default): live `onValue` listener on virle/ plus `.info/connected`.
// Subscribe only after Google sign-in; the database rules allow reading virle/ only for emails in dashboardReaders/.
import { onValue, ref, type Database } from 'firebase/database';
import type { DataSource } from './source.ts';

export const DATA_PATH = 'virle';
export const CONNECTED_PATH = '.info/connected';

export function firebaseSource(db: Database): DataSource {
  return {
    label: 'firebase',
    live: true,
    subscribe(onData, onError, onStatus) {
      // After the first full download the SDK only receives changes, so this stays live (~1 s per new row).
      // A rules rejection (PERMISSION_DENIED) arrives on the cancel callback and ends this listener.
      const offData = onValue(ref(db, DATA_PATH), (snap) => onData(snap.val()), (err) => onError(err));
      const offConnected = onStatus
        ? onValue(ref(db, CONNECTED_PATH), (snap) => onStatus({ connected: snap.val() === true }))
        : undefined;
      return () => {
        offData();
        offConnected?.();
      };
    },
  };
}
