// Live monitor (DEV_TASKS D1, §6.1): who is in a headset right now, where, for how long, and alerts. Pure.
//
// | Alert       | Rule (now = the page's clock, ticking every LIVE.tickMs)        | Level                                         |
// |-------------|------------------------------------------------------------------|-----------------------------------------------|
// | no activity | now − lastActivity > LIVE.noActivityMin                          | amber; red once the run sends lastHeartbeatAtMs (Unity A5) |
// | long scene  | now − current scene start > LIVE.longSceneMin                    | red                                           |
//
// A session is listed while its status is `in_progress` (B4) AND its last activity is still inside the B4 window
// (modules.json staleAfterHours): the data only re-normalizes on a new snapshot, so a run that goes quiet would
// otherwise stay "in progress" on this page until the next write.
import type { ModulesConfig, SceneVisit, Session } from './types.ts';

/** Tunables (minutes / ms). */
export const LIVE = {
  /** "No activity" alert after this many minutes without activity. */
  noActivityMin: 2,
  /** "Long scene" alert after this many minutes in one scene. */
  longSceneMin: 20,
  /** Timer refresh on the page. */
  tickMs: 15_000,
} as const;

export type AlertLevel = 'amber' | 'red';
export interface LiveAlert { kind: 'no_activity' | 'long_scene'; level: AlertLevel; text: string }

export interface LiveRow {
  runId: string;
  participantId: string;
  environment: Session['environment'];
  /** The newest scene visit without an end (`endedUtc`), if any. */
  scene?: string;
  module?: SceneVisit['module'];
  sceneStartedMs?: number;
  /** now − current scene start, seconds (null without an open scene). */
  inSceneSec: number | null;
  /** now − last activity, seconds (null when the run has no activity time). */
  sinceActivitySec: number | null;
  /** The run sends a heartbeat (A5): "no activity" is then red. */
  heartbeat: boolean;
  startedMs: number;
  alerts: LiveAlert[];
}

const MIN = 60_000;

/** The scene a session is in: the newest visit (highest seq) with no end time. */
export function currentScene(s: Session): SceneVisit | undefined {
  for (let i = s.sceneVisits.length - 1; i >= 0; i--) if (s.sceneVisits[i].endedMs === undefined) return s.sceneVisits[i];
  return undefined;
}

/** The alerts of one session at `nowMs`. */
export function liveAlerts(sinceActivityMs: number | null, inSceneMs: number | null, heartbeat: boolean): LiveAlert[] {
  const out: LiveAlert[] = [];
  if (sinceActivityMs !== null && sinceActivityMs > LIVE.noActivityMin * MIN) {
    out.push({
      kind: 'no_activity', level: heartbeat ? 'red' : 'amber',
      text: heartbeat ? `Heartbeat stopped > ${LIVE.noActivityMin} min` : `No activity > ${LIVE.noActivityMin} min`,
    });
  }
  if (inSceneMs !== null && inSceneMs > LIVE.longSceneMin * MIN) out.push({ kind: 'long_scene', level: 'red', text: `In this scene > ${LIVE.longSceneMin} min` });
  return out;
}

/** True while the session counts as in progress at `nowMs`. */
export function isLive(s: Session, nowMs: number, config: Pick<ModulesConfig, 'staleAfterHours'>): boolean {
  if (s.status !== 'in_progress') return false;
  const last = s.lastActivityMs ?? s.startedMs;
  return nowMs - last <= config.staleAfterHours * 60 * MIN;
}

/** One row per live session, longest without activity first. */
export function liveRows(sessions: readonly Session[], nowMs: number, config: Pick<ModulesConfig, 'staleAfterHours'>): LiveRow[] {
  return sessions.filter((s) => isLive(s, nowMs, config)).map((s) => {
    const v = currentScene(s);
    const inSceneMs = v ? Math.max(0, nowMs - v.startedMs) : null;
    const sinceMs = s.lastActivityMs !== undefined ? Math.max(0, nowMs - s.lastActivityMs) : null;
    const heartbeat = s.lastHeartbeatMs !== undefined;
    return {
      runId: s.runId, participantId: s.participantId, environment: s.environment,
      ...(v ? { scene: v.scene, module: v.module, sceneStartedMs: v.startedMs } : {}),
      inSceneSec: inSceneMs === null ? null : inSceneMs / 1000,
      sinceActivitySec: sinceMs === null ? null : sinceMs / 1000,
      heartbeat, startedMs: s.startedMs,
      alerts: liveAlerts(sinceMs, inSceneMs, heartbeat),
    };
  }).sort((a, b) => (b.sinceActivitySec ?? -1) - (a.sinceActivitySec ?? -1) || a.startedMs - b.startedMs);
}

/** "12 s", "4 min", "1 h 05 min". */
export function fmtElapsed(sec: number | null): string {
  if (sec === null) return '–';
  if (sec < 60) return `${Math.floor(sec)} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}
