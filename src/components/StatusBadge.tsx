import type { SessionStatus } from '../model/index.ts';
import { Icon } from './Icon.tsx';
import { STATUS_ICON } from './stateIcons.ts';

const STATUS: Record<SessionStatus, { label: string; color: string }> = {
  completed: { label: 'completed', color: 'var(--good)' },
  quit_early: { label: 'quit early', color: 'var(--serious)' },
  in_progress: { label: 'in progress', color: 'var(--text-2)' },
  stale: { label: 'stale', color: 'var(--warning)' },
  unknown: { label: 'unknown (no run row)', color: 'var(--text-2)' },
};

export function StatusBadge({ status, endReason }: { status: SessionStatus; endReason?: string }) {
  const s = STATUS[status];
  return (
    // Plain inline (not flex), so the label keeps the same baseline as the text in the cells beside it.
    <span style={{ whiteSpace: 'nowrap' }}>
      <span style={{ color: s.color }}><Icon icon={STATUS_ICON[status]} size={14} /></span> {s.label}
      {endReason && endReason !== 'finished' ? <span style={{ color: 'var(--text-2)' }}> · {endReason.replace(/_/g, ' ')}</span> : null}
    </span>
  );
}
