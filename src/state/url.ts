// Global filters in the URL query string (PLAN.md §4.3) and links that keep them (§5a.1 click-through).
// Paths are root-relative: the router's basename (import.meta.env.BASE_URL) adds /ViRLE-Dashboard/ on GitHub Pages.
import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams, type To } from 'react-router';
import { parseFilters, serializeFilters, type Filters } from '../model/index.ts';

/** Query keys owned by the global filter bar; every other key is page-local and dropped when leaving a page. */
export const FILTER_KEYS = ['env', 'from', 'to', 'status', 'q'] as const;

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

export function useFilters(): [Filters, (patch: Partial<Filters> | null) => void] {
  const [params, setParams] = useSearchParams();
  const key = filterSearch(params).toString();
  const filters = useMemo(() => parseFilters(key), [key]);
  const set = useCallback((patch: Partial<Filters> | null) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const k of FILTER_KEYS) next.delete(k);
      const merged: Filters = patch === null ? { env: 'device' } : { ...parseFilters(filterSearch(prev)), ...patch };
      for (const [k, v] of new URLSearchParams(serializeFilters(merged))) next.set(k, v);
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
export function describeFilters(f: Filters): string {
  const parts = [f.env === 'all' ? 'headsets + editor' : 'headsets only'];
  if (f.from || f.to) parts.push(f.from && f.to && f.from === f.to ? f.from : `${f.from ?? '…'} to ${f.to ?? '…'}`);
  if (f.status?.length) parts.push(f.status.map((s) => s.replace('_', ' ')).join(', '));
  if (f.q) parts.push(`“${f.q}”`);
  return parts.join(' · ');
}
