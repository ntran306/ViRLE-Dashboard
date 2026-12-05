// Renders an Observable Plot chart into a div that tracks its width. Colours are CSS variables, so the theme
// toggle repaints without re-rendering. `onPick` receives the datum under the pointer on click (Plot's pointer
// interaction sets `figure.value`), for click-through. A tip closes on any scroll (Plot only closes it on pointerleave,
// so it used to stay on screen after scrolling away), and goes with the chart on a change of page or module.
import { useEffect, useRef, useState } from 'react';

export type PlotElement = (SVGSVGElement | HTMLElement) & { value?: unknown };

/** Closes Plot's pointer tips in `el`, pinned ones too: a mouse pointerleave clears a hover tip, then a pointerdown
 *  unpins a clicked one (it does nothing once nothing is pointed at). Neither event bubbles. */
function closeTips(el: Element): void {
  // `el` is the chart's own svg, or a <figure> around it (and any legend svgs) when Plot adds one.
  const svgs = el instanceof SVGSVGElement ? [el] : [...el.querySelectorAll('svg')];
  for (const svg of svgs) {
    svg.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    svg.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' }));
  }
}

export function PlotFigure<T>({ render, onPick, label, minWidth = 280 }: {
  /** Builds the chart for the given width; must be stable unless the chart should re-render (use useCallback). */
  render: (width: number) => PlotElement;
  onPick?: (datum: T, event: MouseEvent) => void;
  label: string;
  minWidth?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const pick = useRef(onPick);
  const drawn = useRef(false);
  useEffect(() => { pick.current = onPick; });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(minWidth, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [minWidth]);

  useEffect(() => {
    const el = host.current;
    if (!el || width === 0) return;
    const fig = render(width);
    const onClick = (e: Event) => {
      if (fig.value !== undefined && fig.value !== null) pick.current?.(fig.value as T, e as MouseEvent);
    };
    const onInput = () => fig.classList.toggle('clickable', Boolean(pick.current) && fig.value != null);
    const onScroll = () => { if (fig.value != null) closeTips(fig); };
    fig.addEventListener('click', onClick);
    fig.addEventListener('input', onInput);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    el.replaceChildren(fig);
    // Fade in on the first draw only; resizes and live updates swap the chart without animating (motion.css).
    if (!drawn.current) { drawn.current = true; el.classList.add('viz-enter'); }
    return () => {
      fig.removeEventListener('click', onClick);
      fig.removeEventListener('input', onInput);
      window.removeEventListener('scroll', onScroll, { capture: true });
      fig.remove();
    };
  }, [render, width]);

  return <div ref={host} className="plot-host" role="img" aria-label={label} />;
}
