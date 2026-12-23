// Renders an Observable Plot chart into a div that tracks its width. Colours are CSS variables, so the theme
// toggle repaints without re-rendering. `onPick` receives the datum under the pointer on click (Plot's pointer
// interaction sets `figure.value`), for click-through. Hovering: Plot finds the mark nearest the pointer and writes its
// text into its own (hidden) tip; the shared card (lib/hoverCard.ts) shows that text and glides along, while the rest
// of the chart steps back (lib/plotFocus.ts). Any scroll closes it, and so does a change of page or module.
// The chart draws itself when it first scrolls into view, and again (faster) after a change of module or filters;
// `draw` says how (lib/chartDraw.ts). Live updates and resizes swap the chart in at its final state.
import { useEffect, useRef, useState } from 'react';
import { planPlotDraw, type PlotDrawKind } from '../lib/chartDraw.ts';
import { hideCard, showCard } from '../lib/hoverCard.ts';
import { DRAW } from '../lib/motionTiming.ts';
import { clearFocus, focusPlot, type FocusMode } from '../lib/plotFocus.ts';
import { useDrawIn } from './useDrawIn.ts';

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

/** What Plot's hidden tip says and where it points: one <tspan> per line (TIP never wraps), at the tip's origin. */
function readTip(svg: SVGSVGElement): { text: string; x: number; y: number; index?: number } | null {
  for (const g of svg.querySelectorAll<SVGGElement & { __data__?: unknown }>("g[aria-label='tip'] > g")) {
    const m = g.getScreenCTM();
    const text = [...g.querySelectorAll('tspan')].map((t) => (t.textContent ?? '').replace(/\u200b/g, '')).join('\n');
    if (m && text) return { text, x: m.e, y: m.f, ...(typeof g.__data__ === 'number' ? { index: g.__data__ } : {}) };
  }
  return null;
}

const FOCUS: Record<PlotDrawKind | 'none', FocusMode> = { barsX: 'row', barsY: 'column', lines: 'column', dumbbell: 'row', box: 'row', none: 'row' };

export function PlotFigure<T>({ render, onPick, label, minWidth = 280, draw = 'none', focus = FOCUS[draw] }: {
  /** Builds the chart for the given width; must be stable unless the chart should re-render (use useCallback). */
  render: (width: number) => PlotElement;
  onPick?: (datum: T, event: MouseEvent) => void;
  label: string;
  minWidth?: number;
  /** How the marks draw in: bars growing along x or y, lines drawing, a dumbbell, a box plot; or not at all. */
  draw?: PlotDrawKind | 'none';
  /** What stays lit under the pointer (lib/plotFocus.ts); by default it follows from `draw`. */
  focus?: FocusMode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const pick = useRef(onPick);
  const drawIn = useDrawIn(host);
  const drawnFor = useRef<{ render: unknown; key: string } | null>(null);
  const latest = useRef({ drawIn, draw });
  useEffect(() => { pick.current = onPick; latest.current = { drawIn, draw }; });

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
    const plotSvg = fig instanceof SVGSVGElement ? fig : fig.querySelector('svg');
    const onInput = () => {
      fig.classList.toggle('clickable', Boolean(pick.current) && fig.value != null);
      const tip = fig.value != null && plotSvg ? readTip(plotSvg) : null;
      if (tip && plotSvg) showCard(fig, focusPlot(plotSvg, focus, tip, tip.index), tip.text);
      else { hideCard(fig); if (plotSvg) clearFocus(plotSvg); }
    };
    const onScroll = () => { if (fig.value != null) closeTips(fig); };
    // A tapped or pinned card goes when something else is pressed.
    const onPress = (e: PointerEvent) => { if (fig.value != null && !fig.contains(e.target as Node)) closeTips(fig); };
    fig.addEventListener('click', onClick);
    fig.addEventListener('input', onInput);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('pointerdown', onPress);
    el.replaceChildren(fig);
    // First draw on this page: full speed; data from another module or other filters: a faster replay; a draw still
    // waiting below the fold moves to the new chart; live data and resizes: none.
    const { drawIn: d, draw: kind } = latest.current;
    const before = drawnFor.current;
    drawnFor.current = { render, key: d.key };
    const speed = !before ? d.firstSpeed() : before.render !== render && before.key !== d.key ? DRAW.replay : d.pendingSpeed();
    if (kind !== 'none' && speed !== null && plotSvg) d.arm((s) => planPlotDraw(plotSvg, kind, s), speed);
    return () => {
      fig.removeEventListener('click', onClick);
      fig.removeEventListener('input', onInput);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('pointerdown', onPress);
      hideCard(fig);
      fig.remove();
    };
  }, [render, width, focus]);

  return <div ref={host} className="plot-host" role="img" aria-label={label} />;
}
