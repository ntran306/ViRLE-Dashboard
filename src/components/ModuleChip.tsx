import type { ModuleId, ModuleState } from '../model/index.ts';
import styles from './ModuleChip.module.css';

// Colour is never the only cue: every state has an icon and a label (PLAN.md §5a.1).
const STATE: Record<ModuleState, { icon: string; label: string }> = {
  completed: { icon: '✓', label: 'completed' },
  in_progress: { icon: '●', label: 'in progress' },
  left: { icon: '⏏', label: 'left' },
  not_started: { icon: '', label: 'not started' },
};

export function ModuleChip({ module, state }: { module: ModuleId; state: ModuleState }) {
  const s = STATE[state];
  return (
    <span className={`${styles.chip} ${styles[state]}`} title={`${module}: ${s.label}`} aria-label={`${module} ${s.label}`}>
      <span className={styles.icon} aria-hidden="true">{s.icon}</span>
      {module}
    </span>
  );
}
