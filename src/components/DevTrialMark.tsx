import { FlaskConical } from 'lucide-react';
import { Icon } from './Icon.tsx';
import ui from './ui.module.css';

/** 14 px muted flask before a dev trial's participant; the tooltip and accessible name say why it is one. */
export function DevTrialMark({ reason }: { reason: string | null }) {
  if (reason === null) return null;
  const text = `Dev trial: ${reason}`;
  return <span className={ui.devMark} title={text}><Icon icon={FlaskConical} size={14} label={text} /></span>;
}
