import type { SessionStatus } from '../model/index.ts';

const STATUS: Record<SessionStatus, { icon: string; label: string; color: string }> = {
  completed: { icon: '✓', label: 'completed', color: 'var(--good)' },
  quit_early: { icon: '⏏', label: 'quit early', color: 'var(--serious)' },
  in_progress: { icon: '●', label: 'in progress', color: 'var(--text-2)' },
  stale: { icon: '⏱', label: 'stale', color: 'var(--warning)' },
  unknown: { icon: '?', label: 'unknown (no run row)', color: 'var(--text-2)' },
};

export function StatusBadge({ status, endReason }: { status: SessionStatus; endReason?: string }) {
  const s = STATUS[status];
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      <span style={{ color: s.color }} aria-hidden="true">{s.icon}</span> {s.label}
      {endReason && endReason !== 'finished' ? <span style={{ color: 'var(--text-2)' }}> · {endReason.replace(/_/g, ' ')}</span> : null}
    </span>
  );
}
