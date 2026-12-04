// One Firebase app per page. Imported lazily (dynamic import) by the auth provider and the firebase data source,
// so fixture builds never load the SDK.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';
import { firebaseConfig } from '../firebaseConfig.ts';

export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Database;
}

let handles: FirebaseHandles | undefined;

export function getFirebase(): FirebaseHandles {
  if (!handles) {
    const app = initializeApp(firebaseConfig);
    handles = { app, auth: getAuth(app), db: getDatabase(app) };
  }
  return handles;
}
