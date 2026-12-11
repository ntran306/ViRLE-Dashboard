import type { ModuleId, ModuleState } from '../model/index.ts';
import { Icon } from './Icon.tsx';
import styles from './ModuleChip.module.css';
import { MODULE_STATE_ICON } from './stateIcons.ts';

// Colour is never the only cue: every state has an icon and a label (PLAN.md §5a.1).
const LABEL: Record<ModuleState, string> = {
  completed: 'completed',
  in_progress: 'in progress',
  moved_on: 'moved on',
  left: 'quit here',
  not_started: 'not started',
};

/** `iconOnly`: in a column already headed by the module (Sessions table), the chip shows just the state's icon and
 *  colour; the module and state stay in its tooltip and accessible name. */
export function ModuleChip({ module, state, iconOnly = false }: { module: ModuleId; state: ModuleState; iconOnly?: boolean }) {
  const glyph = MODULE_STATE_ICON[state];
  const label = LABEL[state];
  return (
    <span className={`${styles.chip} ${iconOnly ? styles.iconOnly : ''} ${styles[state]}`} title={`${module}: ${label}`} aria-label={`${module} ${label}`}>
      {!glyph ? <span className={styles.blank} aria-hidden="true" />
        : iconOnly ? <span className={styles.maskIcon} aria-hidden="true" />
        : <Icon icon={glyph} size={14} />}
      {iconOnly ? null : module}
    </span>
  );
}
