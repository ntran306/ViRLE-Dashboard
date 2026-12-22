// A stand-in for the lab laptop's control API (virle/local_control.py in the tutor laptop repo): same routes, guards,
// status codes and fields, so the Tutor pages can be built and tested without the laptop. Loopback only, made-up data.
//   npm run mock:lab                      port 8769, ready
//   npm run mock:lab -- --state starting  starting | gemini | ready | pairing | expiring | closed
// then open the link it prints with `npm run dev:fixture` running. While it runs, type in its window:
//   pair | wrong | open | close | expire | speech | gemini | days <n> | net | review | quit
// It also has a made-up answer for every question in fixtures/synthetic-tutor.json (`npm run dev:tutor`).
import { randomInt } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MOCK_KEY = '0123456789abcdef0123456789abcdef';
export const MOCK_ORIGINS = ['https://ntran306.github.io', 'http://localhost:5173'];
const WINDOW_S = 600;
const MAX_WRONG = 5;
const ROUTES: Record<string, 'GET' | 'POST'> = {
  '/api/local/status': 'GET', '/api/local/pair-window': 'POST', '/api/local/pair-window/close': 'POST',
  '/api/local/answers': 'GET', '/api/local/answers.csv': 'GET',
};

export interface MockAnswer {
  request_id: string; session_code: string; utc: string; module: string; scene: string; activity_id: string; trigger: string;
  status: string; elapsed_ms: number; citation_count: number; answer: string; helpful: 0 | 1 | null; clear: 0 | 1 | null;
}

export class MockLab {
  speechReady = true;
  geminiOk = true;
  networkOk = true;
  expiresAtMs = Date.now() + 14 * 86_400_000;
  code: string | null = null;
  deadlineMs = 0;
  wrong = 0;
  closedReason: 'timeout' | 'manual' | 'wrong_codes' | null = null;
  paired: { n: number; device6: string; utc: string }[] = [];
  answers: MockAnswer[] = [];
  /** False = the laptop keeps no answers (its review database is off). */
  reviewOn = true;
  /** Every request that reached the server, preflights included. */
  requests: string[] = [];
  key: string;
  constructor(key = MOCK_KEY) { this.key = key; }

  open(): { code: string; expires_in_s: number } {
    this.code = `023-${String(randomInt(10 ** 6)).padStart(6, '0')}`;
    this.deadlineMs = Date.now() + WINDOW_S * 1000;
    this.wrong = 0;
    this.closedReason = null;
    this.paired = [];
    return { code: this.code, expires_in_s: WINDOW_S };
  }
  close(reason: 'timeout' | 'manual' | 'wrong_codes' = 'manual'): void {
    if (this.code === null) return;
    this.code = null;
    this.closedReason = reason;
  }
  pair(device6 = randomInt(16 ** 6).toString(16).padStart(6, '0')): void {
    if (this.code !== null) this.paired.push({ n: this.paired.length + 1, device6, utc: new Date().toISOString().replace(/\.\d+Z$/, 'Z') });
  }
  wrongCode(): void {
    if (this.code === null) return;
    this.wrong++;
    if (this.wrong >= MAX_WRONG) this.close('wrong_codes');
  }
  status(): Record<string, unknown> {
    if (this.code !== null && Date.now() >= this.deadlineMs) this.close('timeout');
    const open = this.code !== null;
    return {
      tutor_running: true, speech_ready: this.speechReady, gemini_ok: this.geminiOk, laptop_octet: 23,
      session_expires_at: new Date(this.expiresAtMs).toISOString().replace('Z', '+00:00'),
      pairing_available: this.networkOk, pairing_open: open, code: this.code,
      expires_in_s: open ? Math.round((this.deadlineMs - Date.now()) / 1000) : 0,
      closed_reason: this.closedReason, wrong_tries_left: MAX_WRONG - this.wrong, paired_in_window: this.paired,
    };
  }
}

const error = (code: string, message: string) => ({ error: { code, message } });

