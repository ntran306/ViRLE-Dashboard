import type { DataSource } from './source.ts';

export type { DataSource } from './source.ts';

/**
 * Picks the source from VITE_DATA_SOURCE. Vite inlines the env value, so in a firebase build the fixture
 * branch is dead code and no fixture chunk is emitted.
 */
export async function createSource(): Promise<DataSource> {
  if (import.meta.env.VITE_DATA_SOURCE === 'fixture') {
    const { fixtureSource } = await import('./fixtureSource.ts');
    return fixtureSource(import.meta.env.VITE_FIXTURE || 'synthetic-200');
  }
  // TODO(M2): Firebase source (Google sign-in + onValue('virle')).
  return {
    label: 'firebase',
    subscribe(_onData, onError) {
      onError(new Error('The Firebase data source arrives in milestone M2. For now run `npm run dev:fixture`.'));
      return () => {};
    },
  };
}
