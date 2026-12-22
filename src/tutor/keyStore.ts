// The app's one key store. main.tsx imports this module FIRST: imports run in order, and App.tsx creates the router
// (which reads the URL and may redirect) as soon as it is imported.
import { createKeyStore } from './tutorKey.ts';

export const tutorKeys = createKeyStore({ location: window.location, history: window.history, storage: () => window.sessionStorage });

tutorKeys.capture();
// A launcher link pasted into a tab that already shows the dashboard changes only the fragment: no reload. Registered
// before the router's own popstate listener, so the router never sees the key either.
window.addEventListener('popstate', () => { tutorKeys.capture(); });
window.addEventListener('hashchange', () => { tutorKeys.capture(); });
