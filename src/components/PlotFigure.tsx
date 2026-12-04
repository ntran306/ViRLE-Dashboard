// Renders an Observable Plot chart into a div that tracks its width. Colours are CSS variables, so the theme
// toggle repaints without re-rendering. `onPick` receives the datum under the pointer on click (Plot's pointer
// interaction sets `figure.value`), for click-through.
import { useEffect, useRef, useState } from 'react';

export type PlotElement = (SVGSVGElement | HTMLElement) & { value?: unknown };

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
    fig.addEventListener('click', onClick);
    fig.addEventListener('input', onInput);
    el.replaceChildren(fig);
    // Fade in on the first draw only; resizes and live updates swap the chart without animating (motion.css).
    if (!drawn.current) { drawn.current = true; el.classList.add('viz-enter'); }
    return () => {
      fig.removeEventListener('click', onClick);
      fig.removeEventListener('input', onInput);
      fig.remove();
    };
  }, [render, width]);

  return <div ref={host} className="plot-host" role="img" aria-label={label} />;
}
