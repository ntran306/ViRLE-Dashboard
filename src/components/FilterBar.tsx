// Global filters (PLAN.md §4.3), one row above every page; they live in the URL so links are shareable.
import { FlaskConical, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { localDay, type SessionStatus } from '../model/index.ts';
import { useFilters } from '../state/url.ts';
import { Icon } from './Icon.tsx';
import { STATUS_ICON } from './stateIcons.ts';
import { usePopoverClose } from './usePopoverClose.ts';
import styles from './Layout.module.css';

const STATUSES: { id: SessionStatus; label: string }[] = [
  { id: 'completed', label: 'completed' },
  { id: 'quit_early', label: 'quit early' },
  { id: 'in_progress', label: 'in progress' },
  { id: 'stale', label: 'stale' },
  { id: 'unknown', label: 'unknown' },
];

const PRESETS: { id: string; label: string; days: number | null }[] = [
  { id: 'all', label: 'All time', days: null },
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: '90', label: 'Last 90 days', days: 90 },
];

export interface FilterCounts { matched: number; pool: number; study: number; dev: number }

export function FilterBar({ counts }: { counts: FilterCounts | null }) {
  const [f, set] = useFilters();
  const [nowMs] = useState(() => Date.now());
  const menu = useRef<HTMLDetailsElement>(null);
  usePopoverClose(menu);
  const today = localDay(nowMs);
  const preset = !f.from && !f.to ? 'all'
    : PRESETS.find((p) => p.days !== null && !f.to && f.from === localDay(nowMs - (p.days - 1) * 86_400_000))?.id ?? 'custom';
  const statuses = new Set(f.status ?? []);
  const isDefault = f.env === 'all' && !f.from && !f.to && !f.status?.length && !f.q;
  // What the closed Filters menu is doing, so nothing applied is hidden from view.
  const active = [
    f.from || f.to ? (preset !== 'custom' && preset !== 'all' ? PRESETS.find((p) => p.id === preset)?.label : `${f.from ?? '…'} to ${f.to ?? '…'}`) : null,
    f.env === 'device' ? 'headsets only' : null,
    f.status?.length ? STATUSES.filter((s) => statuses.has(s.id)).map((s) => s.label).join(', ') : null,
    f.q ? `“${f.q}”` : null,
  ].filter((x): x is string => Boolean(x));

  const toggleStatus = (id: SessionStatus) => {
    const next = new Set(statuses);
    if (next.has(id)) next.delete(id); else next.add(id);
    set({ status: next.size ? STATUSES.filter((s) => next.has(s.id)).map((s) => s.id) : undefined });
  };

  return (
    <div className={styles.filters} role="search" aria-label="Filters">
      <details ref={menu} className={styles.filterMenu} data-popover>
        <summary><Icon icon={SlidersHorizontal} />Filters{active.length ? <span className={styles.badge}>{active.length}</span> : null}</summary>
        <div className={styles.filterPanel}>
          <label className={styles.field}>
            <span>Dates</span>
            <select
              value={preset}
              onChange={(e) => {
                const p = PRESETS.find((x) => x.id === e.target.value);
                if (!p) return;
                set({ from: p.days === null ? undefined : localDay(nowMs - (p.days - 1) * 86_400_000), to: undefined });
              }}
            >
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              {preset === 'custom' ? <option value="custom">Custom range</option> : null}
            </select>
          </label>
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              <span>From</span>
              <input type="date" value={f.from ?? ''} max={f.to ?? today} onChange={(e) => set({ from: e.target.value || undefined })} />
            </label>
            <label className={styles.field}>
              <span>To</span>
              <input type="date" value={f.to ?? ''} min={f.from} onChange={(e) => set({ to: e.target.value || undefined })} />
            </label>
          </div>
          <label className={styles.field}>
            <span>Environment</span>
            <select value={f.env} onChange={(e) => set({ env: e.target.value === 'device' ? 'device' : 'all' })}>
              <option value="all">All</option>
              <option value="device">Headsets only</option>
            </select>
          </label>
          <fieldset className={styles.statusSet}>
            <legend>Status</legend>
            {STATUSES.map((s) => (
              <label key={s.id} className={styles.check}>
                <input type="checkbox" checked={statuses.has(s.id)} onChange={() => toggleStatus(s.id)} />
                <Icon icon={STATUS_ICON[s.id]} size={14} />{s.label}
              </label>
            ))}
          </fieldset>
          <SearchBox key={f.q ?? ''} value={f.q ?? ''} onCommit={(v) => set({ q: v || undefined })} />
          {!isDefault ? <button type="button" className={styles.clear} onClick={() => set({ env: 'all', from: undefined, to: undefined, status: undefined, q: undefined })}>Clear filters</button> : null}
        </div>
      </details>
      {active.length ? <span className={styles.active}>{active.join(' · ')}</span> : null}
      <label className={styles.check}>
        <input
          type="checkbox" checked={f.dev} onChange={(e) => set({ dev: e.target.checked })}
          title="Dev trials: editor runs, runs before the study start, and participants below the study's first number (modules.json studyFilter)"
        />
        <Icon icon={FlaskConical} size={14} />Show dev trials
      </label>
      {counts ? <span className={styles.count}>{countText(counts, f.dev)}</span> : null}
    </div>
  );
}

/** "16 study sessions · 47 dev trials hidden", or with dev trials shown "63 sessions (16 study · 47 dev trials)". */
function countText(c: FilterCounts, dev: boolean): string {
  const n = (x: number) => x.toLocaleString();
  const head = c.matched === c.pool ? n(c.pool) : `${n(c.matched)} of ${n(c.pool)}`;
  const trials = `${n(c.dev)} dev trial${c.dev === 1 ? '' : 's'}`;
  if (!dev) return `${head} study session${c.pool === 1 ? '' : 's'} · ${trials} hidden`;
  return `${head} sessions (${n(c.study)} study · ${trials})`;
}

/** Search box: local text, written to the URL 250 ms after typing stops. Remounted (key) when the URL changes. */
function SearchBox({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [q, setQ] = useState(value);
  useEffect(() => {
    if (q === value) return;
    const t = setTimeout(() => onCommit(q), 250);
    return () => clearTimeout(t);
  }, [q, value, onCommit]);
  return (
    <label className={`${styles.field} ${styles.search}`}>
      <span className={styles.visuallyHidden}>Search participant or run id</span>
      <input type="search" placeholder="Participant or run id" value={q} onChange={(e) => setQ(e.target.value)} />
    </label>
  );
}
