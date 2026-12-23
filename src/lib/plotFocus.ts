// The chart answers the pointer: what you point at stays as it is, the rest steps back, and a soft band glides along
// behind it. Works on the SVG that Plot rendered, by classes only (styles/viz.css), so nothing is drawn again.
//
//   row      a horizontal chart: everything on the row, its name on the axis too
//   column   a vertical chart: the whole bar or stack, or the point of a trend line
//   segment  pieces side by side in one bar
//   series   lines from pre to post: the line under the pointer, its two ends and their labels
import { isAxis } from './chartDraw.ts';
import { ROW_NAME_DY, ROW_NAMES } from './rowLayout.ts';

export type FocusMode = 'row' | 'column' | 'segment' | 'series';

const DIM = 'is-dim', HOT = 'is-hot';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Grey marks mean "few answers", whatever the legend says: never dimmed by a legend item. */
const SMALL_N = 'var(--small-n-fill)';

const name = (g: Element) => g.getAttribute('aria-label') ?? '';
const groupsOf = (svg: SVGSVGElement) => [...svg.querySelectorAll(':scope > g[aria-label]')].filter((g) => name(g) !== 'tip');
const midX = (r: DOMRect) => (r.left + r.right) / 2;
const midY = (r: DOMRect) => (r.top + r.bottom) / 2;

export function clearFocus(svg: SVGSVGElement): void {
  for (const e of svg.querySelectorAll(`.${DIM}, .${HOT}`)) e.classList.remove(DIM, HOT);
  svg.querySelector(':scope > .hover-band')?.removeAttribute('data-on');
}

/** Moves the band to a box given in window coordinates. It is the chart's first child, so it lies behind everything. */
function moveBand(svg: SVGSVGElement, box: { left: number; top: number; width: number; height: number }): void {
  const m = svg.getScreenCTM()?.inverse();
  if (!m) return;
  let band = svg.querySelector<SVGRectElement>(':scope > .hover-band');
  if (!band) {
    band = document.createElementNS(SVG_NS, 'rect');
    band.setAttribute('class', 'hover-band');
    band.setAttribute('rx', '6');
    svg.prepend(band);
  }
  const at = new DOMPoint(box.left, box.top).matrixTransform(m);
  if (!band.hasAttribute('data-on')) band.style.transition = 'none';
  band.setAttribute('width', String(Math.max(0, box.width * m.a)));
  band.setAttribute('height', String(Math.max(0, box.height * m.d)));
  band.style.transform = `translate(${at.x}px, ${at.y}px)`;
  if (band.style.transition) { void band.getBoundingClientRect(); band.style.transition = ''; }
  band.setAttribute('data-on', '');
}

/** Highlights what lies at `at` (window coordinates of the point Plot picked; `index` is its row in the data).
 *  Returns the box the hover card should keep clear of. */
