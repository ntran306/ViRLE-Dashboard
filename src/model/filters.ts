// Global filters (PLAN.md §4.3). The URL-query wiring lives in the UI; this is the pure part.
import { localDay } from './aggregate.ts';
import type { Session, SessionStatus } from './types.ts';

/**
 * Subgroup filters (DEV_TASKS D7): one value per session, read from the run row. `build` is always set (missing =
 * "1.0"); the others are absent until Unity sends them (A1 site/course, A7 headset/personalization/LLM).
 * The URL key is the facet name, e.g. `?build=1.1&llm=on`.
 */
export const FACETS = ['site', 'course', 'build', 'headset', 'personalization', 'llm'] as const;
export type Facet = (typeof FACETS)[number];
/** URL value for "not recorded" (the run row has no such field). */
export const NOT_RECORDED = 'none';

export const FACET_LABELS: Record<Facet, string> = {
  site: 'Site', course: 'Course', build: 'App build', headset: 'Headset', personalization: 'Personalization', llm: 'LLM assistant',
};

export interface Filters {
  env: 'device' | 'all';             // default 'device' (editor runs hidden)
  from?: string;                     // YYYY-MM-DD local, inclusive, on startedMs
  to?: string;                       // YYYY-MM-DD local, inclusive
  status?: SessionStatus[];          // undefined or empty = all
  q?: string;                        // substring of participantId or runId (case-insensitive)
  /** Subgroup filters: facet → the one value kept (facetKey form: `on` / `off` / `none` / a text value). */
  facets?: Partial<Record<Facet, string>>;
}

export const DEFAULT_FILTERS: Filters = { env: 'device' };

const ALL_STATUSES: readonly SessionStatus[] = ['completed', 'quit_early', 'in_progress', 'stale', 'unknown'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const onOff = (v: boolean | undefined): string | undefined => (v === undefined ? undefined : v ? 'on' : 'off');

/** A session's value for a facet; undefined = not recorded. */
export function facetValue(s: Session, f: Facet): string | undefined {
  switch (f) {
    case 'site': return s.site;
    case 'course': return s.course;
    case 'build': return s.build;
    case 'headset': return s.headsetId;
    case 'personalization': return onOff(s.personalization);
    case 'llm': return onOff(s.llmAssistant);
  }
}

/** The facet value as the URL and the filter compare it: not recorded = `none`. */
export const facetKey = (s: Session, f: Facet): string => facetValue(s, f) ?? NOT_RECORDED;

/** How a facet value reads in the UI. */
export function facetValueLabel(f: Facet, value: string): string {
  if (value === NOT_RECORDED) return 'not recorded';
  if (f === 'personalization' || f === 'llm') return value === 'on' ? 'on' : value === 'off' ? 'off' : value;
  return value;
}

export interface FacetOption { value: string; n: number }

/** Distinct values of a facet with their session counts; text values in natural order (1.2 < 1.10), `none` last. */
export function facetOptions(sessions: readonly Session[], f: Facet): FacetOption[] {
  const m = new Map<string, number>();
  for (const s of sessions) { const k = facetKey(s, f); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].map(([value, n]) => ({ value, n })).sort((a, b) =>
    (a.value === NOT_RECORDED ? 1 : 0) - (b.value === NOT_RECORDED ? 1 : 0)
    || a.value.localeCompare(b.value, undefined, { numeric: true }));
}

/**
 * The facets worth a control: more than one value in `sessions` (the population before the subgroup filters), or one
 * already set in the URL (so it can be cleared). Today that is none: every run is build 1.0 with nothing else recorded.
 */
export function visibleFacets(sessions: readonly Session[], f: Pick<Filters, 'facets'>): Facet[] {
  return FACETS.filter((k) => f.facets?.[k] !== undefined || facetOptions(sessions, k).length > 1);
}

export function applyFilters(sessions: readonly Session[], f: Filters): Session[] {
  const q = f.q?.trim().toLowerCase();
  const statuses = f.status?.length ? new Set(f.status) : null;
  const facets = FACETS.flatMap((k) => (f.facets?.[k] !== undefined ? [[k, f.facets[k]] as const] : []));
  return sessions.filter((s) => {
    if (f.env === 'device' && s.environment !== 'device') return false;
    if (statuses && !statuses.has(s.status)) return false;
    if (f.from || f.to) {
      const day = localDay(s.startedMs);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    if (q && !s.participantId.toLowerCase().includes(q) && !s.runId.toLowerCase().includes(q)) return false;
    for (const [k, v] of facets) if (facetKey(s, k) !== v) return false;
    return true;
  });
}

/** Parses `?env=&from=&to=&status=&q=` and the facets (`?build=1.1`); malformed values fall back to the defaults. */
export function parseFilters(search: string | URLSearchParams): Filters {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  const f: Filters = { env: p.get('env') === 'all' ? 'all' : 'device' };
  const from = p.get('from'), to = p.get('to'), q = p.get('q'), status = p.get('status');
  if (from && DAY_RE.test(from)) f.from = from;
  if (to && DAY_RE.test(to)) f.to = to;
  if (q) f.q = q;
  if (status) {
    const list = status.split(',').filter((x): x is SessionStatus => (ALL_STATUSES as readonly string[]).includes(x));
    if (list.length) f.status = list;
  }
  for (const k of FACETS) {
    const v = p.get(k)?.trim();
    if (v) (f.facets ??= {})[k] = v;
  }
  return f;
}

/** Inverse of parseFilters; omits defaults so links stay short. */
export function serializeFilters(f: Filters): string {
  const p = new URLSearchParams();
  if (f.env === 'all') p.set('env', 'all');
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.status?.length) p.set('status', f.status.join(','));
  if (f.q) p.set('q', f.q);
  for (const k of FACETS) { const v = f.facets?.[k]; if (v) p.set(k, v); }
  return p.toString();
}
