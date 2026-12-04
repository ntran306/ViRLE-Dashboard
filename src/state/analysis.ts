// One shared, lazily computed view of the data per (dataset, global filters), so a route change reuses the
// aggregates the previous page already computed (§8 M3: route change to a session ≤ 200 ms).
import { aggregateAll, applyFilters, defaultConfig, serializeFilters, type AllAggregates, type Dataset, type Filters, type ModulesConfig, type Session } from '../model/index.ts';

export interface Analysis {
  dataset: Dataset;
  filters: Filters;
  config: ModulesConfig;
  /** Sessions passing the global filters. */
  sessions: Session[];
  /** All §4.1/§5a.8 aggregates over `sessions`, computed on first use. */
  all(): AllAggregates;
  /** Unfiltered lookup by runId (a session page opens even if the filters hide that run). */
  byRunId(runId: string): Session | undefined;
}

const cache = new WeakMap<Dataset, Map<string, Analysis>>();

export function getAnalysis(dataset: Dataset, filters: Filters, config: ModulesConfig = defaultConfig): Analysis {
  let byFilter = cache.get(dataset);
  if (!byFilter) cache.set(dataset, (byFilter = new Map()));
  const key = serializeFilters(filters);
  const hit = byFilter.get(key);
  if (hit) return hit;
  const sessions = applyFilters(dataset.sessions, filters);
  let all: AllAggregates | undefined;
  let index: Map<string, Session> | undefined;
  const a: Analysis = {
    dataset, filters, config, sessions,
    all: () => (all ??= aggregateAll(sessions, config)),
    byRunId: (runId) => (index ??= new Map(dataset.sessions.map((s) => [s.runId, s]))).get(runId),
  };
  if (byFilter.size > 20) byFilter.clear();
  byFilter.set(key, a);
  return a;
}
