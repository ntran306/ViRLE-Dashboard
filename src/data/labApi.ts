// Client for the lab laptop's control API, http://127.0.0.1:8769 (PLAN §16.2, §16.5; the server is virle/local_control.py
// in the tutor laptop repo). The only file in src/ that makes HTTP requests; readOnly.test.ts allows it nothing but this
// address. It can't be built without the laptop's key, so without one there is nothing to send a request with.
// Nothing here is stored or logged: the pairing code and the answer text go to the caller's memory only.
export const LAB_API = 'http://127.0.0.1:8769';
export const STATUS_TIMEOUT_MS = 1000;
export const ACTION_TIMEOUT_MS = 5000;
export const CSV_TIMEOUT_MS = 30_000;
/** Ids per request: 200 make an address of about 7 kB; servers refuse them from 16 kB. */
export const ANSWER_IDS_PER_REQUEST = 200;

export type ClosedReason = 'timeout' | 'manual' | 'wrong_codes';
export interface PairedHeadset {
  n: number;
  /** First 6 hex of the headset's random device id. */
  device6: string;
  atMs?: number;
}
export interface LabStatus {
  tutorRunning: boolean;
  speechReady: boolean;
  geminiOk: boolean;
  /** When every headset's pairing ends (the laptop's shared 14-day session). */
  sessionExpiresAtMs?: number;
  /** False when the laptop's network can't be used for pairing (not a /24). */
  pairingAvailable: boolean;
  pairingOpen: boolean;
  /** "023-481772", only while the window is open. */
  code: string | null;
  expiresInS: number;
  closedReason: ClosedReason | null;
  wrongTriesLeft?: number;
  /** Headsets paired in this window; kept after it closes, until the next one opens. */
  paired: PairedHeadset[];
}
export interface OpenedWindow { code: string; expiresInS: number }

export type LabResult<T> =
  | { kind: 'ok'; value: T }
  /** 403: wrong or outdated key. */
  | { kind: 'forbidden' }
  /** No answer, no answer in time, or something else is listening on the port. */
  | { kind: 'unreachable' }
  /** The laptop said no, e.g. 409 network_not_24 | session_expired | pairing_off. */
  | { kind: 'refused'; code: string };

export interface LabApi {
  status(signal?: AbortSignal, timeoutMs?: number): Promise<LabResult<LabStatus>>;
  openWindow(signal?: AbortSignal): Promise<LabResult<OpenedWindow>>;
  closeWindow(signal?: AbortSignal): Promise<LabResult<true>>;
  /** Answer text by request id, for the ids this laptop has. */
  answers(requestIds: readonly string[], signal?: AbortSignal, timeoutMs?: number): Promise<LabResult<Map<string, string>>>;
  /** Everything the laptop keeps, as its own CSV file. */
  answersCsv(signal?: AbortSignal): Promise<LabResult<Blob>>;
}

const CODE = /^\d{3}-\d{6}$/;
const REASONS: readonly string[] = ['timeout', 'manual', 'wrong_codes'];
type Dict = Record<string, unknown>;
const dict = (v: unknown): Dict | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Dict) : null);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const time = (v: unknown): number | undefined => (typeof v === 'string' ? num(Date.parse(v)) : undefined);
const codeOf = (v: unknown): string | null => (typeof v === 'string' && CODE.test(v) ? v : null);

