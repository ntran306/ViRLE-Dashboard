// The lab laptop's key (PLAN §16.4 REVISED). START_TUTOR_WIFI.cmd opens the dashboard with #tutor-key=<32 hex>; a new
// key is made every time the tutor starts. It is moved to sessionStorage (this tab only) and taken out of the address
// bar at once, before the router or the sign-in screen sees it, so it survives the Google pop-up and any redirect.
// Without a key the app never contacts 127.0.0.1: browsers ask for local-network access on every computer that tries.
export const TUTOR_KEY_STORAGE = 'virle.tutorKey';
const PARAM = 'tutor-key';
const KEY = /^[0-9a-f]{32}$/;

export interface KeyState {
  key: string | null;
  /** The laptop refused the last key (403): the tutor was restarted since this page was opened. */
  refused: boolean;
}

/** The parts of `window` used here, so the store can be tested without a DOM. */
export interface KeyEnv {
  location: { readonly pathname: string; readonly search: string; readonly hash: string };
  history: { readonly state: unknown; replaceState(state: unknown, unused: string, url: string): void };
  /** May throw (blocked storage): the key is then kept in memory only. */
  storage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
}

/** Splits `#tutor-key=…` out of a URL fragment; null when there is none. A malformed key gives `key: null`. */
export function splitKeyFragment(hash: string): { key: string | null; rest: string } | null {
  const parts = hash.replace(/^#/, '').split('&');
  const mine = parts.filter((p) => p === PARAM || p.startsWith(`${PARAM}=`));
  if (!mine.length) return null;
  const value = mine[0].slice(PARAM.length + 1);
  const rest = parts.filter((p) => !mine.includes(p)).join('&');
  return { key: KEY.test(value) ? value : null, rest: rest ? `#${rest}` : '' };
}

export interface KeyStore {
  get(): KeyState;
  subscribe(listener: () => void): () => void;
  /** Takes a key out of the address bar into the store. Returns true when the URL had one. */
  capture(): boolean;
  /** The laptop answered 403 to `key`: forget it, unless a newer key has arrived meanwhile. */
  refuse(key: string): void;
}

export function createKeyStore(env: KeyEnv): KeyStore {
  const listeners = new Set<() => void>();
  let stored: string | null = null;
  try { stored = env.storage().getItem(TUTOR_KEY_STORAGE); } catch { /* storage blocked */ }
  let state: KeyState = { key: stored !== null && KEY.test(stored) ? stored : null, refused: false };

  const set = (next: KeyState) => {
    if (next.key === state.key && next.refused === state.refused) return;
    state = next;
    try {
      if (next.key === null) env.storage().removeItem(TUTOR_KEY_STORAGE);
      else env.storage().setItem(TUTOR_KEY_STORAGE, next.key);
    } catch { /* storage blocked: the key lasts until the tab reloads */ }
    for (const l of listeners) l();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    capture() {
      const found = splitKeyFragment(env.location.hash);
      if (!found) return false;
      env.history.replaceState(env.history.state, '', `${env.location.pathname}${env.location.search}${found.rest}`);
      if (found.key) set({ key: found.key, refused: false });
      return true;
    },
    refuse(key) {
      if (state.key === key) set({ key: null, refused: true });
    },
  };
}
