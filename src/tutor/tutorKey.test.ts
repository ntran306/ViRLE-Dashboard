import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../test/fixtures.ts';
import { createKeyStore, splitKeyFragment, TUTOR_KEY_STORAGE, type KeyEnv } from './tutorKey.ts';

const KEY = '0123456789abcdef0123456789abcdef';
const KEY2 = 'f'.repeat(32);

function env(url: string, saved?: string, blocked = false) {
  const items = new Map<string, string>(saved ? [[TUTOR_KEY_STORAGE, saved]] : []);
  const go = (u: string) => { const x = new URL(u, 'https://site.test'); return { pathname: x.pathname, search: x.search, hash: x.hash }; };
  const e = {
    location: go(url),
    history: { state: { idx: 3 }, replaced: [] as unknown[], replaceState(state: unknown, _: string, to: string) { this.replaced.push([state, to]); e.location = go(to); } },
    storage: () => {
      if (blocked) throw new Error('blocked');
      return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } };
    },
    items,
    navigate: (u: string) => { e.location = go(u); },
  };
  return e satisfies KeyEnv;
}

describe('tutor key capture', () => {
  it.each(['/', '/ViRLE-Dashboard/tutor/pair', '/sessions?dev=1', '/no-such-page'])('moves the key from %s to sessionStorage and strips it', (path) => {
    const e = env(`${path}#tutor-key=${KEY}`);
    const store = createKeyStore(e);
    expect(store.capture()).toBe(true);
    expect(store.get()).toEqual({ key: KEY, refused: false });
    expect([...e.items]).toEqual([[TUTOR_KEY_STORAGE, KEY]]);
    // Path and query kept, history state (the router's) kept, nothing left of the key.
    expect(e.history.replaced).toEqual([[{ idx: 3 }, path]]);
    expect(e.location.hash).toBe('');
  });

  it('survives a reload of the tab (the sign-in pop-up leaves the page as it is)', () => {
    const store = createKeyStore(env('/tutor/pair', KEY));
    expect(store.capture()).toBe(false);
    expect(store.get().key).toBe(KEY);
  });

  it.each(['', 'abc', KEY.toUpperCase(), `${KEY}0`])('strips a malformed key (%s) and keeps the one it has', (bad) => {
    const e = env(`/#tutor-key=${bad}`, KEY2);
    const store = createKeyStore(e);
    expect(store.capture()).toBe(true);
    expect(e.location.hash).toBe('');
    expect(store.get().key).toBe(KEY2);
  });

  it('leaves other fragments alone', () => {
    expect(splitKeyFragment('#section')).toBeNull();
    expect(splitKeyFragment('')).toBeNull();
    expect(splitKeyFragment(`#a=1&tutor-key=${KEY}`)).toEqual({ key: KEY, rest: '#a=1' });
  });

  it('ignores a malformed stored value', () => {
    expect(createKeyStore(env('/', 'nonsense')).get().key).toBeNull();
  });

  it('a 403 forgets the key, and says so; a late 403 for an old key does not touch the new one', () => {
    const e = env('/', KEY);
    const store = createKeyStore(e);
    let calls = 0;
    store.subscribe(() => { calls++; });
    e.navigate(`/tutor/pair#tutor-key=${KEY2}`);
    store.capture();
    store.refuse(KEY);
    expect(store.get()).toEqual({ key: KEY2, refused: false });
    store.refuse(KEY2);
    expect(store.get()).toEqual({ key: null, refused: true });
    expect(e.items.size).toBe(0);
    expect(calls).toBe(2);
  });

  it('works in memory when storage is blocked', () => {
    const e = env(`/#tutor-key=${KEY}`, undefined, true);
    const store = createKeyStore(e);
    store.capture();
    expect(store.get().key).toBe(KEY);
    expect(e.location.hash).toBe('');
  });

  it('main.tsx captures the key before anything else is imported (the router reads the URL on import)', () => {
    const imports = readFileSync(`${ROOT}src/main.tsx`, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('import '));
    expect(imports[0]).toBe("import './tutor/keyStore.ts';");
    const store = readFileSync(`${ROOT}src/tutor/keyStore.ts`, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('import '));
    expect(store).toEqual(["import { createKeyStore } from './tutorKey.ts';"]);
  });
});
