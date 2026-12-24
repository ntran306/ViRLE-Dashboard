// The path one session took (session page): its scene visits laid over each module's steps (modules.json `steps`), which
// option was taken at a choice, and every try of every scene. Pure: no React, no Firebase.
//
// How a visit was opened, from its `entry`; first match wins:
// | Condition                                         | opened      |
// |---------------------------------------------------|-------------|
// | resume                                            | continued   |
// | replay                                            | replay      |
// | menu_play                                         | module_menu |
// | debug_jump                                        | scenes_list |
// | anything else, and the visit before was this scene | reload     |
// | anything else                                     | next_step   |
//
// The M3 task in the first apps that record it never says it is finished: it ends `quit_early` / `left_scene` even when the person
// goes on to the post-test. So a record-only scene left like that, whose next visit is a later scene of the same module
// opened as the next step, has the outcome `went_on` and counts as done.
//
// State of a step; first match wins:
// | Condition                                                                            | state        |
// |--------------------------------------------------------------------------------------|--------------|
// | a visit finished or went on (`questions`: every scene of the step did)                | done         |
// | a visit is still running                                                             | running      |
// | any visit                                                                            | left         |
// | record-only scene, run older than schemaVersion 3, and the session got that far:      |              |
// |   the step before is done / not recorded, or a later step of the module was visited   | not_recorded |
// | otherwise                                                                            | not_visited  |
import { moduleDef } from './config.ts';
import { questionLabel } from './visuals.ts';
import type { AnswerRec, M4Version, ModuleDef, ModuleId, ModulesConfig, SceneVisit, Session, StepDef } from './types.ts';
import { STUDY_MODULES } from './types.ts';

export type StepState = 'done' | 'left' | 'running' | 'not_visited' | 'not_recorded';
export type Opened = 'next_step' | 'reload' | 'replay' | 'module_menu' | 'scenes_list' | 'continued';
export type Outcome = 'finished' | 'went_on' | 'left_menu' | 'left' | 'session_ended' | 'app_closed' | 'headset_off' | 'crash' | 'running';

export const OPENED_LABEL: Record<Opened, string> = {
  next_step: 'next step', reload: 'reloaded', replay: 'Replay button', module_menu: 'module menu', scenes_list: 'Scenes list',
  continued: 'continued from an earlier run',
};
export const OUTCOME_LABEL: Record<Outcome, string> = {
  finished: 'finished', went_on: 'went on to the next step', left_menu: 'left through the menu', left: 'left early', session_ended: 'session ended here',
  app_closed: 'app closed', headset_off: 'headset taken off', crash: 'stopped, no end recorded', running: 'playing now',
};

