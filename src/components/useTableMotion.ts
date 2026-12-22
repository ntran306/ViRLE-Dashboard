// React side of src/lib/motion.ts: when rows animate in, and which cells flash on live updates.
//   entry  on first render (not on coming back to a view already seen, lib/pageEntrance.ts) and when the global filters or the dev-trial toggle change (the filter key)
//   flash  only when data changes under the same filters (a live update); never re-runs the entry
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';
import { cellsToFlash, fadeIn, flashCell, MOTION, rowsIn } from '../lib/motion.ts';
import { EntranceContext } from '../state/EntranceContext.ts';
import { filterSearch } from '../state/url.ts';

/** Changes when a global filter or the dev-trial toggle changes, not when live data arrives. */
export function useFilterKey(): string {
  const { search } = useLocation();
  return useMemo(() => filterSearch(search).toString(), [search]);
}

/** Rows matching `selector` inside `root` fade in on first render and on every filter change. */
export function useRowsIn(root: RefObject<Element | null>, selector: string, filterKey: string, opts: { enabled?: boolean; bars?: boolean } = {}): void {
  const { enabled = true, bars = false } = opts;
  const shown = useRef<string | null>(null);
  const entrance = useContext(EntranceContext);
  useLayoutEffect(() => {
    // Still the first show when React runs the effect twice for the same filters (StrictMode).
    const isFirst = shown.current === null || shown.current === filterKey;
    shown.current = filterKey;
    const el = root.current;
    if (!enabled || !el || (isFirst && entrance === 0)) return;
    // Bars grow on first show only; a filter change re-runs the rows, not the bars.
    rowsIn([...el.querySelectorAll(selector)], { bars: bars && isFirst });
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Cells marked data-cell="<key>" flash when their value changes while the filters stay the same (live data).
 * `values` maps each cell key to its value as text; it is read after every render.
 */
export function useCellFlash(root: RefObject<Element | null>, values: () => Map<string, string>, filterKey: string): void {
  const prev = useRef<{ key: string; values: Map<string, string> } | null>(null);
  const last = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = values();
    const before = prev.current;
    prev.current = { key: filterKey, values: next };
    const el = root.current;
    if (!before || before.key !== filterKey || !el) return;
    for (const k of cellsToFlash(before.values, next, last.current, Date.now())) {
      const cell = el.querySelector<HTMLElement>(`[data-cell="${CSS.escape(k)}"]`);
      if (cell) flashCell(cell);
    }
  });
}

/**
 * The content below an in-page switcher fades in (120 ms) when `key` changes (another module, another question filter).
 * Nothing re-mounts: the switcher, the header and the tables' sort state stay as they are; not on first render.
 */
export function useSwapIn(root: RefObject<Element | null>, key: string): void {
  const shown = useRef(key);
  useLayoutEffect(() => {
    if (shown.current === key) return;
    shown.current = key;
    fadeIn(root.current, MOTION.contentSwapMs);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** True for 1.2 s after `mark()`: a download button shows Check once its file is saved. */
export function useSavedFlag(): [boolean, () => void] {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const mark = useCallback(() => {
    clearTimeout(timer.current);
    setSaved(true);
    timer.current = setTimeout(() => setSaved(false), MOTION.savedMs);
  }, []);
  return [saved, mark];
}
