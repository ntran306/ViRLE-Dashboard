// One shared, lazily computed view of the data per (dataset, global filters), so a route change reuses the
// aggregates the previous page already computed (§8 M3: route change to a session ≤ 200 ms).
// Population first: study data only unless `dev` (show dev trials); then the model's global filters.
import { aggregateAll, applyFilters, defaultConfig, type AllAggregates, type Dataset, type ModulesConfig, type Session } from '../model/index.ts';
import { classifySessions, type DevTrialFlag, type StudyDecision } from '../model/studyFilter.ts';
import { serializeView, type ViewFilters } from './url.ts';

export interface Analysis {
  dataset: Dataset;
  filters: ViewFilters;
  config: ModulesConfig;
  /** Sessions in the population (study only, or all with `dev`) passing the global filters. */
  sessions: Session[];
  /** Study sessions / dev trials in the whole dataset, before the other filters. */
  studyCount: number;
  devCount: number;
  /** Size of the population the filters apply to (studyCount, or all sessions with `dev`). */
  poolCount: number;
  /** All §4.1/§5a.8 aggregates over `sessions`, computed on first use. */
  all(): AllAggregates;
  /** Unfiltered lookup by runId (a session page opens even if the filters or the study rule hide that run). */
  byRunId(runId: string): Session | undefined;
  /** Study or dev trial, and why. */
  study(runId: string): StudyDecision;
}

interface Split { decisions: Map<string, StudyDecision>; study: Session[] }

type Flags = ReadonlyMap<string, DevTrialFlag>;
const cache = new WeakMap<Dataset, { flags: Flags | undefined; split: Split; byFilter: Map<string, Analysis> }>();
const STUDY: StudyDecision = { included: true, source: 'auto', reasons: [] };

/** `flags`: manual study / dev-trial flags from dashboardFlags/, keyed by runId (missing = the automatic rule). */
function split(dataset: Dataset, config: ModulesConfig, flags?: Flags): Split {
  const decisions = classifySessions(dataset.sessions, config.studyFilter, flags);
  return { decisions, study: dataset.sessions.filter((s) => decisions.get(s.runId)?.included) };
}

/** `flags` must keep its identity until it changes (a new map per snapshot), or the cache is rebuilt every call. */
export function getAnalysis(dataset: Dataset, filters: ViewFilters, config: ModulesConfig = defaultConfig, flags?: Flags): Analysis {
  let entry = cache.get(dataset);
  if (!entry || entry.flags !== flags) cache.set(dataset, (entry = { flags, split: split(dataset, config, flags), byFilter: new Map() }));
  const { split: sp, byFilter } = entry;
  const key = serializeView(filters);
  const hit = byFilter.get(key);
  if (hit) return hit;
  const pool = filters.dev ? dataset.sessions : sp.study;
  const sessions = applyFilters(pool, filters);
  let all: AllAggregates | undefined;
  let index: Map<string, Session> | undefined;
  const a: Analysis = {
    dataset, filters, config, sessions,
    studyCount: sp.study.length,
    devCount: dataset.sessions.length - sp.study.length,
    poolCount: pool.length,
    all: () => (all ??= aggregateAll(sessions, config)),
    byRunId: (runId) => (index ??= new Map(dataset.sessions.map((s) => [s.runId, s]))).get(runId),
    study: (runId) => sp.decisions.get(runId) ?? STUDY,
  };
  if (byFilter.size > 20) byFilter.clear();
  byFilter.set(key, a);
  return a;
}
