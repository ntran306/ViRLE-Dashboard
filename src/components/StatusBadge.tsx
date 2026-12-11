import type { Session, SessionStatus } from '../model/index.ts';
import { statusWord } from '../model/statusOverride.ts';
import { Icon } from './Icon.tsx';
import { OverrideMark } from './OverrideMark.tsx';
import { STATUS_ICON } from './stateIcons.ts';

const STATUS: Record<SessionStatus, { label: string; color: string }> = {
  completed: { label: 'completed', color: 'var(--good)' },
  quit_early: { label: 'quit early', color: 'var(--serious)' },
  in_progress: { label: 'in progress', color: 'var(--text-2)' },
  stale: { label: 'stale', color: 'var(--warning)' },
  unknown: { label: 'unknown (no run row)', color: 'var(--text-2)' },
};

/** `override`: the session's status override; the pen marker shows when it replaced the status. */
export function StatusBadge({ status, endReason, override }: { status: SessionStatus; endReason?: string; override?: Session['override'] }) {
  const s = STATUS[status];
  const original = override?.statusOriginal;
  // Set by hand: the headset's end reason belongs to the recorded status, so it moves into the marker's tooltip.
  const reason = endReason && endReason !== 'finished' ? endReason.replace(/_/g, ' ') : null;
  return (
    // Plain inline (not flex), so the label keeps the same baseline as the text in the cells beside it.
    <span style={{ whiteSpace: 'nowrap' }}>
      <span style={{ color: s.color }}><Icon icon={STATUS_ICON[status]} size={14} /></span> {s.label}
      {override && original !== undefined ? <OverrideMark mark={override} recorded={`${statusWord(original)}${reason ? ` · ${reason}` : ''}`} /> : null}
      {reason && original === undefined ? <span style={{ color: 'var(--text-2)' }}> · {reason}</span> : null}
    </span>
  );
}
