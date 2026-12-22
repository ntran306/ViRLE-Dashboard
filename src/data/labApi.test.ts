// The laptop client against scripts/mock-lab-api.ts, whose guards mirror the real server's (virle/local_control.py).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_KEY, MockLab, startMockLab } from '../../scripts/mock-lab-api.ts';
import { ANSWER_IDS_PER_REQUEST, createLabApi, LAB_API, parseAnswers, parseStatus } from './labApi.ts';

const ORIGIN = 'http://localhost:5173';
/** Node's fetch sends no Origin; a browser always does. */
const from = (origin: string | null): typeof fetch => (url, init) =>
  fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string>), ...(origin ? { Origin: origin } : {}) } });

let lab: MockLab;
let server: Awaited<ReturnType<typeof startMockLab>>;
beforeEach(async () => { lab = new MockLab(); server = await startMockLab(lab); });
afterEach(() => server.stop());
const api = (key = MOCK_KEY, origin: string | null = ORIGIN) => createLabApi(key, { base: server.base, fetchFn: from(origin) });

describe('labApi', () => {
  it('talks to 127.0.0.1:8769 only', () => expect(LAB_API).toBe('http://127.0.0.1:8769'));

  it.each(['', 'abc', MOCK_KEY.toUpperCase()])('cannot be built without a well-formed key (%s)', (key) => {
    expect(() => createLabApi(key)).toThrow('laptop key');
  });

  it('reads /status', async () => {
    const r = await api().status();
    expect(r).toMatchObject({ kind: 'ok', value: { tutorRunning: true, speechReady: true, geminiOk: true, pairingAvailable: true, pairingOpen: false, code: null, closedReason: null, paired: [], wrongTriesLeft: 5 } });
    expect(r.kind === 'ok' && r.value.sessionExpiresAtMs).toBe(lab.expiresAtMs);
  });

  it('opens a window, lists the headsets and closes it', async () => {
    const opened = await api().openWindow();
    expect(opened).toEqual({ kind: 'ok', value: { code: lab.code, expiresInS: 600 } });
    lab.pair('a3f9c1');
    const s = await api().status();
    expect(s).toMatchObject({ kind: 'ok', value: { pairingOpen: true, code: lab.code, paired: [{ n: 1, device6: 'a3f9c1' }] } });
    expect(await api().closeWindow()).toEqual({ kind: 'ok', value: true });
    // The list stays until the next window opens; the code doesn't.
    expect(await api().status()).toMatchObject({ value: { pairingOpen: false, code: null, closedReason: 'manual', paired: [{ device6: 'a3f9c1' }] } });
  });

  it('403 for a stale key on every route', async () => {
    const stale = api('f'.repeat(32));
    for (const call of [stale.status(), stale.openWindow(), stale.closeWindow()]) expect(await call).toEqual({ kind: 'forbidden' });
  });

  it.each([null, 'https://evil.example'])('403 for Origin %s', async (origin) => {
    expect(await api(MOCK_KEY, origin).status()).toEqual({ kind: 'forbidden' });
  });

  it('409 keeps the reason', async () => {
    lab.networkOk = false;
    expect(await api().openWindow()).toEqual({ kind: 'refused', code: 'network_not_24' });
    lab.networkOk = true;
    lab.expiresAtMs = Date.now() - 1;
    expect(await api().openWindow()).toEqual({ kind: 'refused', code: 'session_expired' });
  });

  it('gives up after the timeout, on a closed port and on another program', async () => {
    const hangs = createLabApi(MOCK_KEY, { fetchFn: (_, init) => new Promise((_ok, fail) => { init?.signal?.addEventListener('abort', () => fail(new Error('aborted'))); }) });
    const t = Date.now();
    expect(await hangs.status(undefined, 50)).toEqual({ kind: 'unreachable' });
    expect(Date.now() - t).toBeLessThan(1000);
    const other = createLabApi(MOCK_KEY, { fetchFn: () => Promise.resolve(new Response('{"hello":1}')) });
    expect(await other.status()).toEqual({ kind: 'unreachable' });
    const base = server.base;
    await server.stop();
    expect(await createLabApi(MOCK_KEY, { base, fetchFn: from(ORIGIN) }).status()).toEqual({ kind: 'unreachable' });
    server = await startMockLab(lab);
  });

  it('sends the key in the header, never in the URL, and no cookies', async () => {
    const seen: [string, RequestInit | undefined][] = [];
    const spy = createLabApi(MOCK_KEY, { fetchFn: (url, init) => { seen.push([String(url), init]); return Promise.resolve(new Response('{}', { status: 403 })); } });
    await spy.status(); await spy.openWindow(); await spy.closeWindow();
    expect(seen.map(([u]) => u)).toEqual(['status', 'pair-window', 'pair-window/close'].map((p) => `${LAB_API}/api/local/${p}`));
    for (const [, init] of seen) expect(init).toMatchObject({ headers: { 'X-ViRLE-Local-Key': MOCK_KEY }, credentials: 'omit', cache: 'no-store' });
  });
});

