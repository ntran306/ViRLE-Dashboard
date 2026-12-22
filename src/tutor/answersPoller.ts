// Answer text for the questions of one session (PLAN §16.3), asked from the tutor on this computer every 5 s while the
// list is open. The text is held here, in memory, until the list closes: never stored, uploaded, frozen or exported
// (answerText.test.ts). Without the laptop's key there is no request at all.
import type { LabApi } from '../data/labApi.ts';
import { PROMPT_TIMEOUT_MS } from './pairController.ts';
import type { KeyStore } from './tutorKey.ts';

export const ANSWERS_POLL_MS = 5000;

/** no_key: not on the lab laptop. off: the laptop keeps no answers. */
export type AnswersState = 'no_key' | 'loading' | 'ready' | 'unreachable' | 'off';
export interface AnswersSnapshot {
  state: AnswersState;
  /** By request id. */
  text: ReadonlyMap<string, string>;
}
export interface AnswersDeps {
  keys: Pick<KeyStore, 'get' | 'subscribe' | 'refuse'>;
  api(key: string): Pick<LabApi, 'answers'>;
  visible(): boolean;
}

const NONE: ReadonlyMap<string, string> = new Map();

export function createAnswersPoller({ keys, api, visible }: AnswersDeps) {
  const listeners = new Set<() => void>();
  const idle = (): AnswersSnapshot => ({ state: keys.get().key === null ? 'no_key' : 'loading', text: NONE });
  let snap = idle();
  let ids: readonly string[] = [];
  let running = false;
  let turn = 0;
  let request: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe = () => {};

  const set = (next: AnswersSnapshot) => { snap = next; for (const l of listeners) l(); };
  const cancel = () => { turn++; request?.abort(); request = null; clearTimeout(timer); };

  async function poll(): Promise<void> {
    cancel();
    const { key } = keys.get();
    if (!running || key === null || !ids.length) return;
    const mine = turn;
    if (visible()) {
      request = new AbortController();
      // Until the first answer the browser may still be asking the user for local-network access.
      const r = await api(key).answers(ids, request.signal, snap.state === 'ready' ? undefined : PROMPT_TIMEOUT_MS);
      if (mine !== turn) return;
      if (r.kind === 'forbidden') return keys.refuse(key);
      if (r.kind === 'ok') set({ state: 'ready', text: r.value });
      else set({ state: r.kind === 'refused' && r.code === 'not_found' ? 'off' : 'unreachable', text: snap.text });
    }
    timer = setTimeout(() => void poll(), ANSWERS_POLL_MS);
  }

  return {
    get: (): AnswersSnapshot => snap,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start(): void {
      running = true;
      unsubscribe = keys.subscribe(() => { cancel(); set(idle()); void poll(); });
      set(idle());
      void poll();
    },
    setIds(next: readonly string[]): void {
      ids = next;
      void poll();
    },
    /** The list closed: stop asking and forget the text. */
    stop(): void {
      running = false;
      unsubscribe();
      cancel();
      set(idle());
    },
  };
}
