// Download menu of a chart: one 28 px icon button opening PNG / SVG / CSV (and the CSV button of plain tables). With
// `text` the button is a labelled one: the Overview's Export menu.
// A disabled item stays focusable and says why in its tooltip. Keyboard: Enter/Space opens, Tab moves, Escape closes.
import { Check, ChevronDown, Download, type LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import styles from './Download.module.css';
import { Icon } from './Icon.tsx';
import { usePopoverClose } from './usePopoverClose.ts';
import { useSavedFlag } from './useTableMotion.ts';

export interface DownloadItem {
  key: string;
  label: string;
  hint: string;
  /** Why the item can't be used right now (shown as its tooltip), or undefined when it can. */
  disabled?: string;
  icon?: LucideIcon;
  /** Tooltip while it can be used. */
  title?: string;
  /** Progress while it runs, instead of "Preparing…". */
  progress?: string | null;
  /** It opens a dialog or the print window: the menu closes first, and nothing is marked as saved. */
  opens?: boolean;
  run: () => Promise<void> | void;
}

export function DownloadIcon() {
  return <Icon icon={Download} />;
}

/** Shown for 1.2 s in place of the control's icon once a file is saved. */
export function SavedIcon() {
  return <Icon icon={Check} />;
}

export function DownloadMenu({ what, items, text }: { what: string; items: DownloadItem[]; text?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, markSaved] = useSavedFlag();
  usePopoverClose(menu);

  const run = async (item: DownloadItem) => {
    if (item.disabled) return;
    // Also while a file is being prepared: nothing it opens gets in the way of that.
    if (item.opens) {
      // Focus goes to the menu button first, so closing the dialog returns it there.
      if (menu.current) menu.current.open = false;
      menu.current?.querySelector('summary')?.focus();
      void item.run();
      return;
    }
    if (busy) return;
    setBusy(item.key);
    setError(null);
    try {
      await item.run();
      if (menu.current) menu.current.open = false;
      markSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      // Closed while it was still running: open it again, so the error is seen.
      if (menu.current) menu.current.open = true;
    } finally {
      setBusy(null);
    }
  };

  const running = items.find((i) => i.key === busy);
  const progress = running ? running.progress ?? 'Preparing…' : null;

  return (
    <details ref={menu} className={`${styles.menu} ${text ? styles.textMenu : ''}`} data-popover data-export-skip onToggle={(e) => { if (!e.currentTarget.open) setError(null); }}>
      {text ? (
        <summary className={styles.exportAll} title={what}>
          {saved ? <SavedIcon /> : <DownloadIcon />}{progress ?? (saved ? 'Saved' : text)}<Icon icon={ChevronDown} size={14} />
          <span className={styles.live} aria-live="polite">{saved ? 'Saved' : ''}</span>
        </summary>
      ) : (
        <summary className={styles.icon} data-saved={saved || undefined} aria-label={`Download ${what}`} title={saved ? 'Saved' : `Download ${what}`}>
          {saved ? <SavedIcon /> : <DownloadIcon />}
          <span className={styles.live} aria-live="polite">{saved ? 'Saved' : ''}</span>
        </summary>
      )}
      <div className={styles.panel}>
        {items.map((item) => (
          <button
            key={item.key} type="button" className={styles.item}
            aria-disabled={item.disabled || (busy && !item.opens) ? true : undefined} title={item.disabled ?? item.title}
            onClick={() => void run(item)}
          >
            <span className={item.icon ? styles.withIcon : undefined}>{item.icon ? <Icon icon={item.icon} /> : null}{busy === item.key ? progress : item.label}</span>
            <span className={styles.hint}>{item.hint}</span>
          </button>
        ))}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
      </div>
    </details>
  );
}
