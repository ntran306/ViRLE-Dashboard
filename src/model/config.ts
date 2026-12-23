// Module config helpers (PLAN.md §3). `required(M) = scenes − optional − recordOnly − untracked`.
import rawConfig from '../config/modules.json';
import type { LegacyLayout, ModuleDef, ModuleId, ModulesConfig, Phase, QuestionPairConfig, StepDef, StudyFilterConfig } from './types.ts';
import { MODULE_IDS } from './types.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const numOr = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const isModuleId = (v: unknown): v is ModuleId => typeof v === 'string' && (MODULE_IDS as readonly string[]).includes(v);
const countOr = (v: unknown, d: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : d);
const phaseOrNull = (v: unknown): Phase | null => (v === 'pre' || v === 'post' || v === 'in_module' ? v : null);

/** modules.json `steps`: entries without an id, a label, a known kind or a scene are dropped; undefined when none is left. */
function parseSteps(v: unknown): StepDef[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const steps = v.flatMap((x): StepDef[] => {
    if (!isObj(x) || typeof x.id !== 'string' || typeof x.label !== 'string') return [];
    const scenes = strList(x.scenes), kind = x.kind;
    if (!scenes.length || (kind !== 'scene' && kind !== 'choice' && kind !== 'questions')) return [];
    const optionLabels = strList(x.optionLabels), notOffered = strList(x.notOffered);
    return [{
      id: x.id, label: x.label, kind, scenes,
      ...(optionLabels.length === scenes.length ? { optionLabels } : {}),
      ...(notOffered.length ? { notOffered } : {}),
      ...(typeof x.pickAnswer === 'string' ? { pickAnswer: x.pickAnswer } : {}),
      ...(typeof x.pickResult === 'string' ? { pickResult: x.pickResult } : {}),
    }];
  });
  return steps.length ? steps : undefined;
}

/** modules.json `legacy` of one module; undefined when absent or without any `detectAbsent` scene. */
function parseLegacy(v: unknown): LegacyLayout | undefined {
  if (!isObj(v)) return undefined;
  const detectAbsent = strList(v.detectAbsent);
  if (detectAbsent.length === 0) return undefined;
  const steps = parseSteps(v.steps);
  return { detectAbsent, optional: strList(v.optional), optionalMin: countOr(v.optionalMin, 1), requirePhase: phaseOrNull(v.requirePhase), ...(steps ? { steps } : {}) };
}

/** Validates a parsed modules.json; throws on a shape the dashboard can't use. */
export function parseConfig(json: unknown): ModulesConfig {
  if (!isObj(json) || !Array.isArray(json.modules)) throw new Error('modules.json: expected { modules: [...] }');
  const modules: ModuleDef[] = json.modules.map((m, i) => {
    if (!isObj(m) || !isModuleId(m.id) || m.id === 'unlisted') throw new Error(`modules.json: modules[${i}] has no valid id`);
    return {
      id: m.id,
      title: typeof m.title === 'string' ? m.title : m.id,
      subtitle: typeof m.subtitle === 'string' ? m.subtitle : '',
      scenes: strList(m.scenes),
      optional: strList(m.optional),
      untracked: strList(m.untracked),
      // Unity's ModuleMenuConfig calls the list `recordOnlyScenes`; modules.json uses `recordOnly` (either is read).
      recordOnly: strList(m.recordOnly ?? m.recordOnlyScenes).filter((s) => !strList(m.optional).includes(s)),
      optionalMin: countOr(m.optionalMin, 1),
      ...(parseLegacy(m.legacy) ? { legacy: parseLegacy(m.legacy) } : {}),
      ...(parseSteps(m.steps) ? { steps: parseSteps(m.steps) } : {}),
    };
  });
  const questionPairs: QuestionPairConfig[] = Array.isArray(json.questionPairs)
    ? json.questionPairs.flatMap((p): QuestionPairConfig[] =>
        isObj(p) && isModuleId(p.module) && typeof p.pre === 'string' && typeof p.post === 'string'
          ? [{ module: p.module, pre: p.pre, post: p.post, ...(typeof p.topic === 'string' && p.topic.trim() ? { topic: p.topic.trim() } : {}) }]
          : [])
    : [];
  return {
    staleAfterHours: numOr(json.staleAfterHours, 6),
    smallN: numOr(json.smallN, 3),
    itemAnalysisMinN: numOr(json.itemAnalysisMinN, 10),
    studyTargetSessions: typeof json.studyTargetSessions === 'number' ? json.studyTargetSessions : null,
    questionPairs,
    studyFilter: parseStudyFilter(json.studyFilter),
    questionText: isObj(json.questionText)
      ? Object.fromEntries(Object.entries(json.questionText).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''))
      : {},
    modules,
  };
}

/** modules.json `studyFilter`; null when absent. Malformed fields fall back to "no rule". */
export function parseStudyFilter(v: unknown): StudyFilterConfig | null {
  if (!isObj(v)) return null;
  const day = typeof v.startedOnOrAfter === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.startedOnOrAfter) ? v.startedOnOrAfter : null;
  return {
    environments: strList(v.environments),
    startedOnOrAfter: day,
    minParticipantNumber: typeof v.minParticipantNumber === 'number' && Number.isFinite(v.minParticipantNumber) ? v.minParticipantNumber : null,
    excludeRunIds: strList(v.excludeRunIds),
    includeRunIds: strList(v.includeRunIds),
  };
}

/** The committed src/config/modules.json. */
export const defaultConfig: ModulesConfig = parseConfig(rawConfig);

export function moduleDef(config: ModulesConfig, id: ModuleId): ModuleDef | undefined {
  return config.modules.find((m) => m.id === id);
}

/** The one display name of a module, everywhere (charts, tables, switchers, PNG and CSV): "M0 Welcome to the Job Site". */
export function moduleLabel(config: ModulesConfig, id: ModuleId): string {
  const sub = moduleDef(config, id)?.subtitle;
  return sub ? `${id} ${sub}` : id;
}

/** required(M) = scenes − optional − recordOnly − untracked, in config order. */
export function requiredScenes(def: ModuleDef): string[] {
  return def.scenes.filter((s) => !def.optional.includes(s) && !def.untracked.includes(s) && !def.recordOnly.includes(s));
}

/** Scenes that never count for completion and whose rows may be absent without a warning: recordOnly + untracked. */
export function uncountedScenes(def: ModuleDef): string[] {
  return def.scenes.filter((s) => def.untracked.includes(s) || def.recordOnly.includes(s));
}

/** How many optional scenes a complete module needs: `optionalMin`, capped at the number of optional scenes. */
export function optionalNeeded(def: ModuleDef): number {
  return Math.min(def.optionalMin, def.optional.length);
}

/** Scenes that can produce rows (scenes − untracked; recordOnly scenes do write rows), in config order. */
export function trackedScenes(def: ModuleDef): string[] {
  return def.scenes.filter((s) => !def.untracked.includes(s));
}
