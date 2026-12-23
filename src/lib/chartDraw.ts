// Charts draw themselves when they appear (Web Animations API on the SVG that Plot renders; no library, no re-render
// per frame). Only transform, opacity and stroke-dashoffset move. Axes, gridlines and tick labels never move: they
// fade in first (120 ms), then the marks draw. Timings: DRAW in motionTiming.ts; when to play: components/useDrawIn.ts.
//
//   barsX / barsY  bars grow from the baseline, 340 ms ease-out, 20 ms apart (capped at 210 ms); a stack grows as one
//                  unit; value labels and end dots follow their bar (100 ms fade, 150 ms pop)
//   lines          strokes draw (dashoffset = path length), 500 ms ease-in-out; then dots pop and labels fade
//   dumbbell       pre dot pops, the connector grows toward post (320 ms), post dot pops, then the "+N pts" label
//   box            box scales out from the median (300 ms), whiskers extend (200 ms), single visits fade in
//   sweep          (V21) visits sweep in left to right in time order, ≤ 600 ms
//   matrix         (V6) cells fade and scale 0.9 → 1, 140 ms, by row then column, all in within 500 ms
//
// Every animation is created paused with `fill: backwards`, so a chart below the fold waits in its start state until
// it scrolls into view; nothing is written to the DOM's attributes, so exports and live updates see the final chart.
import { barDelay, cellDelay, DRAW, sweepDelay, type DrawKind } from './motionTiming.ts';
import { ROW_NAMES } from './rowLayout.ts';

export type PlotDrawKind = Exclude<DrawKind, 'sweep' | 'matrix'>;

type Frames = Keyframe[];
const FADE: Frames = [{ opacity: 0 }, { opacity: 1 }];
const POP: Frames = [{ transform: 'scale(0)' }, { transform: 'scale(1)' }];
const GROW_X: Frames = [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }];
const GROW_Y: Frames = [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }];

/** Builds the animations at `speed` (1 = first appearance, 0.6 = replay); the caller pauses and plays them. */
class Plan {
  readonly out: Animation[] = [];
  private readonly speed: number;
  constructor(speed: number) { this.speed = speed; }
  add(el: Element, frames: Frames, ms: number, delay: number, easing = 'ease-out'): void {
    if (typeof el.animate !== 'function') return;
    this.out.push(el.animate(frames, { duration: ms * this.speed, delay: delay * this.speed, easing, fill: 'backwards' }));
  }
  /** Scale about `origin` (CSS transform-origin within the element's own box). */
  scale(el: Element, frames: Frames, origin: string, ms: number, delay: number, easing?: string): void {
    const s = (el as SVGElement | HTMLElement).style;
    s.transformBox = 'fill-box';
    s.transformOrigin = origin;
    this.add(el, frames, ms, delay, easing);
  }
}

const label = (g: Element): string => g.getAttribute('aria-label') ?? '';
const has = (g: Element, cls: string): boolean => g.classList.contains(cls);
const ROLE_CLASSES = ['draw-pre', 'draw-post', 'draw-connector', 'draw-box', 'draw-median', 'draw-whisker'];

/** Axes, gridlines, tick labels, baseline and reference rules (and marks tagged `draw-axis`, and row names above their bars): fade, never draw. */
export function isAxis(g: Element): boolean {
  const l = label(g);
  if (/axis|grid/.test(l) || has(g, 'draw-axis') || has(g, ROW_NAMES)) return true;
  return l === 'rule' && !ROLE_CLASSES.some((c) => has(g, c));
}

/** Index of the nearest value in sorted `keys`. */
function nearest(keys: readonly number[], v: number): number {
  let best = 0;
  for (let i = 1; i < keys.length; i++) if (Math.abs(keys[i] - v) < Math.abs(keys[best] - v)) best = i;
  return best;
}

