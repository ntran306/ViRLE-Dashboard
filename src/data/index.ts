import type { DataSource } from './source.ts';

export type { DataSource, SourceStatus } from './source.ts';

/** True when VITE_DATA_SOURCE=fixture: fixtures load with no sign-in and no Firebase SDK. */
export const USE_FIXTURES = import.meta.env.VITE_DATA_SOURCE === 'fixture';

/** `npm run dev:viewer`: fixtures shown as a viewer would see them (D5). Always false with the Firebase source. */
export const FORCED_VIEWER = USE_FIXTURES && import.meta.env.VITE_ROLE === 'viewer';

/**
 * Picks the source from VITE_DATA_SOURCE (default `firebase`). Vite inlines the env value, so in a firebase
 * build the fixture branch is dead code and no fixture chunk is emitted; a fixture build never loads Firebase.
 * The firebase source must be subscribed only after sign-in (DataProvider waits for useAuth()).
 */
export async function createSource(): Promise<DataSource> {
  if (USE_FIXTURES) {
    const { fixtureSource } = await import('./fixtureSource.ts');
    return fixtureSource(import.meta.env.VITE_FIXTURE || 'synthetic-200');
  }
  const [{ getFirebase }, { firebaseSource }] = await Promise.all([import('./firebase.ts'), import('./firebaseSource.ts')]);
  return firebaseSource(getFirebase().db);
}
