// D5: is the signed-in user on dashboardViewers/? Read-only: the rules let a signed-in, verified user read exactly
// their own entry (dashboardViewers/<email lower-cased, "." → ",">), nothing else of the list.
import { onValue, ref, type Database } from 'firebase/database';
import { readerKey } from '../auth/authState.ts';

export const VIEWERS_PATH = 'dashboardViewers';

/** Calls back with true when the entry is `true`, false otherwise (missing, another value). Errors go to onError. */
export function subscribeViewerEntry(db: Database, email: string, onEntry: (viewer: boolean) => void, onError: (err: Error) => void): () => void {
  return onValue(ref(db, `${VIEWERS_PATH}/${readerKey(email)}`), (snap) => onEntry(snap.val() === true), onError);
}
