// LOCAL-ONLY replay of the Unity editor captures against the rules (PLAN.md §15.2/§15.3). The captures are editor
// test files on the developer's machine and are NEVER copied into the repo; this file reads them in place and is
// skipped when they are absent (CI, other machines). VIRLE_CAPTURE_DIR overrides the folder.
// Every write of each capture is replayed in arrival order, unauthenticated REST, exactly as the headset sent it, into
// an empty database; every one must succeed, and a second PUT of any event, participant-index entry or tutor record must
// be refused.
// Not replayed: the capture server's own probe, virleTutor writes of captures older than wp9 (an earlier shape), and
// requests the capture server itself refused (status != 200).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PROJECT = 'demo-virle';
const RULES = readFileSync(process.env.RULES_FILE ?? resolve(import.meta.dirname, '../database.rules.json'), 'utf8');
const DIR = process.env.VIRLE_CAPTURE_DIR ?? 'D:/AcademicProjects/virle-capture';

type Rec = { t?: number; method: string; path: string; status?: number; body: unknown };
const SOURCES: [string, string, 'jsonl' | 'shapes'][] = [
  ['wp5 capture.jsonl', join(DIR, 'wp5', 'capture.jsonl'), 'jsonl'],
  ['wp1e capture.jsonl', join(DIR, 'wp1e', 'capture.jsonl'), 'jsonl'],
  ['wp1 write_shapes.json', join(DIR, 'wp1', 'write_shapes.json'), 'shapes'],
  ['wp9 capture.jsonl', join(DIR, 'wp9', 'capture.jsonl'), 'jsonl'],
  ['wp9 sample_records.json', join(DIR, 'wp9', 'sample_records.json'), 'shapes'],
];
const present = SOURCES.filter(([, file]) => existsSync(file));

function load(file: string, kind: 'jsonl' | 'shapes'): Rec[] {
  const text = readFileSync(file, 'utf8');
  if (kind === 'jsonl') return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Rec).filter((r) => r.path); // no path: a marker line between runs
  return (Object.values(JSON.parse(text)) as Rec[]).map((r, i) => ({ ...r, i })).sort((a, b) => (a.t ?? 0) - (b.t ?? 0) || a.i - b.i);
}
const cleanPath = (p: string) => p.replace(/^\/+/, '').replace(/\.json$/, '');

let env: RulesTestEnvironment;
let rest: string;

async function send(method: string, path: string, body: unknown): Promise<[number, string]> {
  const res = await fetch(`${rest}/${path}.json?ns=${PROJECT}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return [res.status, await res.text()];
}

describe.skipIf(present.length === 0)('local capture replay (virle-capture, editor test files, not in the repo)', () => {
  beforeAll(async () => {
    env = await initializeTestEnvironment({ projectId: PROJECT, database: { rules: RULES } });
    const host = env.emulators.database;
    if (!host) throw new Error('database emulator not running (use npm run test:rules)');
    rest = `http://${host.host}:${host.port}`;
  });
  afterAll(async () => env?.cleanup());

  it.each(present)('%s: every write succeeds, every resend of a write-once record is refused', async (name, file, kind) => {
    await env.clearDatabase();
    const recs = load(file, kind);
    const failures: string[] = [];
    const counts = { replayed: 0, events: 0, index: 0, tutor: 0, rows: 0, resendsRefused: 0, skipped: 0 };
    for (const r of recs) {
      const path = cleanPath(r.path);
      if (path === 'probe' || (path.startsWith('virleTutor/') && !name.startsWith('wp9')) || (r.status ?? 200) !== 200) { counts.skipped += 1; continue; }
      const [status, text] = await send(r.method, path, r.body);
      counts.replayed += 1;
      if (status !== 200) { failures.push(`${r.method} ${path} -> ${status} ${text.slice(0, 120)}`); continue; }
      if (path.startsWith('virleEvents/')) counts.events += 1;
      else if (path.startsWith('virleParticipants/')) counts.index += 1;
      else if (path.startsWith('virleTutor/')) counts.tutor += 1;
      else counts.rows += 1;
      if (r.method === 'PUT' && /^virle(Events|Participants|Tutor)\//.test(path)) {
        const [again] = await send('PUT', path, r.body);
        if (again === 401) counts.resendsRefused += 1;
        else failures.push(`resend PUT ${path} -> ${again} (expected 401)`);
      }
    }
    console.log(`[replay] ${name}: ${JSON.stringify(counts)}`);
    expect(failures).toEqual([]);
    expect(counts.replayed).toBeGreaterThan(0);
    expect(counts.resendsRefused).toBe(counts.events + counts.index + counts.tutor);
  });
});
