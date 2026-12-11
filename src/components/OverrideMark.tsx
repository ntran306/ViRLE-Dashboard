// The small pen next to a value that was set by hand (status override, dashboardStatus/): its tooltip says who set
// it, when, and what the headset data recorded. Colour is not the cue: the icon and its accessible name are.
import { PenLine } from 'lucide-react';
import { fmtDateTime } from '../lib/format.ts';
import { overrideTip } from '../model/statusOverride.ts';
import type { OverrideMark as Mark } from '../model/types.ts';
import { Icon } from './Icon.tsx';
import styles from './OverrideMark.module.css';

export function OverrideMark({ mark, recorded }: { mark: Mark; recorded: string }) {
  const tip = overrideTip(mark, recorded, fmtDateTime);
  return (
    <span className={styles.mark} title={tip} aria-label={tip} role="img">
      <Icon icon={PenLine} size={14} />
    </span>
  );
}
