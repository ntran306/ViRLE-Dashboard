import type { ModuleId, ModuleState } from '../model/index.ts';
import styles from './ModuleChip.module.css';

// Colour is never the only cue: every state has an icon and a label (PLAN.md §5a.1).
const STATE: Record<ModuleState, { icon: string; label: string }> = {
  completed: { icon: '✓', label: 'completed' },
  in_progress: { icon: '●', label: 'in progress' },
  left: { icon: '⏏', label: 'quit early' },
  not_started: { icon: '', label: 'not started' },
};

/** `iconOnly`: in a column already headed by the module (Sessions table), the chip shows just the state's icon and
 *  colour; the module and state stay in its tooltip and accessible name. */
export function ModuleChip({ module, state, iconOnly = false }: { module: ModuleId; state: ModuleState; iconOnly?: boolean }) {
  const s = STATE[state];
  return (
    <span className={`${styles.chip} ${iconOnly ? styles.iconOnly : ''} ${styles[state]}`} title={`${module}: ${s.label}`} aria-label={`${module} ${s.label}`}>
      <span className={styles.icon} aria-hidden="true">{s.icon}</span>
      {iconOnly ? null : module}
    </span>
  );
}
