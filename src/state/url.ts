// Global filters in the URL query string (PLAN.md §4.3) and links that keep them (§5a.1 click-through).
// Paths are root-relative: the router's basename (import.meta.env.BASE_URL) adds /ViRLE-Dashboard/ on GitHub Pages.
import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams, type To } from 'react-router';
import { FACET_LABELS, FACETS, facetValueLabel, parseFilters, serializeFilters, type Filters } from '../model/index.ts';
import { LABEL_FILTER_KEYS, labelFilterParams, parseLabelFilter, type LabelFilter } from '../model/labels.ts';

/**
 * The global filters as the app uses them: the model's Filters plus `dev` (show dev trials, `?dev=1`).
 * Study data is the default population, so `env` defaults to 'all' here (`?env=device` narrows to headsets).
 */
export interface ViewFilters extends Filters {
  dev: boolean;
  /** Custom labels (PLAN §14): keep sessions with any of these label ids on (`?labels=<id,id>`). */
  labels?: string[];
  /** Drop sessions with any of these label ids on (`?nolabels=<id>`). */
  nolabels?: string[];
}
export const DEFAULT_VIEW: ViewFilters = { env: 'all', dev: false };

export function parseView(search: string | URLSearchParams): ViewFilters {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  const f = parseFilters(p);
  const lf = parseLabelFilter(p);
  return {
    ...f, env: p.get('env') === 'device' ? 'device' : 'all', dev: p.get('dev') === '1',
    ...(lf.anyOf.length ? { labels: lf.anyOf } : {}), ...(lf.noneOf.length ? { nolabels: lf.noneOf } : {}),
  };
}

/** The label part of the view filters, as the model's LabelFilter. */
export const labelFilterOf = (f: Pick<ViewFilters, 'labels' | 'nolabels'>): LabelFilter => ({ anyOf: f.labels ?? [], noneOf: f.nolabels ?? [] });

export function serializeView(f: ViewFilters): string {
  const p = new URLSearchParams(serializeFilters({ ...f, env: 'all' }));
  p.delete('env');
  if (f.env === 'device') p.set('env', 'device');
  if (f.dev) p.set('dev', '1');
  for (const [k, v] of labelFilterParams(labelFilterOf(f))) p.set(k, v);
  return p.toString();
}

/** Query keys owned by the global filter bar; every other key is page-local and dropped when leaving a page. */
export const FILTER_KEYS = ['env', 'dev', 'from', 'to', 'status', 'q', ...FACETS, ...LABEL_FILTER_KEYS] as const;

/** Only the global-filter part of a query string. */
export function filterSearch(search: string | URLSearchParams): URLSearchParams {
  const src = typeof search === 'string' ? new URLSearchParams(search) : search;
  const out = new URLSearchParams();
  for (const k of FILTER_KEYS) { const v = src.get(k); if (v !== null) out.set(k, v); }
  return out;
}

/** Builds a router `To` for `pathname` that keeps the current global filters, plus `extra` page params. */
export function linkTo(currentSearch: string, pathname: string, extra?: Record<string, string | undefined>): To {
  const p = filterSearch(currentSearch);
  if (extra) for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, v);
  const s = p.toString();
  return { pathname, search: s ? `?${s}` : '' };
}

export function useLinkTo(): (pathname: string, extra?: Record<string, string | undefined>) => To {
  const { search } = useLocation();
  return useCallback((pathname, extra) => linkTo(search, pathname, extra), [search]);
}

/** navigate() that keeps the global filters. */
export function useGo(): (pathname: string, extra?: Record<string, string | undefined>) => void {
  const navigate = useNavigate();
  const to = useLinkTo();
  return useCallback((pathname, extra) => navigate(to(pathname, extra)), [navigate, to]);
}

export function useFilters(): [ViewFilters, (patch: Partial<ViewFilters> | null) => void] {
  const [params, setParams] = useSearchParams();
  const key = filterSearch(params).toString();
  const filters = useMemo(() => parseView(key), [key]);
  const set = useCallback((patch: Partial<ViewFilters> | null) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const k of FILTER_KEYS) next.delete(k);
      const merged: ViewFilters = patch === null ? DEFAULT_VIEW : { ...parseView(filterSearch(prev)), ...patch };
      for (const [k, v] of new URLSearchParams(serializeView(merged))) next.set(k, v);
      return next;
    }, { replace: true });
  }, [setParams]);
  return [filters, set];
}

/** A page-local query param (not a global filter), e.g. the selected question on /questions. */
export function useParam(name: string): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get(name);
  const set = useCallback((v: string | null) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v === null || v === '') next.delete(name); else next.set(name, v);
      return next;
    }, { replace: true });
  }, [name, setParams]);
  return [value, set];
}

/** One-line summary of the global filters for chart subtitles (§5a.1). */
export function describeFilters(f: ViewFilters): string {
  const parts = [f.dev ? 'study + dev trials' : 'study sessions'];
  if (f.env === 'device') parts.push('headsets only');
  if (f.from || f.to) parts.push(f.from && f.to && f.from === f.to ? f.from : `${f.from ?? '…'} to ${f.to ?? '…'}`);
  if (f.status?.length) parts.push(f.status.map((s) => s.replace('_', ' ')).join(', '));
  if (f.q) parts.push(`“${f.q}”`);
  for (const k of FACETS) { const v = f.facets?.[k]; if (v) parts.push(facetText(k, v)); }
  return parts.join(' · ');
}

/** "App build 1.1", "LLM assistant off", "Site not recorded". */
export function facetText(k: (typeof FACETS)[number], value: string): string {
  return `${FACET_LABELS[k]} ${facetValueLabel(k, value)}`;
}