describe('answers', () => {
  const id = (i: number) => i.toString(16).padStart(32, '0');
  const row = (i: number) => ({ request_id: id(i), session_code: 'a1b2c3d4e5f6', utc: '2026-12-22T15:00:00Z', module: 'M1', scene: 'Masonry', activity_id: 'x', trigger: 'question', status: 'ok', elapsed_ms: 1, citation_count: 1, answer: `text ${i}`, helpful: null, clear: null });

  it('gets the text of the ids asked for, and only those', async () => {
    lab.answers = [row(1), row(2)];
    expect(await api().answers([id(1), id(9)])).toEqual({ kind: 'ok', value: new Map([[id(1), 'text 1']]) });
  });
  it('splits a long list, so the address stays short', async () => {
    const many = Array.from({ length: ANSWER_IDS_PER_REQUEST + 1 }, (_, i) => id(i));
    lab.answers = [row(0), row(ANSWER_IDS_PER_REQUEST)];
    const r = await api().answers(many);
    expect(r.kind === 'ok' && r.value.size).toBe(2);
    expect(lab.requests).toEqual(['GET /api/local/answers', 'GET /api/local/answers']);
  });
  it('says when the laptop keeps none, refuses a bad id or a stale key', async () => {
    expect(await api().answers(['nope'])).toEqual({ kind: 'refused', code: 'invalid_input' });
    expect(await api('f'.repeat(32)).answers([id(1)])).toEqual({ kind: 'forbidden' });
    lab.reviewOn = false;
    expect(await api().answers([id(1)])).toEqual({ kind: 'refused', code: 'not_found' });
    expect(await api().answersCsv()).toEqual({ kind: 'refused', code: 'not_found' });
  });
  it('gets the laptop CSV as a file, and nothing that is not a CSV', async () => {
    lab.answers = [row(1)];
    const r = await api().answersCsv();
    expect(r.kind === 'ok' && await r.value.text()).toContain(id(1));
    const other = createLabApi(MOCK_KEY, { fetchFn: () => Promise.resolve(new Response('<html>', { headers: { 'Content-Type': 'text/html' } })) });
    expect(await other.answersCsv()).toEqual({ kind: 'unreachable' });
  });
  it('drops malformed rows', () => {
    expect(parseAnswers([null, { request_id: 1, answer: 'x' }, { request_id: 'a', answer: 'x' }])).toEqual(new Map([['a', 'x']]));
    expect(parseAnswers({ hello: 1 })).toBeNull();
  });
});

describe('parseStatus', () => {
  const base = { tutor_running: true, pairing_open: true, code: '023-481772', expires_in_s: 599 };
  it('shows a code only while the window is open and only in the known format', () => {
    expect(parseStatus(base)).toMatchObject({ code: '023-481772', expiresInS: 599 });
    expect(parseStatus({ ...base, pairing_open: false })).toMatchObject({ code: null, expiresInS: 0 });
    expect(parseStatus({ ...base, code: '<b>' })).toMatchObject({ code: null });
  });
  it('drops malformed headsets, unknown reasons and dates', () => {
    expect(parseStatus({ ...base, closed_reason: 'x', session_expires_at: 'soon', paired_in_window: [{ n: 1, device6: 'nope' }, null, { n: 2, device6: '07be42', utc: '2026-12-21T14:02:00Z' }] }))
      .toMatchObject({ closedReason: null, sessionExpiresAtMs: undefined, paired: [{ n: 2, device6: '07be42', atMs: Date.UTC(2026, 11, 21, 14, 2) }] });
  });
  it.each([null, 'x', [], {}])('%j is not a status', (raw) => expect(parseStatus(raw)).toBeNull());
});
