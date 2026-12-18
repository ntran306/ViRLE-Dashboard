// One custom label as a coloured pill (12 px text). Archived labels show neutral and dashed. With `onRemove`, a small
// × switches the label off for the session (never a delete).
import { X } from 'lucide-react';
import { Icon } from '../components/Icon.tsx';
import type { LabelColor } from '../model/labels.ts';
import styles from './labels.module.css';

export function LabelChip({ name, color, archived = false, title, onRemove, removeDisabled, removeTitle }: {
  name: string;
  color: LabelColor;
  archived?: boolean;
  title?: string;
  onRemove?: () => void;
  removeDisabled?: boolean;
  removeTitle?: string;
}) {
  return (
    <span className={onRemove ? `${styles.chip} ${styles.removable}` : styles.chip} data-color={color} data-archived={archived || undefined}
      title={title ?? (archived ? `${name} (archived)` : name)}>
      <span className={styles.chipName}>{name}</span>
      {onRemove ? (
        <button type="button" className={styles.remove} onClick={onRemove} disabled={removeDisabled}
          aria-label={`Remove label ${name}`} title={removeTitle ?? `Remove “${name}” from this session`}>
          <Icon icon={X} size={14} />
        </button>
      ) : null}
    </span>
  );
}
