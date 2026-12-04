// Table motion (Web Animations API + CSS, no library). Only transform, opacity and background-color move. Every
// effect is skipped under prefers-reduced-motion (the cell flash becomes a static 1 s highlight). Nothing here
// blocks input or holds data back: rows are in the DOM and clickable from the first frame.
//
//   rows in     160 ms fade + 4 px rise, ease-out, +15 ms per row for the first 20 rows (≤ 445 ms), rest at once
//   sort        rows FLIP to their new places, 200 ms ease-out, tables of ≤ 100 rows only (arrow: CSS, 150 ms)
//   bars        grow from 0 over 300 ms ease-out, staggered with their row, first show only
//   cell flash  a changed value's cell fades a highlight out over 600 ms, at most once per cell every 2 s
//   view swap   150 ms fade-in of the chart or table that was switched to
//   content     120 ms fade-in of a page's content below an in-page switcher (another module); the switcher stays
//   press       80 ms pressed state on a clickable row before it navigates (CSS: [data-pressed])

export { cellsToFlash, MOTION } from './motionTiming.ts';
import { MOTION } from './motionTiming.ts';

export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const canAnimate = (el: Element): boolean => typeof el.animate === 'function';

/** Rows fade and rise in, the first 20 staggered; with `bars`, their [data-bar] fills grow too. */
export function rowsIn(rows: readonly Element[], { bars = false }: { bars?: boolean } = {}): void {
  if (reducedMotion()) return;
  rows.slice(0, MOTION.rowStaggerCount).forEach((row, i) => {
    if (!canAnimate(row)) return;
    const delay = i * MOTION.rowStaggerMs;
    row.animate(
      [{ opacity: 0, transform: `translateY(${MOTION.rowRisePx}px)` }, { opacity: 1, transform: 'none' }],
      { duration: MOTION.rowInMs, delay, easing: 'ease-out', fill: 'backwards' },
    );
    if (bars) {
      for (const bar of row.querySelectorAll('[data-bar]')) {
        bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: MOTION.barGrowMs, delay, easing: 'ease-out', fill: 'backwards' });
      }
    }
  });
}

/** Top of every [data-row] in `root`, by its key, before a reorder. */
export function rowTops(root: Element): Map<string, number> {
  const out = new Map<string, number>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-row]')) out.set(el.dataset.row ?? '', el.getBoundingClientRect().top);
  return out;
}

/** FLIP: rows that moved since `before` slide from their old place to the new one. */
export function flipRows(root: Element, before: ReadonlyMap<string, number>): void {
  if (reducedMotion()) return;
  for (const el of root.querySelectorAll<HTMLElement>('[data-row]')) {
    const was = before.get(el.dataset.row ?? '');
    if (was === undefined || !canAnimate(el)) continue;
    const dy = was - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: MOTION.sortFlipMs, easing: 'ease-out' });
  }
}

/** A soft highlight that fades out (static for 1 s under reduced motion). */
export function flashCell(el: HTMLElement): void {
  const color = getComputedStyle(el).getPropertyValue('--flash').trim() || 'rgb(255 214 0 / 0.35)';
  if (reducedMotion() || !canAnimate(el)) {
    el.style.backgroundColor = color;
    setTimeout(() => { el.style.backgroundColor = ''; }, MOTION.flashStaticMs);
    return;
  }
  el.animate([{ backgroundColor: color }, { backgroundColor: 'transparent' }], { duration: MOTION.flashMs, easing: 'ease-out' });
}

/** The view switched to (chart or table, or a module's content) fades in. */
export function fadeIn(el: Element | null, ms: number = MOTION.viewSwapMs): void {
  if (!el || reducedMotion() || !canAnimate(el)) return;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-out' });
}

/** Shows the pressed state for 80 ms, then runs `go` (at once under reduced motion). */
export function pressThen(el: HTMLElement, go: () => void): void {
  if (reducedMotion()) { go(); return; }
  el.dataset.pressed = '';
  setTimeout(() => { delete el.dataset.pressed; go(); }, MOTION.pressMs);
}
