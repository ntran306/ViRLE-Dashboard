import ui from '../components/ui.module.css';

/** One figure of the Tutor page, with what it means in its tooltip. */
export function Stat({ label, value, title }: { label: string; value: string; title: string }) {
  return <div className={ui.stat} title={title}><div className={ui.statLabel}>{label}</div><div className={ui.statValue}>{value}</div></div>;
}
