// Global filters (PLAN.md §4.3). The URL-query wiring lives in the UI; this is the pure part.
import { localDay } from './aggregate.ts';
import type { Session, SessionStatus } from './types.ts';

export interface Filters {
  env: 'device' | 'all';             // default 'device' (editor runs hidden)
  from?: string;                     // YYYY-MM-DD local, inclusive, on startedMs
  to?: string;                       // YYYY-MM-DD local, inclusive
  status?: SessionStatus[];          // undefined or empty = all
  q?: string;                        // substring of participantId or runId (case-insensitive)
}

export const DEFAULT_FILTERS: Filters = { env: 'device' };

const ALL_STATUSES: readonly SessionStatus[] = ['completed', 'quit_early', 'in_progress', 'stale', 'unknown'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function applyFilters(sessions: readonly Session[], f: Filters): Session[] {
  const q = f.q?.trim().toLowerCase();
  const statuses = f.status?.length ? new Set(f.status) : null;
  return sessions.filter((s) => {
    if (f.env === 'device' && s.environment !== 'device') return false;
    if (statuses && !statuses.has(s.status)) return false;
    if (f.from || f.to) {
      const day = localDay(s.startedMs);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    if (q && !s.participantId.toLowerCase().includes(q) && !s.runId.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Parses `?env=&from=&to=&status=&q=`; unknown or malformed values fall back to the defaults. */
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
  return p.toString();
}
