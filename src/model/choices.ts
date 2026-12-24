// Which scenes people chose, over many sessions: the steps of a module in order, how many sessions opened each one, and
// at a choice (M1 trade, M3 task, M4 scenario) how many opened each option. M2 has no choice, only its steps.
// One session counts once per box, in its best state there (sessionPath.ts); someone who played two options counts in
// both. The older app version of M4 (Social, then Ethical, nothing to choose) gets a path of its own.
// Pure: no React, no Firebase.
import { moduleDef } from './config.ts';
import { pathOf, stepsOf, usesOldM4, type PathOption, type PathStep, type StepState } from './sessionPath.ts';
import type { ModuleId, ModulesConfig, Session, StepDef } from './types.ts';

/** Run ids by the state the session reached there; `pickedOnly` = picked, but never opened. */
export interface BoxRuns { done: string[]; left: string[]; running: string[]; notRecorded: string[]; pickedOnly: string[] }
export interface ChosenBox { key: string; label: string; runs: BoxRuns }
export interface ChosenStep extends ChosenBox {
  def: StepDef;
  /** The options of a choice; empty for every other step. */
  options: ChosenBox[];
  /** choice: sessions that opened more than one option. */
  several: string[];
}
export interface ChosenPath {
  module: ModuleId;
  /** The older M4, with nothing to choose. */
  old: boolean;
  /** Sessions with a visit in the module. */
  runIds: string[];
  steps: ChosenStep[];
}

/** Sessions that opened the box. */
export const opened = (b: ChosenBox): string[] => [...b.runs.done, ...b.runs.left, ...b.runs.running];

const LIST: Record<StepState, keyof BoxRuns | null> = { done: 'done', left: 'left', running: 'running', not_recorded: 'notRecorded', not_visited: null };
const empty = (key: string, label: string): ChosenBox => ({ key, label, runs: { done: [], left: [], running: [], notRecorded: [], pickedOnly: [] } });
const add = (box: ChosenBox, state: StepState, runId: string) => { const list = LIST[state]; if (list) box.runs[list].push(runId); };

function pathFor(sessions: readonly Session[], config: ModulesConfig, module: ModuleId, old: boolean): ChosenPath {
  const mod = moduleDef(config, module);
  const base = old ? `${module}-older` : module;
  const here = sessions.filter((s) => s.modules[module] && (module !== 'M4' || usesOldM4(s) === old));
  const walked = here.map((s) => ({ runId: s.runId, steps: pathOf(s, config).steps.filter((x) => x.module === module) }));
  const steps = (mod ? stepsOf(mod, old) : []).map((def): ChosenStep => {
    const mine = walked.flatMap(({ runId, steps: all }): { runId: string; step: PathStep }[] => all.filter((x) => x.def.id === def.id).map((step) => ({ runId, step })));
    const box = empty(`${base}/${def.id}`, def.label);
    for (const { runId, step } of mine) add(box, step.state, runId);
    const played = (step: PathStep): PathOption[] => step.options.filter((o) => o.picked);
    const options = def.kind !== 'choice' ? [] : def.scenes.flatMap((scene, i): ChosenBox[] => {
      const label = def.optionLabels?.[i] ?? scene;
      const o = empty(`${box.key}/${scene}`, label);
      for (const { runId, step } of mine) {
        const taken = step.options.find((x) => x.scene === scene);
        if (taken) add(o, taken.state, runId);
        if (step.recordedPick === label) o.runs.pickedOnly.push(runId);
      }
      const seen = Object.values(o.runs).some((r) => r.length > 0);
      return seen || !def.notOffered?.includes(scene) ? [o] : [];
    });
    return { ...box, def, options, several: mine.filter(({ step }) => def.kind === 'choice' && played(step).length > 1).map((x) => x.runId) };
  });
  return { module, old, runIds: here.map((s) => s.runId), steps };
}

/** The module's path; for M4 also the older one when a session took it. */
export function chosenPaths(sessions: readonly Session[], config: ModulesConfig, module: ModuleId): ChosenPath[] {
  const now = pathFor(sessions, config, module, false);
  if (module !== 'M4') return [now];
  const older = pathFor(sessions, config, module, true);
  return older.runIds.length ? [now, older] : [now];
}

/** The box behind a `?step=` link, e.g. `M4/scenario/SocialIssues`: its name and the sessions that opened it. */
export function findStep(sessions: readonly Session[], config: ModulesConfig, key: string): { label: string; runIds: string[] } | undefined {
  const module = key.split(/[/-]/)[0] as ModuleId;
  if (!moduleDef(config, module)) return undefined;
  for (const path of chosenPaths(sessions, config, module)) for (const step of path.steps) {
    const name = `${module}${path.old ? ' (older version)' : ''} · ${step.label}`;
    if (step.key === key) return { label: name, runIds: opened(step) };
    const o = step.options.find((x) => x.key === key);
    if (o) return { label: `${name}: ${o.label}`, runIds: opened(o) };
  }
  return undefined;
}
