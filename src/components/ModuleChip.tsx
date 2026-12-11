import type { ModuleId, ModuleState, ModuleVisit } from '../model/index.ts';
import { stateWord } from '../model/statusOverride.ts';
import { Icon } from './Icon.tsx';
import styles from './ModuleChip.module.css';
import { OverrideMark } from './OverrideMark.tsx';
import { MODULE_STATE_ICON } from './stateIcons.ts';

// Colour is never the only cue: every state has an icon and a label (PLAN.md §5a.1).
const LABEL: Record<ModuleState, string> = {
  completed: 'completed',
  in_progress: 'in progress',
  left: 'quit early',
  not_started: 'not started',
};

/** `iconOnly`: in a column already headed by the module (Sessions table), the chip shows just the state's icon and
 *  colour; the module and state stay in its tooltip and accessible name.
 *  `override`: the module's status override; a pen marker after the chip says it was set by hand. */
export function ModuleChip({ module, state, iconOnly = false, override }: { module: ModuleId; state: ModuleState; iconOnly?: boolean; override?: ModuleVisit['override'] }) {
  const glyph = MODULE_STATE_ICON[state];
  const label = LABEL[state];
  const chip = (
    <span className={`${styles.chip} ${iconOnly ? styles.iconOnly : ''} ${styles[state]}`} title={`${module}: ${label}`} aria-label={`${module} ${label}`}>
      {!glyph ? <span className={styles.blank} aria-hidden="true" />
        : iconOnly ? <span className={styles.maskIcon} aria-hidden="true" />
        : <Icon icon={glyph} size={14} />}
      {iconOnly ? null : module}
    </span>
  );
  if (!override) return chip;
  return <span className={styles.marked}>{chip}<OverrideMark mark={override} recorded={stateWord(override.stateOriginal)} /></span>;
}
