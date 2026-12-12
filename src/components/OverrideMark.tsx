// The small "manual" tag (pen + word) next to a status that was set by hand (status override, dashboardStatus/, B1):
// its tooltip says who set it, when, why, and what the counting rules gave. Shown wherever an overridden status
// shows (Sessions table, session header, V6 row). Colour is not the cue: the icon, the word and the accessible name are.
import { PenLine } from 'lucide-react';
import { fmtDateTime } from '../lib/format.ts';
import { overrideTip } from '../model/statusOverride.ts';
import type { OverrideMark as Mark } from '../model/types.ts';
import { Icon } from './Icon.tsx';
import styles from './OverrideMark.module.css';

export function OverrideMark({ mark, recorded }: { mark: Mark; recorded: string }) {
  const tip = overrideTip(mark, recorded, fmtDateTime);
  return (
    <span className={styles.mark} title={tip} aria-label={`manual: ${tip}`} role="img">
      <Icon icon={PenLine} size={14} />
      <span aria-hidden="true">manual</span>
    </span>
  );
}
