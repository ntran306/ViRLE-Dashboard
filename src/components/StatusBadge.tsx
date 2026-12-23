import type { RawStatus, Session, SessionStatus } from '../model/index.ts';
import { statusWord } from '../model/statusOverride.ts';
import { TERMS } from '../lib/terms.ts';
import { Icon } from './Icon.tsx';
import { OverrideMark } from './OverrideMark.tsx';
import { STATUS_ICON } from './stateIcons.ts';

const STATUS: Record<SessionStatus, { label: string; color: string }> = {
  completed: { label: 'completed', color: 'var(--state-done-ink)' },
  quit_early: { label: 'quit early', color: 'var(--state-left-ink)' },
  in_progress: { label: 'in progress', color: 'var(--state-progress-ink)' },
  stale: { label: 'stale', color: 'var(--state-stale-ink)' },
  unknown: { label: 'unknown (no run row)', color: 'var(--text-2)' },
};

/** `override`: the session's status override; the pen marker shows when it replaced the status.
 *  `recorded`: the headset's own run status (B4); when it differs from the status shown, the tooltip says so. */
export function StatusBadge({ status, endReason, override, recorded }: { status: SessionStatus; endReason?: string; override?: Session['override']; recorded?: RawStatus }) {
  const s = STATUS[status];
  const original = override?.statusOriginal;
  const recordedTip = recorded && recorded !== status ? `Recorded by the headset as ${statusWord(recorded)}; the dashboard counts ${s.label} from the module states and activity.` : undefined;
  // Set by hand: the headset's end reason belongs to the recorded status, so it moves into the marker's tooltip.
  const reason = endReason && endReason !== 'finished' ? endReason.replace(/_/g, ' ') : null;
  return (
    // Plain inline (not flex), so the label keeps the same baseline as the text in the cells beside it.
    <span style={{ whiteSpace: 'nowrap' }} title={[status === 'stale' ? TERMS.stale.def : status === 'unknown' ? TERMS.noRunRow.def : null, recordedTip].filter(Boolean).join('\n') || undefined}>
      <span style={{ color: s.color }}><Icon icon={STATUS_ICON[status]} size={14} /></span> {s.label}
      {override && original !== undefined ? <OverrideMark mark={override} recorded={`${statusWord(original)}${reason ? ` · ${reason}` : ''}`} /> : null}
      {reason && original === undefined ? <span style={{ color: 'var(--text-2)' }}> · {reason}</span> : null}
    </span>
  );
}
