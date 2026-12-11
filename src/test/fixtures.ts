// Test-only helpers: load fixtures from disk and build tiny raw `virle` nodes by hand.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** `now` the hand-written cases.json was written against (2026-12-02T12:00:00Z). */
export const CASES_NOW = Date.UTC(2026, 11, 2, 12, 0, 0);

export function loadFixture(name: string): unknown {
  const path = `${ROOT}fixtures/${name}.json`;
  if (!existsSync(path)) throw new Error(`${path} missing — run \`npm run fixture\``);
  const json: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return typeof json === 'object' && json !== null && 'virle' in json ? json.virle : json;
}

type Obj = Record<string, unknown>;
export interface RowIn {
  seq: number; module: string; scene: string; status?: string; startedAtMs: number;
  endedAtMs?: number; lastActivityAtMs?: number; durationSec?: number; sceneAttempt?: number; entry?: string;
  answers?: Obj; tasks?: Obj; metrics?: Obj; groupKey?: string; extra?: Obj;
}
export interface RunIn {
  runId: string; participantId?: string; environment?: string; status?: string; startedAtMs: number;
  lastActivityAtMs?: number; durationSec?: number; endedAtMs?: number; modulesCompleted?: Obj; noRunRow?: boolean;
  /** More run-row fields (endReason, m4Version, scenes, lastHeartbeatAtMs, …). */
  extra?: Obj;
  rows: RowIn[];
}

/** Builds a raw `virle` node from compact run specs (rows get groupKey `g_<scene>` unless given). */
export function rawVirle(...runs: RunIn[]): Obj {
  const virle: Obj = { userCounter: runs.length, runs: {} };
  for (const r of runs) {
    if (!r.noRunRow) {
      (virle.runs as Obj)[r.runId] = {
        participantId: r.participantId ?? 'User1', runId: r.runId, environment: r.environment ?? 'device', schemaVersion: 2,
        status: r.status ?? 'completed', startedAtMs: r.startedAtMs,
        ...(r.lastActivityAtMs !== undefined ? { lastActivityAtMs: r.lastActivityAtMs } : {}),
        ...(r.durationSec !== undefined ? { durationSec: r.durationSec } : {}),
        ...(r.endedAtMs !== undefined ? { endedAtMs: r.endedAtMs } : {}),
        ...(r.modulesCompleted ? { modulesCompleted: r.modulesCompleted } : {}),
        ...r.extra,
      };
    }
    for (const row of r.rows) {
      const g = row.groupKey ?? `g_${row.scene.replace(/\W+/g, '_')}`;
      const group = (virle[g] ??= {}) as Obj;
      const key = `${r.runId}_${String(row.seq).padStart(2, '0')}`;
      group[key] = {
        participantId: r.participantId ?? 'User1', runId: r.runId, sessionId: key, seq: row.seq,
        module: row.module, scene: row.scene, environment: r.environment ?? 'device', schemaVersion: 2,
        sceneAttempt: row.sceneAttempt ?? 1, entry: row.entry ?? 'next_scene', status: row.status ?? 'completed',
        startedAtMs: row.startedAtMs,
        ...(row.endedAtMs !== undefined ? { endedAtMs: row.endedAtMs } : {}),
        ...(row.lastActivityAtMs !== undefined ? { lastActivityAtMs: row.lastActivityAtMs } : {}),
        ...(row.durationSec !== undefined ? { durationSec: row.durationSec } : {}),
        ...(row.answers ? { answers: row.answers } : {}),
        ...(row.tasks ? { tasks: row.tasks } : {}),
        ...(row.metrics ? { metrics: row.metrics } : {}),
        ...row.extra,
      };
    }
  }
  return virle;
}

/** A graded answer record in the raw shape. */
export function rawAnswer(phase: 'pre' | 'post' | 'in_module', choice: string, correct: boolean | null, order = 1, extra: Obj = {}): Obj {
  return { phase, choice, correct, graded: correct !== null, attempts: 1, finalChoice: choice, order, tSec: 10 * order, ...extra };
}