export interface Pick { choice: string; text: string; correct: boolean | null }
export interface TryAnswer {
  questionId: string; label: string; graded: boolean;
  /** Every pick of this visit in order, first to last. */
  picks: Pick[];
  /** False: the row counts more tries than it kept, so `picks` misses some. */
  complete: boolean;
}
export interface SceneTry {
  /** The scene's try number inside this run (sceneAttempt). */
  tryNo: number;
  seq: number; sceneVisitId: string; scene: string;
  opened: Opened; outcome: Outcome;
  /** played_again = an earlier try had finished; went_back = none had. */
  repeat: 'first' | 'went_back' | 'played_again';
  startedMs: number; durationSec: number | null;
  answers: TryAnswer[];
  /** Graded questions of this visit, and how many were right at the first pick. */
  right: number; graded: number;
  questionsRetried: number;
  /** Wrong picks before the last one; null = the detail wasn't kept. */
  wrongTries: number | null;
  tasksDone: number;
  /** null = this scene doesn't count mistakes. */
  taskErrors: number | null;
  /** No answers and no tasks. */
  empty: boolean;
}
/** One graded question of a step over all its tries: right first time, right later, or never right. */
export interface QuestionMark { questionId: string; label: string; result: 'first' | 'later' | 'wrong' }
export interface PathOption { scene: string; label: string; picked: boolean; state: StepState; tries: SceneTry[] }
export interface PathStep {
  def: StepDef; module: ModuleId; state: StepState;
  /** The step's scenes: the options of a choice (without those not offered yet), else every scene. */
  options: PathOption[];
  marks: QuestionMark[];
  /** choice: the recorded pick, only when that option was never visited. */
  recordedPick?: string;
}
export interface SessionPath {
  runId: string; m4Version?: M4Version;
  steps: PathStep[];
  /** Visits with a try number above 1, and visits opened from the Scenes list. */
  repeats: number; jumps: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The steps of a module; M4 has another set for the older app version. */
export function stepsOf(def: ModuleDef, old: boolean): StepDef[] {
  return (old ? def.legacy?.steps : undefined) ?? def.steps ?? def.scenes.map((sc) => ({ id: sc, label: sc, kind: 'scene', scenes: [sc] }));
}

function openedBy(v: SceneVisit, before: SceneVisit | undefined): Opened {
  switch (v.entry) {
    case 'resume': return 'continued';
    case 'replay': return 'replay';
    case 'menu_play': return 'module_menu';
    case 'debug_jump': return 'scenes_list';
    default: return before?.scene === v.scene ? 'reload' : 'next_step';
  }
}

function wentOn(v: SceneVisit, next: SceneVisit | undefined, config: ModulesConfig): boolean {
  const mod = moduleDef(config, v.module);
  return v.endReason === 'left_scene' && next?.module === v.module && openedBy(next, v) === 'next_step'
    && mod?.recordOnly.includes(v.scene) === true && mod.scenes.indexOf(next.scene) > mod.scenes.indexOf(v.scene);
}

function outcomeOf(v: SceneVisit, next: SceneVisit | undefined, s: Session, config: ModulesConfig): Outcome {
  if (v.rawStatus === 'completed') return 'finished';
  if (v.rawStatus === 'in_progress') {
    return !next && (s.override?.statusOriginal ?? s.status) === 'in_progress' ? 'running' : 'crash';
  }
  if (wentOn(v, next, config)) return 'went_on';
  if (v.endReason === 'new_participant') return 'session_ended';
  if (v.endReason === 'app_closed') return s.endReason === 'headset_off' || s.endReason === 'crash' ? s.endReason : 'app_closed';
  return next && ['replay', 'menu_play', 'debug_jump'].includes(next.entry) ? 'left_menu' : 'left';
}

/** The picks of one answer: `tries/<n>`, else the older `<question>_attempt<N>` copies, else the first and last pick. */
function picksOf(a: AnswerRec, texts: ReadonlyMap<string, string>): { picks: Pick[]; complete: boolean } {
  const pick = (choice: string, correct: boolean | null): Pick => ({ choice, text: texts.get(`${a.questionId}\u0000${choice}`) ?? choice, correct });
  const older = a.retries.flatMap((r): Pick[] => (isObj(r.value) && typeof r.value.choice === 'string'
    ? [pick(r.value.choice, typeof r.value.correct === 'boolean' ? r.value.correct : null)] : []));
  const kept = a.tries.length ? a.tries.map((t) => pick(t.choice, t.correct)) : older;
  if (kept.length) return { picks: kept, complete: kept.length >= a.attempts };
  const first = pick(a.choice, a.correct);
  if (a.attempts <= 1) return { picks: [first], complete: true };
  return { picks: a.finalChoice && a.finalChoice !== a.choice ? [first, pick(a.finalChoice, null)] : [first], complete: false };
}

/** The readable text of each choice, wherever this session recorded one. */
function choiceTexts(visits: readonly SceneVisit[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const v of visits) for (const a of v.answers) {
    if (a.choiceText) out.set(`${a.questionId}\u0000${a.choice}`, a.choiceText);
    for (const { value: r } of a.retries) {
      if (isObj(r) && typeof r.choice === 'string' && typeof r.choiceText === 'string' && r.choiceText) out.set(`${a.questionId}\u0000${r.choice}`, r.choiceText);
    }
  }
  return out;
}

function marksOf(tries: readonly SceneTry[]): QuestionMark[] {
  const out = new Map<string, QuestionMark>();
  for (const t of tries) for (const a of t.answers) {
    if (!a.graded) continue;
    const seen = out.get(a.questionId);
    if (!seen) {
      out.set(a.questionId, { questionId: a.questionId, label: a.label, result: a.picks[0].correct ? 'first' : a.picks.some((p) => p.correct) ? 'later' : 'wrong' });
    } else if (seen.result === 'wrong' && a.picks.some((p) => p.correct)) seen.result = 'later';
  }
  return [...out.values()];
}

const isDone = (t: SceneTry): boolean => t.outcome === 'finished' || t.outcome === 'went_on';

function stateOf(tries: readonly SceneTry[]): StepState {
  if (tries.some(isDone)) return 'done';
  if (tries.some((t) => t.outcome === 'running')) return 'running';
  return tries.length ? 'left' : 'not_visited';
}

/** The option the app recorded as picked: the latest visit outside the options themselves that has it. */
function recordedPick(def: StepDef, visits: readonly SceneVisit[]): string | undefined {
  for (const v of [...visits].reverse()) {
    if (def.scenes.includes(v.scene)) continue;
    const a = def.pickAnswer ? v.answers.find((x) => x.questionId === def.pickAnswer) : undefined;
    const r = def.pickResult ? v.results?.[def.pickResult] : undefined;
    const value = a ? a.tries.at(-1)?.choice || a.finalChoice || a.choice : typeof r === 'string' ? r : '';
    if (value) return def.optionLabels?.find((l) => l.toLowerCase() === value.toLowerCase()) ?? value;
  }
  return undefined;
}

const isV3 = (s: Session): boolean => (s.schemaVersion ?? 0) >= 3;
/**
 * The older app played both M4 scenes one after the other: nothing to choose. Every schemaVersion 3 app has the choice,
 * also when the session opened Social or Ethical straight from the Scenes list (`m4Version` reads "old" there, as no
 * pre or post scene was visited).
 */
export const usesOldM4 = (s: Session): boolean => !isV3(s) && s.m4Version !== 'new';

export function sessionPath(s: Session, config: ModulesConfig): SessionPath {
  const visits = s.sceneVisits;
  const texts = choiceTexts(visits);
  const tries = new Map<string, SceneTry[]>();
  visits.forEach((v, i) => {
    const key = `${v.module}\u0000${v.scene}`;
    const earlier = tries.get(key) ?? [];
    const answers = v.answers.map((a): TryAnswer => ({
      questionId: a.questionId, label: questionLabel(a, config), graded: a.graded, ...picksOf(a, texts),
    }));
    const graded = answers.filter((a) => a.graded);
    const counted = v.tasks.filter((t) => t.errors !== undefined);
    earlier.push({
      tryNo: v.sceneAttempt, seq: v.seq, sceneVisitId: v.sceneVisitId, scene: v.scene,
      opened: openedBy(v, visits[i - 1]), outcome: outcomeOf(v, visits[i + 1], s, config),
      repeat: v.sceneAttempt <= 1 ? 'first' : earlier.some(isDone) ? 'played_again' : 'went_back',
      startedMs: v.startedMs,
      durationSec: v.durationSec ?? (v.endedMs !== undefined ? Math.max(0, v.endedMs - v.startedMs) / 1000 : null),
      answers, graded: graded.length, right: graded.filter((a) => a.picks[0].correct === true).length,
      questionsRetried: graded.filter((a) => a.picks.length > 1 || !a.complete).length,
      wrongTries: graded.every((a) => a.complete) ? graded.reduce((n, a) => n + a.picks.slice(0, -1).filter((p) => p.correct === false).length, 0) : null,
      tasksDone: v.tasks.filter((t) => t.success !== false).length,
      taskErrors: counted.length ? counted.reduce((n, t) => n + (t.errors ?? 0), 0) : null,
      empty: v.answers.length === 0 && v.tasks.length === 0,
    });
    tries.set(key, earlier);
  });

  const v3 = isV3(s);
  const steps: PathStep[] = STUDY_MODULES.flatMap((module): PathStep[] => {
    const mod = moduleDef(config, module);
    if (!mod) return [];
    const inModule = visits.filter((v) => v.module === module);
    const out = stepsOf(mod, usesOldM4(s)).map((def): PathStep => {
      const options = def.scenes.map((scene, i): PathOption => {
        const t = tries.get(`${module}\u0000${scene}`) ?? [];
        return { scene, label: def.optionLabels?.[i] ?? (def.kind === 'questions' ? `Q${i + 1}` : def.label), picked: t.length > 0, state: stateOf(t), tries: t };
      }).filter((o) => o.picked || !def.notOffered?.includes(o.scene));
      const all = options.flatMap((o) => o.tries).sort((a, b) => a.seq - b.seq);
      const state = def.kind === 'questions' && !options.every((o) => o.state === 'done')
        ? (all.some((t) => t.outcome === 'running') ? 'running' : all.length ? 'left' : 'not_visited')
        : stateOf(all);
      const pick = def.kind === 'choice' ? recordedPick(def, inModule) : undefined;
      return {
        def, module, state, options, marks: marksOf(all),
        ...(pick && !options.some((o) => o.picked && o.label === pick) ? { recordedPick: pick } : {}),
      };
    });
    if (v3) return out;
    out.forEach((st, i) => {
      if (st.state !== 'not_visited' || !st.def.scenes.every((sc) => mod.recordOnly.includes(sc))) return;
      const before = out[i - 1]?.state;
      if (before === 'done' || before === 'not_recorded' || out.slice(i + 1).some((x) => x.options.some((o) => o.picked))) {
        st.state = 'not_recorded';
        for (const o of st.options) o.state = 'not_recorded';
      }
    });
    return out;
  });
  const all = [...tries.values()].flat();
  return {
    runId: s.runId, ...(s.m4Version ? { m4Version: s.m4Version } : {}), steps,
    repeats: all.filter((t) => t.tryNo > 1).length, jumps: all.filter((t) => t.opened === 'scenes_list').length,
  };
}

const cache = new WeakMap<ModulesConfig, WeakMap<Session, SessionPath>>();
/** `sessionPath`, worked out once per session: tables and charts over every session read it. */
export function pathOf(s: Session, config: ModulesConfig): SessionPath {
  let bySession = cache.get(config);
  if (!bySession) cache.set(config, bySession = new WeakMap());
  let p = bySession.get(s);
  if (!p) bySession.set(s, p = sessionPath(s, config));
  return p;
}

/** What was picked at each choice, in visit order: "Drywall + Laborers", or "Drywall (not finished)" when none was finished. */
export function choicesOf(p: SessionPath): { m1?: string; m3?: string; m4?: string } {
  const of = (module: ModuleId): string | undefined => {
    const step = p.steps.find((x) => x.module === module && x.def.kind === 'choice');
    if (!step) return undefined;
    const visited = step.options.filter((o) => o.picked).sort((a, b) => a.tries[0].seq - b.tries[0].seq);
    const done = visited.filter((o) => o.state === 'done');
    if (done.length) return done.map((o) => o.label).join(' + ');
    return visited.length ? `${visited.map((o) => o.label).join(' + ')} (${step.state === 'running' ? 'playing now' : 'not finished'})` : undefined;
  };
  const m1 = of('M1'), m3 = of('M3'), m4 = of('M4');
  return { ...(m1 ? { m1 } : {}), ...(m3 ? { m3 } : {}), ...(m4 ? { m4 } : {}) };
}

/** "M1 Drywall · M4 Social": every choice of a session on one line; empty when it reached none. */
export function choicesText(p: SessionPath): string {
  const c = choicesOf(p);
  return [c.m1 && `M1 ${c.m1}`, c.m3 && `M3 ${c.m3}`, c.m4 && `M4 ${c.m4}`].filter(Boolean).join(' · ');
}

/** Per module: visits with a try number above 1, and graded questions answered more than once. */
export function repeatsOf(p: SessionPath): Partial<Record<ModuleId, { scenes: number; questions: number }>> {
  const out: Partial<Record<ModuleId, { scenes: number; questions: number }>> = {};
  for (const st of p.steps) for (const t of st.options.flatMap((o) => o.tries)) {
    const r = out[st.module] ??= { scenes: 0, questions: 0 };
    if (t.tryNo > 1) r.scenes += 1;
    r.questions += t.questionsRetried;
  }
  return out;
}

/**
 * The runs of one person, oldest first (run 1 = the first). Only typed IDs name a person: older "User12" numbers were
 * counted by the app, so equal numbers there may be different people and give an empty list.
 */
export function personRuns(sessions: readonly Session[], participantId: string): Session[] {
  return sessions.filter((s) => s.participantId === participantId && s.participantIdSource === 'typed')
    .sort((a, b) => a.startedMs - b.startedMs || (a.runId < b.runId ? -1 : 1));
}
