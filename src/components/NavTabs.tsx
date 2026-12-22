// The page tabs of the top bar: the underline slides to the open page and a soft fill follows the pointer
// (useSlidingMarks). Every label reserves its bold width, so opening a page never moves the tabs beside it.
import type { LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import { Link, type To } from 'react-router';
import { Icon } from './Icon.tsx';
import styles from './Layout.module.css';
import { useSlidingMarks } from './useSlidingMarks.ts';

export interface NavTab { label: string; icon: LucideIcon; to: To; active: boolean }

export function NavTabs({ tabs }: { tabs: NavTab[] }) {
  const row = useRef<HTMLElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  useSlidingMarks(row, line, fill, tabs.find((t) => t.active)?.label ?? '');
  return (
    <nav ref={row} aria-label="Pages" className={styles.tabs}>
      <span ref={fill} className={styles.tabFill} aria-hidden="true" />
      <span ref={line} className={styles.tabLine} aria-hidden="true" />
      {tabs.map((t) => (
        <Link key={t.label} to={t.to} className={styles.tab} data-choice data-active={t.active || undefined} aria-current={t.active ? 'page' : undefined}>
          <Icon icon={t.icon} />
          <span className={styles.tabText} data-label={t.label}>{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
