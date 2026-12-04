// What useData() returns, and the pure reducer DataProvider drives it with.
import type { Dataset } from '../model/index.ts';
import { errorKind, type DataErrorKind } from './errors.ts';

/**
 * - `static`: the source has no live connection (fixtures).
 * - `connecting`: live source, not connected yet since subscribing.
 * - `online`: `.info/connected` is true; new rows arrive within ~1 s.
 * - `offline`: was online, connection lost. The last dataset stays on screen; the SDK reconnects by itself.
 */
export type Connection = 'static' | 'connecting' | 'online' | 'offline';

export interface LiveStatus {
  connection: Connection;
  /** Epoch ms when the connection dropped. Set only while `offline`. */
  offlineSinceMs?: number;
  /** Epoch ms when the last snapshot of virle/ arrived (initial load or any change). */
  lastUpdateMs?: number;
}

// `live` and `kind` were added in M2; they are optional only so hand-built states (tests, stories) stay valid.
// DataProvider always sets `live`.
export type DataState =
  | { phase: 'loading'; source?: string; live?: LiveStatus }
  | { phase: 'ready'; source: string; dataset: Dataset; live?: LiveStatus }
  | { phase: 'error'; source?: string; error: Error; kind?: DataErrorKind; live?: LiveStatus };

export type DataAction =
  /** Signed out, or switching user: drop everything. */
  | { type: 'reset' }
  /** A source was created and is about to be subscribed. */
  | { type: 'source'; label: string; live: boolean }
  | { type: 'data'; dataset: Dataset; atMs: number }
  | { type: 'error'; error: Error }
  | { type: 'connected'; connected: boolean; atMs: number };

const INITIAL_LIVE: LiveStatus = { connection: 'connecting' };
export const INITIAL_DATA_STATE: DataState = { phase: 'loading', live: INITIAL_LIVE };

/**
 * Connection transitions (`connected` action):
 *
 * | from        | connected | to          | offlineSinceMs |
 * |-------------|-----------|-------------|----------------|
 * | connecting  | false     | connecting  | –              |
 * | connecting  | true      | online      | –              |
 * | online      | false     | offline     | atMs           |
 * | offline     | false     | offline     | unchanged      |
 * | offline     | true      | online      | cleared        |
 * | static      | any       | static      | –              |
 *
 * `data` keeps the connection and sets lastUpdateMs; `error` keeps the connection and live fields.
 */
export function dataReducer(state: DataState, action: DataAction): DataState {
  const live = state.live ?? INITIAL_LIVE;
  switch (action.type) {
    case 'reset':
      return INITIAL_DATA_STATE;
    case 'source':
      return { phase: 'loading', source: action.label, live: { connection: action.live ? 'connecting' : 'static' } };
    case 'data':
      return { phase: 'ready', source: state.source ?? '', dataset: action.dataset, live: { ...live, lastUpdateMs: action.atMs } };
    case 'error':
      return { phase: 'error', source: state.source, error: action.error, kind: errorKind(action.error), live };
    case 'connected': {
      const next = nextConnection(live, action.connected, action.atMs);
      return next === live ? state : { ...state, live: next };
    }
  }
}

function nextConnection(live: LiveStatus, connected: boolean, atMs: number): LiveStatus {
  const { connection } = live;
  if (connection === 'static') return live;
  if (connected) {
    if (connection === 'online') return live;
    const next: LiveStatus = { ...live, connection: 'online' };
    delete next.offlineSinceMs;
    return next;
  }
  if (connection === 'online') return { ...live, connection: 'offline', offlineSinceMs: atMs };
  return live; // connecting stays connecting; offline keeps its original "since"
}
