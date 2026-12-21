// The Firebase half of src/data/events.ts: one get() of a single path, never a listener. Loaded with import() only
// in a firebase build, so a fixture build never pulls in the SDK. Reads only: get + ref (readOnly.test.ts).
import { get, ref } from 'firebase/database';
import { getFirebase } from './firebase.ts';

export async function readPathOnce(path: string): Promise<unknown> {
  return (await get(ref(getFirebase().db, path))).val();
}