/** Plans the draw-in of a chart Plot rendered. Returns the animations, running; the caller pauses them at once. */
export function planPlotDraw(svg: SVGSVGElement, kind: PlotDrawKind, speed: number): Animation[] {
  const p = new Plan(speed);
  const groups = [...svg.querySelectorAll(':scope > g[aria-label]')].filter((g) => label(g) !== 'tip');
  const axes = groups.filter(isAxis);
  const marks = groups.filter((g) => !axes.includes(g));
  for (const g of axes) p.add(g, FADE, DRAW.axis, 0);
  const of = (labels: string[]) => marks.filter((g) => labels.includes(label(g))).flatMap((g) => [...g.children]);
  const box = svg.getBoundingClientRect();
  const rect = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top, cx: (r.left + r.right) / 2 - box.left, cy: (r.top + r.bottom) / 2 - box.top };
  };
  const t0 = DRAW.axis;

  if (kind === 'barsX' || kind === 'barsY') {
    const horizontal = kind === 'barsX';
    const bars = of(['bar', 'rect']).map((el) => ({ el, r: rect(el) }));
    // One stagger step per row (barsX) or per column (barsY): overlaid or stacked bars of a row grow together.
    const keys = [...new Set(bars.map(({ r }) => Math.round(horizontal ? r.cy : r.cx)))].sort((a, b) => a - b);
    const base = Math.max(...bars.map(({ r }) => r.bottom)), start = Math.min(...bars.map(({ r }) => r.left));
    for (const { el, r } of bars) {
      const delay = t0 + barDelay(keys.indexOf(Math.round(horizontal ? r.cy : r.cx)));
      // Every segment of a stack scales towards the common baseline, so a row grows from the left as one unit.
      if (horizontal) p.scale(el, GROW_X, `${start - r.left}px 50%`, DRAW.bar, delay);
      // Same for a vertical stack: it grows bottom-up as one unit.
      else p.scale(el, GROW_Y, `50% ${base - r.top}px`, DRAW.bar, delay);
    }
    const doneAt = (el: Element) => {
      if (!keys.length) return t0;
      const r = rect(el);
      return t0 + barDelay(nearest(keys, horizontal ? r.cy : r.cx)) + DRAW.bar;
    };
    for (const el of of(['text'])) p.add(el, FADE, DRAW.label, doneAt(el));
    for (const el of of(['dot'])) p.scale(el, POP, '50% 50%', DRAW.pop, doneAt(el));
    for (const g of marks.filter((g) => !['bar', 'rect', 'text', 'dot'].includes(label(g)))) p.add(g, FADE, DRAW.label, t0);
    return p.out;
  }

  if (kind === 'lines') {
    for (const el of of(['line'])) {
      if (!(el instanceof SVGGeometryElement)) continue;
      const len = el.getTotalLength();
      const dash = `${len} ${len}`;
      p.add(el, [{ strokeDasharray: dash, strokeDashoffset: len }, { strokeDasharray: dash, strokeDashoffset: 0 }], DRAW.line, t0, 'ease-in-out');
    }
    const end = t0 + DRAW.line;
    for (const el of of(['dot'])) p.scale(el, POP, '50% 50%', DRAW.pop, end);
    for (const el of of(['text'])) p.add(el, FADE, DRAW.label, end);
    for (const g of marks.filter((g) => !['line', 'dot', 'text'].includes(label(g)))) p.add(g, FADE, DRAW.label, t0);
    return p.out;
  }

  if (kind === 'dumbbell') {
    // Pre dots (and their likely-range lines) → connector grows toward post → post dots → the "+N pts" labels.
    const tConnector = t0 + DRAW.dumbbellPop;
    const tPost = tConnector + DRAW.connector;
    const tLabel = tPost + DRAW.dumbbellPop;
    const phase = (g: Element, at: number) => {
      for (const el of g.children) {
        if (el instanceof SVGCircleElement) p.scale(el, POP, '50% 50%', DRAW.dumbbellPop, at);
        else p.add(el, FADE, DRAW.dumbbellPop, at);
      }
    };
    for (const g of marks) {
      if (has(g, 'draw-pre')) phase(g, t0);
      else if (has(g, 'draw-post')) phase(g, tPost);
      else if (has(g, 'draw-connector')) {
        for (const el of g.children) {
          // x1 is the pre end: the line grows from there, left or right.
          const b = (el as SVGGraphicsElement).getBBox();
          p.scale(el, GROW_X, `${Number(el.getAttribute('x1')) - b.x}px 50%`, DRAW.connector, tConnector, 'ease-in-out');
        }
      } else p.add(g, FADE, DRAW.label, tLabel);
    }
    return p.out;
  }

  // box: the median tick is there from the start; the box opens out from it, then the whiskers, then single visits.
  const medians = marks.filter((g) => has(g, 'draw-median')).flatMap((g) => [...g.children]).map((el) => rect(el));
  const fromMedian = (el: Element, ms: number, delay: number) => {
    const r = rect(el);
    const m = medians.length ? medians.reduce((a, b) => (Math.abs(b.cy - r.cy) < Math.abs(a.cy - r.cy) ? b : a)) : null;
    p.scale(el, GROW_X, m ? `${m.cx - r.left}px 50%` : '50% 50%', ms, delay);
  };
  const tWhisker = t0 + DRAW.box;
  const tDots = tWhisker + DRAW.whisker;
  for (const g of marks) {
    if (has(g, 'draw-median')) p.add(g, FADE, DRAW.axis, 0);
    else if (has(g, 'draw-box')) for (const el of g.children) fromMedian(el, DRAW.box, t0);
    else if (has(g, 'draw-whisker')) for (const el of g.children) fromMedian(el, DRAW.whisker, tWhisker);
    else p.add(g, FADE, DRAW.outlier, tDots);
  }
  return p.out;
}

/**
 * V21 timeline (plain SVG): [data-draw-axis] parts fade in first, then each [data-sweep] visit grows from its start,
 * delayed by where it starts on the time axis (data-frac, 0–1), so the visits sweep in left to right.
 */
export function planSweep(svg: SVGSVGElement, speed: number): Animation[] {
  const p = new Plan(speed);
  for (const el of svg.querySelectorAll('[data-draw-axis]')) p.add(el, FADE, DRAW.axis, 0);
  for (const el of svg.querySelectorAll<SVGGElement>('[data-sweep]')) {
    p.scale(el, GROW_X, '0px 50%', DRAW.sweepBar, DRAW.axis + sweepDelay(Number(el.dataset.frac)));
  }
  return p.out;
}

/**
 * V6 matrix (HTML): the cells of the rows in view fade and scale 0.9 → 1, by row and column. Rows scrolled out of the
 * matrix's own box are left alone (nobody sees them draw).
 */
export function planMatrix(body: HTMLElement, speed: number): Animation[] {
  const p = new Plan(speed);
  const bb = body.getBoundingClientRect();
  const rows = [...body.querySelectorAll<HTMLElement>('[data-row]')].filter((r) => {
    const rr = r.getBoundingClientRect();
    return rr.top < bb.bottom && rr.bottom > bb.top;
  });
  rows.forEach((row, i) => {
    const head = row.querySelector('[role="rowheader"]');
    if (head) p.add(head, FADE, DRAW.cell, cellDelay(i, 0));
    row.querySelectorAll('[data-cell]').forEach((cell, c) => {
      p.add(cell, [{ opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'none' }], DRAW.cell, cellDelay(i, c));
    });
  });
  return p.out;
}
