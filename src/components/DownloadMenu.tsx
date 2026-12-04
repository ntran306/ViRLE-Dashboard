// Download menu of a chart: one 28 px icon button opening PNG / SVG / CSV (and the CSV button of plain tables).
// A disabled item stays focusable and says why in its tooltip. Keyboard: Enter/Space opens, Tab moves, Escape closes.
import { useRef, useState } from 'react';
import styles from './Download.module.css';
import { usePopoverClose } from './usePopoverClose.ts';
import { useSavedFlag } from './useTableMotion.ts';

export interface DownloadItem {
  key: string;
  label: string;
  hint: string;
  /** Why the item can't be used right now (shown as its tooltip), or undefined when it can. */
  disabled?: string;
  run: () => Promise<void> | void;
}

export function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2.5v7.5M4.75 6.75 8 10l3.25-3.25M2.75 11v1.25c0 .69.56 1.25 1.25 1.25h8c.69 0 1.25-.56 1.25-1.25V11" />
    </svg>
  );
}

/** Shown for 1.2 s in place of the download icon once a file is saved. */
export function SavedIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
    </svg>
  );
}

export function DownloadMenu({ what, items }: { what: string; items: DownloadItem[] }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, markSaved] = useSavedFlag();
  usePopoverClose(menu);

  const run = async (item: DownloadItem) => {
    if (item.disabled || busy) return;
    setBusy(item.key);
    setError(null);
    try {
      await item.run();
      if (menu.current) menu.current.open = false;
      markSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <details ref={menu} className={styles.menu} data-popover data-export-skip onToggle={() => setError(null)}>
      <summary className={styles.icon} data-saved={saved || undefined} aria-label={`Download ${what}`} title={saved ? 'Saved' : `Download ${what}`}>
        {saved ? <SavedIcon /> : <DownloadIcon />}
        <span className={styles.live} aria-live="polite">{saved ? 'Saved' : ''}</span>
      </summary>
      <div className={styles.panel}>
        {items.map((item) => (
          <button
            key={item.key} type="button" className={styles.item}
            aria-disabled={item.disabled || busy ? true : undefined} title={item.disabled}
            onClick={() => void run(item)}
          >
            <span>{busy === item.key ? 'Preparing…' : item.label}</span>
            <span className={styles.hint}>{item.hint}</span>
          </button>
        ))}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
      </div>
    </details>
  );
}
