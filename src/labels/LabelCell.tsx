// Sessions table cell (PLAN §14.4): up to 3 label chips, then "+N"; the tooltip lists every label.
import type { LabelChip as Chip } from '../model/labels.ts';
import { LabelChip } from './LabelChip.tsx';
import styles from './labels.module.css';

const CELL_CHIPS = 3;

/** The cell's tooltip: one label per line, archived ones marked. */
const labelListText = (chips: readonly Chip[]): string => chips.map((c) => (c.archived ? `${c.name} (archived)` : c.name)).join('\n');

export function LabelCell({ chips }: { chips: readonly Chip[] }) {
  if (!chips.length) return null;
  const shown = chips.slice(0, CELL_CHIPS);
  const more = chips.length - shown.length;
  return (
    <span className={styles.cell} title={labelListText(chips)} aria-label={`Labels: ${chips.map((c) => c.name).join(', ')}`}>
      {shown.map((c) => <LabelChip key={c.id} name={c.name} color={c.color} archived={c.archived} title="" />)}
      {more > 0 ? <span className={styles.more}>+{more}</span> : null}
    </span>
  );
}
