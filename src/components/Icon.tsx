// The app's one icon set (Lucide) in one style: 16 px in buttons and controls, 14 px inline (chips, table cells,
// notes), stroke 1.75, currentColor, centred on the text. Decorative unless `label` is given: an icon-only control
// carries its own aria-label and title instead.
import type { LucideIcon } from 'lucide-react';
import ui from './ui.module.css';

export type { LucideIcon };

export function Icon({ icon: Glyph, size = 16, label, className }: {
  icon: LucideIcon;
  size?: 14 | 16;
  /** Accessible name, for an icon that means something on its own (rare: prefer text or the control's label). */
  label?: string;
  className?: string;
}) {
  return (
    <Glyph
      size={size} strokeWidth={1.75} focusable="false"
      className={className ? `${ui.icon} ${className}` : ui.icon}
      aria-hidden={label ? undefined : true} aria-label={label} role={label ? 'img' : undefined}
    />
  );
}