/** Reads a /status body; null when it isn't one (another program on the port). */
export function parseStatus(raw: unknown): LabStatus | null {
  const o = dict(raw);
  if (!o || typeof o.tutor_running !== 'boolean' || typeof o.pairing_open !== 'boolean') return null;
  const paired = Array.isArray(o.paired_in_window) ? o.paired_in_window : [];
  return {
    tutorRunning: o.tutor_running,
    speechReady: o.speech_ready === true,
    geminiOk: o.gemini_ok === true,
    sessionExpiresAtMs: time(o.session_expires_at),
    pairingAvailable: o.pairing_available !== false,
    pairingOpen: o.pairing_open,
    code: o.pairing_open ? codeOf(o.code) : null,
    expiresInS: o.pairing_open ? Math.max(0, num(o.expires_in_s) ?? 0) : 0,
    closedReason: typeof o.closed_reason === 'string' && REASONS.includes(o.closed_reason) ? (o.closed_reason as ClosedReason) : null,
    wrongTriesLeft: num(o.wrong_tries_left),
    paired: paired.flatMap((p: unknown): PairedHeadset[] => {
      const e = dict(p);
      return e && typeof e.device6 === 'string' && /^[0-9a-f]{6}$/.test(e.device6)
        ? [{ n: num(e.n) ?? 0, device6: e.device6, atMs: time(e.utc) }] : [];
    }),
  };
}

/** Reads an /answers body; null when it isn't one. */
export function parseAnswers(raw: unknown): Map<string, string> | null {
  if (!Array.isArray(raw)) return null;
  return new Map(raw.flatMap((r: unknown): [string, string][] => {
    const o = dict(r);
    return o && typeof o.request_id === 'string' && typeof o.answer === 'string' ? [[o.request_id, o.answer]] : [];
  }));
}

export function createLabApi(key: string, { base = LAB_API, fetchFn = fetch }: { base?: string; fetchFn?: typeof fetch } = {}): LabApi & { physiology(signal?: AbortSignal): Promise<LabResult<Record<string, unknown>>> } {
  if (!/^[0-9a-f]{32}$/.test(key)) throw new Error('labApi needs the laptop key');

  async function call<T>(method: 'GET' | 'POST', path: string, parse: (body: unknown) => T | null, timeoutMs: number, signal?: AbortSignal, read: (res: Response) => Promise<unknown> = (res) => res.json()): Promise<LabResult<T>> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), timeoutMs);
    const onAbort = () => stop.abort();
    if (signal?.aborted) stop.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const res = await fetchFn(`${base}/api/local/${path}`, {
        method, headers: { 'X-ViRLE-Local-Key': key }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal,
      });
      if (res.status === 403) return { kind: 'forbidden' };
      const body: unknown = res.ok ? await read(res) : await res.json();
      if (!res.ok) {
        const code = dict(dict(body)?.error)?.code;
        return { kind: 'refused', code: typeof code === 'string' ? code : `http_${res.status}` };
      }
      const value = parse(body);
      return value === null ? { kind: 'unreachable' } : { kind: 'ok', value };
    } catch {
      return { kind: 'unreachable' };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    status: (signal, timeoutMs = STATUS_TIMEOUT_MS) => call('GET', 'status', parseStatus, timeoutMs, signal),
    physiology: (signal) => call('GET', 'physiology/status', dict, STATUS_TIMEOUT_MS, signal),
    openWindow: (signal) => call('POST', 'pair-window', (b) => {
      const o = dict(b);
      const code = codeOf(o?.code);
      return code ? { code, expiresInS: num(o?.expires_in_s) ?? 0 } : null;
    }, ACTION_TIMEOUT_MS, signal),
    closeWindow: (signal) => call('POST', 'pair-window/close', (b) => (dict(b)?.pairing_open === false ? true : null), ACTION_TIMEOUT_MS, signal),
    async answers(requestIds, signal, timeoutMs = ACTION_TIMEOUT_MS) {
      const all = new Map<string, string>();
      for (let i = 0; i < requestIds.length; i += ANSWER_IDS_PER_REQUEST) {
        const r = await call('GET', `answers?request_ids=${requestIds.slice(i, i + ANSWER_IDS_PER_REQUEST).join(',')}`, parseAnswers, timeoutMs, signal);
        if (r.kind !== 'ok') return r;
        for (const [id, text] of r.value) all.set(id, text);
      }
      return { kind: 'ok', value: all };
    },
    answersCsv: (signal) => call('GET', 'answers.csv', (b) => (b instanceof Blob && b.type.startsWith('text/csv') ? b : null), CSV_TIMEOUT_MS, signal, (res) => res.blob()),
  };
}
