// VITE_DATA_SOURCE=fixture: loads fixtures/<name>.json once, no sign-in. Development and tests only.
import type { DataSource } from './source.ts';

// Lazy: each fixture is its own chunk, loaded only when picked. Dropped from firebase builds (see index.ts).
const fixtures: Record<string, () => Promise<unknown>> = {
  ...import.meta.glob<unknown>('/fixtures/*.json', { import: 'default' }),
  // Real exports in fixtures/local/ (git-ignored), e.g. VITE_FIXTURE=local/virle-export: dev server only.
  // import.meta.env.DEV is false in every `vite build`, so these files never reach a bundle.
  ...(import.meta.env.DEV ? import.meta.glob<unknown>('/fixtures/local/*.json', { import: 'default' }) : {}),
};

/**
 * One top-level node of a fixture file other than `virle` (e.g. `virleEvents/<runId>`, `virleParticipants/<id>`), for
 * the on-demand loaders (src/data/events.ts). null when the fixture or the node is absent.
 */
export async function fixtureNode(fixture: string, path: string): Promise<unknown> {
  const load = fixtures[`/fixtures/${fixture.replace(/\.json$/, '')}.json`];
  if (!load) return null;
  let node: unknown = await load();
  for (const key of path.split('/')) {
    node = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[key] ?? null : null;
  }
  return node;
}

/** `synthetic-200`, `cases` or `local/<file>`; a trailing `.json` is ignored. */
export function fixtureSource(fixture: string): DataSource {
  const name = fixture.replace(/\.json$/, '');
  return {
    label: `fixture: ${name}`,
    live: false,
    subscribe(onData, onError) {
      let live = true;
      const load = fixtures[`/fixtures/${name}.json`];
      if (!load) {
        const known = Object.keys(fixtures).map((k) => k.replace(/^\/fixtures\/|\.json$/g, '')).join(', ') || 'none';
        onError(new Error(`fixtures/${name}.json not found (have: ${known}). Run \`npm run fixture\` to generate synthetic-200; local/* files load only in the dev server.`));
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
