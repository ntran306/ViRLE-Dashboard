// Tutor events of many runs (PLAN §16.1): one `virleEvents/<runId>` read per run, 6 at a time, kept in this tab's memory
// only. One-shot reads through events.ts, never a listener, and never part of a frozen dataset. An ended run is read
// once; a live one again every minute while a page is open, and once more when it ends (`stampOf`).
import { hasTutor, isTutorEvent, isTutorLive, parseEvents, parseTutor, type EventRec, type RunTutor, type Session } from '../model/index.ts';
import { loadRunEvents } from './events.ts';

export const TUTOR_CONCURRENCY = 6;
export const TUTOR_REFRESH_MS = 60_000;
/** Pages redraw at most this often while runs arrive. */
const NOTIFY_MS = 100;

export type TutorRun = Pick<Session, 'runId' | 'schemaVersion' | 'llmAssistant' | 'endedMs' | 'lastHeartbeatMs' | 'eventCount'>;
export interface TutorEventsSnapshot {
  /** Every run whose events this tab has read, by run id. Runs without tutor events are here too. */
  runs: ReadonlyMap<string, RunTutor>;
  /** Runs whose last read failed, with the reason. */
  errors: ReadonlyMap<string, string>;
}

/** What a run looked like when it was read: a different stamp means there may be more events. */
const stampOf = (s: TutorRun, nowMs: number): string => (isTutorLive(s, nowMs) ? 'live' : `${s.endedMs ?? 'open'}/${s.eventCount ?? '?'}`);

export function createTutorEvents({ load, now = () => Date.now() }: { load: (runId: string) => Promise<unknown>; now?: () => number }) {
  let snap: TutorEventsSnapshot = { runs: new Map(), errors: new Map() };
  const stamps = new Map<string, string>();
  const listeners = new Set<() => void>();
  const reading = new Set<string>();
  let queue: TutorRun[] = [];
  let notify: ReturnType<typeof setTimeout> | undefined;

  const changed = () => {
    notify ??= setTimeout(() => { notify = undefined; for (const l of listeners) l(); }, NOTIFY_MS);
  };
  const store = (runId: string, result: RunTutor | string) => {
    const runs = new Map(snap.runs), errors = new Map(snap.errors);
    errors.delete(runId);
    if (typeof result === 'string') errors.set(runId, result); else runs.set(runId, result);
    snap = { runs, errors };
    changed();
  };

  function pump(): void {
    while (reading.size < TUTOR_CONCURRENCY) {
      const i = queue.findIndex((s) => !reading.has(s.runId));
      if (i < 0) return;
      const [s] = queue.splice(i, 1);
      reading.add(s.runId);
      stamps.set(s.runId, stampOf(s, now()));
      load(s.runId)
        .then((raw) => store(s.runId, parseTutor(s.runId, parseEvents(raw))), (e: unknown) => store(s.runId, e instanceof Error ? e.message : String(e)))
        .finally(() => { reading.delete(s.runId); pump(); });
    }
  }

  return {
    get: (): TutorEventsSnapshot => snap,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /**
     * The runs a page shows, from the latest run rows. Reads what is missing or has changed since, and replaces what an
     * earlier call still had waiting. `refresh` (every TUTOR_REFRESH_MS) also reads live and failed runs again.
     * Runs without the assistant are skipped each time, never remembered: the flag can turn on during a run.
     */
    want(sessions: readonly TutorRun[], refresh = false): void {
      const t = now();
      queue = sessions.filter((s) => {
        if (!hasTutor(s)) return false;
        const last = stamps.get(s.runId), stamp = stampOf(s, t);
        return last === undefined || (stamp !== 'live' && stamp !== last) || (refresh && (stamp === 'live' || snap.errors.has(s.runId)));
      });
      pump();
    },
    /** Events another page read (the session page's event log): they count in the data checks. */
    seen(runId: string, events: readonly EventRec[]): void {
      if (events.some(isTutorEvent)) store(runId, parseTutor(runId, events));
    },
  };
}
export type TutorEvents = ReturnType<typeof createTutorEvents>;

/** The tab's one store. */
export const tutorEvents = createTutorEvents({ load: loadRunEvents });
