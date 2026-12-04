// In-page switcher: one row of choices (modules, the question module filter, a chart's order). The active choice's
// outline slides to the new choice in 150 ms instead of blinking; the row itself never re-mounts or moves (labels keep
// one font weight, so the active choice doesn't change width). Choices with `to` are links (aria-current="page"),
// the others buttons (aria-pressed). The page swaps only its content below (useSwapIn).
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Link, type To } from 'react-router';
import styles from './ui.module.css';

export interface SwitchChoice {
  key: string;
  label: ReactNode;
  /** A link target: the choice is a page (Modules). Without one, `onPick` is called. */
  to?: To;
  title?: string;
}

export function Switcher({ choices, active, onPick, label, variant = 'pills' }: {
  choices: SwitchChoice[];
  active: string | null;
  onPick?: (key: string) => void;
  /** Accessible name of the group ("Modules", "Order"). */
  label: string;
  /** pills = separate rounded choices; segmented = one joined control (chart toolbars). */
  variant?: 'pills' | 'segmented';
}) {
  const row = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = row.current, m = mark.current;
    if (!el || !m) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>('[data-active]');
      m.style.opacity = on ? '1' : '0';
      if (!on) return;
      m.style.width = `${on.offsetWidth}px`;
      m.style.height = `${on.offsetHeight}px`;
      m.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
    };
    place();
    // Slide only after the first placement, so the outline doesn't fly in from the corner on load.
    const raf = requestAnimationFrame(() => { m.dataset.ready = ''; });
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [active, choices.length]);

  return (
    // Links between pages are navigation; buttons that change a view are a group.
    <div ref={row} className={variant === 'segmented' ? styles.segmentedSwitch : styles.switcher} role={choices.some((c) => c.to !== undefined) ? 'navigation' : 'group'} aria-label={label}>
      <span ref={mark} className={styles.switchMark} aria-hidden="true" />
      {choices.map((c) => {
        const on = c.key === active;
        return c.to !== undefined ? (
          <Link key={c.key} to={c.to} className={styles.switchChoice} aria-current={on ? 'page' : undefined} data-active={on || undefined} title={c.title}>{c.label}</Link>
        ) : (
          <button key={c.key} type="button" className={styles.switchChoice} aria-pressed={on} data-active={on || undefined} title={c.title} onClick={() => onPick?.(c.key)}>{c.label}</button>
        );
      })}
    </div>
  );
}
