// VITE_DATA_SOURCE=fixture: loads fixtures/<name>.json once, no sign-in. Development and tests only.
import type { DataSource } from './source.ts';

// Lazy: each fixture is its own chunk, loaded only when picked. Dropped from firebase builds (see index.ts).
const fixtures = import.meta.glob<unknown>('/fixtures/*.json', { import: 'default' });

export function fixtureSource(name: string): DataSource {
  return {
    label: `fixture: ${name}`,
    live: false,
    subscribe(onData, onError) {
      let live = true;
      const load = fixtures[`/fixtures/${name}.json`];
      if (!load) {
        const known = Object.keys(fixtures).map((k) => k.replace(/^\/fixtures\/|\.json$/g, '')).join(', ') || 'none';
        onError(new Error(`fixtures/${name}.json not found (have: ${known}). Run \`npm run fixture\` to generate synthetic-200.`));
        return () => {};
      }
      load()
        .then((json) => {
          if (!live) return;
          onData(typeof json === 'object' && json !== null && 'virle' in json ? json.virle : json);
        })
        .catch((e: unknown) => live && onError(e instanceof Error ? e : new Error(String(e))));
      return () => { live = false; };
    },
  };
}
