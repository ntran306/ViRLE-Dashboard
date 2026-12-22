// Drill-down subsets of the Sessions list, reached by click-through from charts (PLAN.md §5a.1 "Click-through").
// They narrow the already-filtered sessions further and live in the URL next to the global filters (§4.3).
// Pure: no React, no Firebase.
import { answerKey, sessionAnswers } from './aggregate.ts';
import { stateWord } from './statusOverride.ts';
import type { ModuleId, ModuleState, Session } from './types.ts';
import { MODULE_IDS } from './types.ts';

export interface SessionSubset {
  module?: ModuleId;      // with state / lastScene / scene / task
  state?: ModuleState;    // module visit state (needs module)
  lastScene?: string;     // module visit's last scene (needs module)
  scene?: string;         // has ≥ 1 visit to this scene (in `module` when given)
  question?: string;      // answered this question (first answer, §4.2 step 7)
  choice?: string;        // … with this answer: its answerKey, or its code (needs question)
  task?: string;          // has this task (in `module` when given)
}

export const SUBSET_KEYS = ['module', 'state', 'lastScene', 'scene', 'question', 'choice', 'task'] as const;
const STATES: readonly ModuleState[] = ['not_started', 'in_progress', 'completed', 'moved_on', 'left'];

export function parseSubset(search: string | URLSearchParams): SessionSubset {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  const out: SessionSubset = {};
  const module = p.get('module');
  if (module && (MODULE_IDS as readonly string[]).includes(module)) out.module = module as ModuleId;
  const state = p.get('state');
  if (state && (STATES as readonly string[]).includes(state)) out.state = state as ModuleState;
  for (const k of ['lastScene', 'scene', 'question', 'choice', 'task'] as const) {
    const v = p.get(k);
    if (v) out[k] = v;
  }
  return out;
}

/** Adds the subset to `params` (a copy); empty fields are removed. */
export function withSubset(params: URLSearchParams, subset: SessionSubset): URLSearchParams {
  const p = new URLSearchParams(params);
  for (const k of SUBSET_KEYS) p.delete(k);
  for (const k of SUBSET_KEYS) { const v = subset[k]; if (v) p.set(k, v); }
  return p;
}

export const isEmptySubset = (s: SessionSubset): boolean => SUBSET_KEYS.every((k) => !s[k]);

export function matchesSubset(s: Session, sub: SessionSubset): boolean {
  const mv = sub.module ? s.modules[sub.module] : undefined;
  // module alone = started it; module + state = that state (not_started included).
  if (sub.module && (sub.state ? (mv?.state ?? 'not_started') !== sub.state : !mv)) return false;
  if (sub.lastScene && mv?.lastScene !== sub.lastScene) return false;
  const visits = sub.module ? mv?.scenes ?? [] : s.sceneVisits;
  if (sub.scene && !visits.some((v) => v.scene === sub.scene)) return false;
  if (sub.task && !visits.some((v) => v.tasks.some((t) => t.taskId === sub.task))) return false;
  if (sub.question) {
    const a = sessionAnswers(s).find((x) => x.questionId === sub.question);
    if (!a) return false;
    if (sub.choice !== undefined && answerKey(a) !== sub.choice && a.choice !== sub.choice) return false;
  }
  return true;
}

export function applySubset(sessions: readonly Session[], sub: SessionSubset): Session[] {
  return isEmptySubset(sub) ? [...sessions] : sessions.filter((s) => matchesSubset(s, sub));
}

/** Short human summary, e.g. "M2 quit here · last scene “M2 - PreQuestion2”". The state reads as in every legend. */
export function describeSubset(sub: SessionSubset): string {
  const parts: string[] = [];
  if (sub.module) parts.push(sub.state ? `${sub.module} ${stateWord(sub.state)}` : sub.module);
  if (sub.lastScene) parts.push(`last scene “${sub.lastScene}”`);
  if (sub.scene) parts.push(`visited “${sub.scene}”`);
  if (sub.task) parts.push(`task ${sub.task}`);
  if (sub.question) parts.push(sub.choice !== undefined ? `answered ${sub.question} = ${sub.choice}` : `answered ${sub.question}`);
  return parts.join(' · ');
}
