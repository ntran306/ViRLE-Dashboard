// One shared, lazily computed view of the data per (dataset, global filters), so a route change reuses the
// aggregates the previous page already computed (§8 M3: route change to a session ≤ 200 ms).
// Population first: study data only unless `dev` (show dev trials); then the model's global filters.
// Status overrides (dashboardStatus/) are applied before anything else, so every count, filter, chart, table and CSV
// sees the effective overall status; the computed one stays on `session.override`. Module data is never overridden.
// Custom labels (PLAN §14) are a filter only, applied last (?labels= any of, ?nolabels= none of); they never change a
// status, the study / dev-trial split or the pool counts. Without label data (signed out, read denied) the label
// filter is ignored rather than emptying every view.
import { aggregateAll, applyFilters, defaultConfig, facetOptions, visibleFacets, type AllAggregates, type Dataset, type Facet, type FacetOption, type ModulesConfig, type Session } from '../model/index.ts';
import { applyStatusOverrides, type StatusOverride } from '../model/statusOverride.ts';
import { applyLabelFilter, hasLabelFilter, NO_LABEL_FILTER, type LabelData, type LabelFilter } from '../model/labels.ts';
import { classifySessions, type DevTrialFlag, type StudyDecision } from '../model/studyFilter.ts';
import { labelFilterOf, serializeView, type ViewFilters } from './url.ts';

export interface Analysis {
  dataset: Dataset;
  filters: ViewFilters;
  config: ModulesConfig;
  /** Sessions in the population (study only, or all with `dev`) passing the global filters. */
  sessions: Session[];
  /** Every session in the dataset, before the study rule and the filters, with status overrides applied. */
  allSessions: Session[];
  /** Study sessions / dev trials in the whole dataset, before the other filters. */
  studyCount: number;
  devCount: number;
  /** Size of the population the filters apply to (studyCount, or all sessions with `dev`). */
  poolCount: number;
  /** The subgroup filters (D7) worth showing: more than one value in the population, or set in the URL. */
  facetChoices(): FacetChoice[];
  /** All §4.1/§5a.8 aggregates over `sessions`, computed on first use. */
  all(): AllAggregates;
  /** Unfiltered lookup by runId (a session page opens even if the filters or the study rule hide that run). */
  byRunId(runId: string): Session | undefined;
  /** Study or dev trial, and why. */
  study(runId: string): StudyDecision;
  /** The label filter that was applied (empty when there is none, or no label data to apply it with). */
  labelFilter: LabelFilter;
}

/** One subgroup filter control: its values and their session counts in the population (before any filter). */
export interface FacetChoice { facet: Facet; options: FacetOption[] }

interface Split { decisions: Map<string, StudyDecision>; all: Session[]; study: Session[] }

type Flags = ReadonlyMap<string, DevTrialFlag>;
type Overrides = ReadonlyMap<string, StatusOverride>;
interface Entry {
  flags: Flags | undefined;
  overrides: Overrides | undefined;
  split: Split;
  /** Views without a label filter (labels don't change them). */
  byFilter: Map<string, Analysis>;
  /** Views with a label filter, for one label snapshot. */
  byLabels?: { labels: LabelData; byFilter: Map<string, Analysis> };
}
const cache = new WeakMap<Dataset, Entry>();
const STUDY: StudyDecision = { included: true, source: 'auto', reasons: [] };

/**
 * `flags`: manual study / dev-trial flags from dashboardFlags/, keyed by runId (missing = the automatic rule).
 * `overrides`: status overrides from dashboardStatus/, keyed by runId (missing or cleared = the computed status).
 */
function split(dataset: Dataset, config: ModulesConfig, flags?: Flags, overrides?: Overrides): Split {
  const decisions = classifySessions(dataset.sessions, config.studyFilter, flags);
  const all = applyStatusOverrides(dataset.sessions, overrides);
  return { decisions, all, study: all.filter((s) => decisions.get(s.runId)?.included) };
}

/**
 * `flags`, `overrides` and `labels` must keep their identity until they change (a new map per snapshot), or the cache
 * is rebuilt every call. `labels`: custom labels (dashboard/labelDefs + sessionLabels); undefined = the label filter in
 * `filters` is ignored.
 */
export function getAnalysis(dataset: Dataset, filters: ViewFilters, config: ModulesConfig = defaultConfig, flags?: Flags, overrides?: Overrides, labels?: LabelData): Analysis {
  let entry = cache.get(dataset);
  if (!entry || entry.flags !== flags || entry.overrides !== overrides) {
    cache.set(dataset, (entry = { flags, overrides, split: split(dataset, config, flags, overrides), byFilter: new Map() }));
  }
  const { split: sp } = entry;
  const wanted = labelFilterOf(filters);
  const labelFilter = labels && hasLabelFilter(wanted) ? wanted : NO_LABEL_FILTER;
  let byFilter = entry.byFilter;
  if (labelFilter !== NO_LABEL_FILTER && labels) {
    if (entry.byLabels?.labels !== labels) entry.byLabels = { labels, byFilter: new Map() };
    byFilter = entry.byLabels.byFilter;
  }
  const key = serializeView(filters);
  const hit = byFilter.get(key);
  if (hit) return hit;
  const pool = filters.dev ? sp.all : sp.study;
  const sessions = labels ? applyLabelFilter(applyFilters(pool, filters), labelFilter, labels) : applyFilters(pool, filters);
  let all: AllAggregates | undefined;
  let index: Map<string, Session> | undefined;
  let facets: FacetChoice[] | undefined;
  const a: Analysis = {
    dataset, filters, config, sessions, allSessions: sp.all,
    studyCount: sp.study.length,
    devCount: dataset.sessions.length - sp.study.length,
    poolCount: pool.length,
    facetChoices: () => (facets ??= visibleFacets(pool, filters).map((facet) => ({ facet, options: facetOptions(pool, facet) }))),
    all: () => (all ??= aggregateAll(sessions, config)),
    byRunId: (runId) => (index ??= new Map(sp.all.map((s) => [s.runId, s]))).get(runId),
    study: (runId) => sp.decisions.get(runId) ?? STUDY,
    labelFilter,
  };
  if (byFilter.size > 20) byFilter.clear();
  byFilter.set(key, a);
  return a;
}