export function focusPlot(svg: SVGSVGElement, mode: FocusMode, at: { x: number; y: number }, index: number | undefined): { left: number; top: number; right: number; bottom: number } {
  const groups = groupsOf(svg);
  const marks = groups.filter((g) => !isAxis(g));
  const set = (e: Element, lit: boolean, hot = false) => { e.classList.toggle(DIM, !lit); e.classList.toggle(HOT, hot); };
  const point = { left: at.x, right: at.x, top: at.y - 6, bottom: at.y + 6 };

  if (mode === 'series') {
    // A group with one line (the mean) is context, not a choice: it stays as it is.
    const lines = marks.filter((g) => name(g) === 'line' && g.children.length > 1).flatMap((g) => [...g.children] as SVGPathElement[]);
    const own = (l: SVGPathElement) => index !== undefined && ((l as { __data__?: unknown }).__data__ as ArrayLike<number> | undefined) !== undefined
      && Array.from((l as unknown as { __data__: ArrayLike<number> }).__data__).includes(index);
    const hot = lines.find(own);
    for (const l of lines) set(l, !hot || l === hot, l === hot);
    if (!hot) return point;
    const m = hot.getScreenCTM();
    const ends = m ? [0, hot.getTotalLength()].map((d) => hot.getPointAtLength(d).matrixTransform(m)) : [];
    const mid = ends.length ? (ends[0].x + ends[1].x) / 2 : 0;
    for (const g of marks) {
      if (name(g) === 'line' || g.children.length <= 2) continue;
      for (const e of g.children) {
        const r = e.getBoundingClientRect();
        set(e, ends.some((p) => Math.abs(midY(r) - p.y) < 7 && (midX(r) < mid) === (p.x < mid)));
      }
    }
    return point;
  }

  const frame = svg.getBoundingClientRect();
  if (mode === 'row') {
    const above = groups.filter((g) => g.classList.contains(ROW_NAMES));
    const labels = (above.length ? above : groups.filter((g) => name(g) === 'y-axis tick label')).flatMap((g) => [...g.children]);
    const ys = labels.map((l) => midY(l.getBoundingClientRect()) - (above.length ? ROW_NAME_DY : 0));
    const rowOf = (y: number) => ys.reduce((best, v, i) => (Math.abs(v - y) < Math.abs(ys[best] - y) ? i : best), 0);
    const row = ys.length ? rowOf(at.y) : -1;
    for (const g of marks) {
      for (const e of g.children) {
        const r = e.getBoundingClientRect();
        set(e, row < 0 ? r.top - 3 <= at.y && at.y <= r.bottom + 3 : rowOf(midY(r)) === row);
      }
    }
    labels.forEach((l, i) => l.classList.toggle(HOT, i === row));
    const sorted = ys.toSorted((a, b) => a - b);
    const step = Math.min(56, ...sorted.slice(1).map((v, i) => v - sorted[i]).filter((d) => d > 1));
    const y = row < 0 ? at.y : ys[row];
    const box = { left: frame.left, top: y - step / 2 + 1, width: frame.width, height: step - 2 };
    if (ys.length > 1) moveBand(svg, box);
    return { left: at.x, right: at.x, top: y - step / 2, bottom: y + step / 2 };
  }

  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const g of marks) {
    if (name(g) === 'line') continue;
    for (const e of g.children) {
      const r = e.getBoundingClientRect();
      const lit = r.left - 1 <= at.x && at.x <= r.right + 1;
      set(e, lit);
      if (lit && r.width > 0) { left = Math.min(left, r.left); right = Math.max(right, r.right); top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); }
    }
  }
  if (left > right) return point;
  for (const g of groups.filter((x) => name(x) === 'x-axis tick label')) {
    for (const e of g.children) { const r = e.getBoundingClientRect(); e.classList.toggle(HOT, r.width > 0 && r.left <= at.x && at.x <= r.right); }
  }
  if (mode === 'column') {
    const base = groups.find((g) => name(g) === 'rule')?.getBoundingClientRect().bottom ?? Math.max(bottom, frame.bottom - 4);
    const grid = groups.find((g) => /grid/.test(name(g)))?.getBoundingClientRect();
    const head = Math.min(top, grid && grid.height > 0 ? grid.top : frame.top);
    moveBand(svg, { left: left - 4, top: head, width: right - left + 8, height: base - head });
  }
  return { left, right, top, bottom };
}

/** Pointing at a legend item keeps the marks of that colour and lets the rest of the card's charts step back. */
export function focusColor(root: Element | null, color: string | null): void {
  for (const svg of root?.querySelectorAll<SVGSVGElement>('.plot-host svg') ?? []) {
    clearFocus(svg);
    if (!color) continue;
    const marks = groupsOf(svg).filter((g) => !isAxis(g) && name(g) !== 'text').flatMap((g) => [...g.children]);
    const colors = (e: Element) => ['fill', 'stroke'].map((a) => e.getAttribute(a) ?? e.parentElement?.getAttribute(a));
    if (!marks.some((e) => colors(e).includes(color))) continue;
    for (const e of marks) { const c = colors(e); if (!c.includes(color) && !c.includes(SMALL_N)) e.classList.add(DIM); }
  }
}