function handle(lab: MockLab, req: IncomingMessage, res: ServerResponse, port: number): void {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  lab.requests.push(`${req.method} ${url.pathname}`);
  const origin = MOCK_ORIGINS.find((o) => o === req.headers.origin);
  const reply = (status: number, body: unknown, cors = true, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, {
      ...(cors && origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'close',
    });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) return reply(403, error('forbidden', `Use http://127.0.0.1:${port}.`), false);
  if (!origin) return reply(403, error('forbidden', 'Open the ViRLE dashboard from the tutor launcher.'), false);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'X-ViRLE-Local-Key, Content-Type', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '600',
    });
    res.end();
    return;
  }
  if (req.headers['x-virle-local-key'] !== lab.key) return reply(403, error('forbidden', 'Open the ViRLE dashboard from the tutor launcher.'));
  const method = ROUTES[url.pathname];
  if (method !== req.method) return reply(method ? 405 : 404, error('not_found', 'Unknown local endpoint.'));
  switch (url.pathname) {
    case '/api/local/status': return reply(200, lab.status());
    case '/api/local/pair-window':
      if (!lab.networkOk) return reply(409, error('network_not_24', 'Lab network is not /24'));
      if (lab.expiresAtMs <= Date.now()) return reply(409, error('session_expired', 'The tutor session expired. Restart the launcher.'));
      return reply(200, lab.open());
    case '/api/local/pair-window/close':
      lab.close();
      return reply(200, { pairing_open: false });
  }
  const ids = url.searchParams.get('request_ids')?.split(',').filter(Boolean);
  if (ids && (ids.length > 2000 || !ids.every((i) => /^[a-f0-9]{32}$/.test(i)))) return reply(400, error('invalid_input', 'Use 32-hex request ids.'));
  if (!lab.reviewOn) return reply(404, error('not_found', 'The tutor review database is off.'));
  const rows = lab.answers.filter((a) => !ids || ids.includes(a.request_id));
  if (url.pathname.endsWith('.csv')) return reply(200, `request_id,status\r\n${rows.map((r) => `${r.request_id},${r.status}\r\n`).join('')}`, true, 'text/csv; charset=utf-8');
  return reply(200, rows);
}

export async function startMockLab(lab: MockLab, port = 0): Promise<{ server: Server; base: string; stop(): Promise<void> }> {
  const server = createServer((req, res) => handle(lab, req, res, (server.address() as AddressInfo).port));
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done); });
  return {
    server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}

/** A made-up answer per request id in the tutor fixture; none when it hasn't been generated. */
function fixtureAnswers(): MockAnswer[] {
  let text = '';
  try { text = readFileSync(fileURLToPath(new URL('../fixtures/synthetic-tutor.json', import.meta.url)), 'utf8'); } catch { return []; }
  return [...text.matchAll(/"requestId": "([0-9a-f]{32})"/g)].map(([, id], i): MockAnswer => ({
    request_id: id, session_code: 'a1b2c3d4e5f6', utc: new Date().toISOString(), module: 'M1', scene: 'Masonry', activity_id: 'mock', trigger: 'question',
    status: 'ok', elapsed_ms: 2000, citation_count: 1, answer: `Made-up answer ${i + 1}: bend your knees, keep your back straight and hold the block close to your body.`, helpful: null, clear: null,
  }));
}

async function main(): Promise<void> {
  const lab = new MockLab();
  lab.answers = fixtureAnswers();
  const at = process.argv.indexOf('--state');
  const state = at > 0 ? process.argv[at + 1] : 'ready';
  if (state === 'starting') lab.speechReady = false;
  if (state === 'gemini') lab.geminiOk = false;
  if (state === 'pairing' || state === 'expiring') { lab.open(); lab.pair('a3f9c1'); lab.pair('07be42'); }
  if (state === 'expiring') { lab.deadlineMs = Date.now() + 20_000; lab.expiresAtMs = Date.now() + 2 * 86_400_000; }
  if (state === 'closed') { lab.open(); lab.pair('a3f9c1'); lab.close('timeout'); }
  await startMockLab(lab, 8769);
  console.log(`Mock lab laptop API on 127.0.0.1:8769 (${state}).\nOpen http://localhost:5173/tutor/pair#tutor-key=${MOCK_KEY}`);
  for await (const line of createInterface({ input: process.stdin })) {
    const [cmd, arg] = line.trim().split(/\s+/);
    if (cmd === 'pair') lab.pair(arg);
    else if (cmd === 'wrong') lab.wrongCode();
    else if (cmd === 'open') lab.open();
    else if (cmd === 'close') lab.close();
    else if (cmd === 'expire') lab.deadlineMs = Date.now();
    else if (cmd === 'speech') lab.speechReady = !lab.speechReady;
    else if (cmd === 'gemini') lab.geminiOk = !lab.geminiOk;
    else if (cmd === 'net') lab.networkOk = !lab.networkOk;
    else if (cmd === 'review') lab.reviewOn = !lab.reviewOn;
    else if (cmd === 'days') lab.expiresAtMs = Date.now() + Number(arg) * 86_400_000;
    else if (cmd === 'quit') process.exit(0);
    else console.log('pair [hex6] | wrong | open | close | expire | speech | gemini | days <n> | net | review | quit');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
