// Talks to the laptop for the Pair headsets page: polls /status, opens and closes the pairing window, and keeps the
// result (with the code) in memory only, until the page is left. The browser parts come in through `PairDeps`, so every
// transition is tested without a DOM (pairController.test.ts).
import type { LabApi, LabResult, LabStatus } from '../data/labApi.ts';
import { STATUS_TIMEOUT_MS } from '../data/labApi.ts';
import { phaseOf, POLL, pollDelay, refusalText, secondsLeft, type Link, type PairPhase, type Permission } from './pairState.ts';
import type { KeyStore } from './tutorKey.ts';

export interface PairSnapshot {
  phase: PairPhase;
  status: LabStatus | null;
  /** When `status` arrived (its countdown starts here). */
  receivedAtMs: number;
  /** The laptop refused this tab's key: the tutor was restarted. */
  refused: boolean;
  permission: Permission;
  /** Since when the laptop has been starting up. */
  startingSinceMs: number | null;
  busy: 'opening' | 'closing' | null;
  /** Why the last button press didn't work. */
  problem: string | null;
}

export type PairApi = Pick<LabApi, 'status' | 'openWindow' | 'closeWindow'>;
export interface PairDeps {
  keys: KeyStore;
  api(key: string): PairApi;
  visible(): boolean;
  onVisibility(listener: () => void): () => void;
  /** Reads (never asks for) the browser's local-network permission. */
  permission(): Promise<Permission>;
  now(): number;
}

/** While the browser is asking for permission the request waits for the answer, so 1 s would be too short. */
export const PROMPT_TIMEOUT_MS = 60_000;
/** Once connected, one missed answer is retried before the code is taken off the screen (the laptop is busy at times). */
export const MISSES_TO_LOSE = 2;

export function createPairController(deps: PairDeps) {
  const listeners = new Set<() => void>();
  const initial = (): PairSnapshot => {
    const k = deps.keys.get();
    return { phase: phaseOf(k.key !== null, 'pending', null), status: null, receivedAtMs: 0, refused: k.refused, permission: 'unknown', startingSinceMs: null, busy: null, problem: null };
  };
  let snap = initial();
  let link: Link = 'pending';
  let misses = 0;
  // Every request belongs to a turn; an answer from an earlier turn is dropped.
  let turn = 0;
  let request: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cleanup: (() => void)[] = [];

  const set = (patch: Partial<PairSnapshot>) => {
    const next = { ...snap, ...patch };
    next.phase = phaseOf(deps.keys.get().key !== null, link, next.status);
    next.startingSinceMs = next.status && !next.status.speechReady ? snap.startingSinceMs ?? deps.now() : null;
    snap = next;
    for (const l of listeners) l();
  };
  const cancel = () => {
    turn++;
    request?.abort();
    request = null;
    clearTimeout(timer);
  };
  const begin = (): { mine: number; signal: AbortSignal } => {
    cancel();
    request = new AbortController();
    return { mine: turn, signal: request.signal };
  };
  const schedule = (ms?: number) => {
    clearTimeout(timer);
    let delay = ms ?? pollDelay(snap.phase, deps.visible());
    // Ask again right when the code runs out, not up to 2 s later.
    if (snap.phase === 'pairing' && snap.status && deps.visible()) {
      const left = secondsLeft(snap.status, snap.receivedAtMs, deps.now()) * 1000;
      if (left > 0) delay = Math.min(delay, left + 100);
    }
    timer = setTimeout(() => void poll(), delay);
  };

  async function poll(): Promise<void> {
    const { key } = deps.keys.get();
    if (key === null || snap.busy) return;
    const { mine, signal } = begin();
    let timeout = STATUS_TIMEOUT_MS;
    if (link !== 'ok') {
      const permission = await deps.permission();
      if (mine !== turn) return;
      if (permission !== snap.permission) set({ permission });
      if (permission === 'prompt') timeout = PROMPT_TIMEOUT_MS;
    }
    const r = await deps.api(key).status(signal, timeout);
    if (mine !== turn) return;
    if (r.kind === 'forbidden') return deps.keys.refuse(key);
    if (r.kind === 'ok') {
      misses = 0;
      link = 'ok';
      set({ status: r.value, receivedAtMs: deps.now(), problem: r.value.pairingOpen ? null : snap.problem });
      return schedule();
    }
    misses++;
    if (link === 'ok' && misses < MISSES_TO_LOSE) return schedule(POLL.retryMs);
    link = 'lost';
    set({ status: null, problem: null });
    schedule();
  }

  async function act<T>(busy: 'opening' | 'closing', call: (api: PairApi, signal: AbortSignal) => Promise<LabResult<T>>, done: (value: T, s: LabStatus) => LabStatus): Promise<void> {
    const { key } = deps.keys.get();
    if (key === null || snap.busy || !snap.status) return;
    const { mine, signal } = begin();
    set({ busy, problem: null });
    const r = await call(deps.api(key), signal);
    if (mine !== turn) return;
    if (r.kind === 'forbidden') return deps.keys.refuse(key);
    if (r.kind === 'ok') {
      set({ busy: null, status: snap.status && done(r.value, snap.status), receivedAtMs: deps.now() });
      return schedule();
    }
    set({ busy: null, problem: r.kind === 'refused' ? refusalText(r.code) : "The laptop didn't answer. Try again." });
    void poll();
  }

  const restart = () => {
    cancel();
    link = 'pending';
    misses = 0;
    snap = initial();
    set({});
  };

  return {
    get: (): PairSnapshot => snap,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start(): void {
      cleanup = [
        deps.keys.subscribe(() => { restart(); void poll(); }),
        deps.onVisibility(() => {
          if (deps.keys.get().key === null || snap.busy) return;
          // Back on screen: ask at once. Hidden: let a request in flight finish, then slow down.
          if (deps.visible()) void poll(); else schedule();
        }),
      ];
      restart();
      void poll();
    },
    /** Leaving the page: stop asking and forget the code. */
    stop(): void {
      for (const c of cleanup) c();
      cleanup = [];
      restart();
    },
    open: () => act('opening', (api, signal) => api.openWindow(signal), (w, s) => ({
      ...s, pairingOpen: true, code: w.code, expiresInS: w.expiresInS, closedReason: null, wrongTriesLeft: undefined, paired: [],
    })),
    close: () => act('closing', (api, signal) => api.closeWindow(signal), (_, s) => ({
      ...s, pairingOpen: false, code: null, expiresInS: 0, closedReason: 'manual',
    })),
  };
}
export type PairController = ReturnType<typeof createPairController>;
