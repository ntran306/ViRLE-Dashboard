// Global filters (PLAN.md §4.3), one row above every page; they live in the URL so links are shareable.
import { useEffect, useState } from 'react';
import { localDay, type SessionStatus } from '../model/index.ts';
import { useFilters } from '../state/url.ts';
import styles from './Layout.module.css';

const STATUSES: { id: SessionStatus; label: string; icon: string }[] = [
  { id: 'completed', label: 'completed', icon: '✓' },
  { id: 'quit_early', label: 'quit early', icon: '⏏' },
  { id: 'in_progress', label: 'in progress', icon: '●' },
  { id: 'stale', label: 'stale', icon: '⏱' },
  { id: 'unknown', label: 'unknown', icon: '?' },
];

const PRESETS: { id: string; label: string; days: number | null }[] = [
  { id: 'all', label: 'All time', days: null },
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: '90', label: 'Last 90 days', days: 90 },
];

export function FilterBar({ matched, total }: { matched: number | null; total: number | null }) {
  const [f, set] = useFilters();
  const [nowMs] = useState(() => Date.now());
  const today = localDay(nowMs);
  const preset = !f.from && !f.to ? 'all'
    : PRESETS.find((p) => p.days !== null && !f.to && f.from === localDay(nowMs - (p.days - 1) * 86_400_000))?.id ?? 'custom';
  const statuses = new Set(f.status ?? []);
  const statusLabel = statuses.size === 0 ? 'All statuses' : `${statuses.size} status${statuses.size === 1 ? '' : 'es'}`;
  const isDefault = f.env === 'device' && !f.from && !f.to && !f.status?.length && !f.q;

  const toggleStatus = (id: SessionStatus) => {
    const next = new Set(statuses);
    if (next.has(id)) next.delete(id); else next.add(id);
    set({ status: next.size ? STATUSES.filter((s) => next.has(s.id)).map((s) => s.id) : undefined });
  };

  return (
    <div className={styles.filters} role="search" aria-label="Filters">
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
      <label className={styles.field}>
        <span>From</span>
        <input type="date" value={f.from ?? ''} max={f.to ?? today} onChange={(e) => set({ from: e.target.value || undefined })} />
      </label>
      <label className={styles.field}>
        <span>To</span>
        <input type="date" value={f.to ?? ''} min={f.from} onChange={(e) => set({ to: e.target.value || undefined })} />
      </label>
      <label className={styles.field}>
        <span>Environment</span>
        <select value={f.env} onChange={(e) => set({ env: e.target.value === 'all' ? 'all' : 'device' })}>
          <option value="device">Headsets only</option>
          <option value="all">Headsets + editor</option>
        </select>
      </label>
      <details className={styles.dropdown}>
        <summary>{statusLabel}</summary>
        <div className={styles.dropdownPanel}>
          {STATUSES.map((s) => (
            <label key={s.id} className={styles.check}>
              <input type="checkbox" checked={statuses.has(s.id)} onChange={() => toggleStatus(s.id)} />
              <span aria-hidden="true">{s.icon}</span> {s.label}
            </label>
          ))}
          {statuses.size ? <button type="button" className={styles.clear} onClick={() => set({ status: undefined })}>All statuses</button> : null}
        </div>
      </details>
      <SearchBox key={f.q ?? ''} value={f.q ?? ''} onCommit={(v) => set({ q: v || undefined })} />
      {!isDefault ? <button type="button" className={styles.clear} onClick={() => set(null)}>Reset filters</button> : null}
      {matched !== null && total !== null ? (
        <span className={styles.count}>{matched.toLocaleString()} of {total.toLocaleString()} sessions</span>
      ) : null}
    </div>
  );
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
