// Timings of the table motion (lib/motion.ts) and the pure part of the live-update cell flash. No DOM: tested in Node.

export const MOTION = {
  rowInMs: 160,
  rowRisePx: 4,
  rowStaggerMs: 15,
  rowStaggerCount: 20,
  sortFlipMs: 200,
  sortFlipMaxRows: 100,
  barGrowMs: 300,
  flashMs: 600,
  flashStaticMs: 1000,
  flashGapMs: 2000,
  viewSwapMs: 150,
  /** In-page switch (another module, another question filter): the content below the switcher fades in. */
  contentSwapMs: 120,
  /** The active-choice outline of a switcher slides to the new choice. */
  switchMs: 150,
  pressMs: 80,
  savedMs: 1200,
} as const;

/**
 * Chart draw-in (lib/chartDraw.ts), in ms at full speed. Axes and gridlines fade in first (`axis`), then the marks draw.
 * Every chart is done within `budget` of entering view; a replay (another module, other filters) runs at `replay` ×.
 */
export const DRAW = {
  budget: 800,
  replay: 0.6,
  axis: 120,
  bar: 340,
  barStagger: 20,
  barStaggerCap: 210,
  label: 100,
  line: 500,
  pop: 150,
  dumbbellPop: 120,
  connector: 320,
  box: 300,
  whisker: 200,
  outlier: 120,
  cell: 140,
  cellRow: 25,
  cellCol: 10,
  cellCap: 500,
  sweepSpread: 360,
  sweepBar: 240,
} as const;

/** Delay of the i-th bar (or stack, or row of bars): 20 ms apart, capped. */
export const barDelay = (i: number): number => Math.min(i * DRAW.barStagger, DRAW.barStaggerCap);

/** Delay of a matrix cell: by row, then column, so the whole matrix is in within `cellCap`. */
export const cellDelay = (row: number, col: number): number => Math.min(row * DRAW.cellRow + col * DRAW.cellCol, DRAW.cellCap - DRAW.cell);

/** Delay of a timeline bar starting at `frac` (0–1) of the time axis: the bars sweep in left to right. */
export const sweepDelay = (frac: number): number => Math.max(0, Math.min(1, frac)) * DRAW.sweepSpread;

export type DrawKind = 'barsX' | 'barsY' | 'lines' | 'dumbbell' | 'box' | 'sweep' | 'matrix';

/** When the last mark of a chart of this kind has finished, at full speed (the budget check, motion.test.ts). */
export function drawEnd(kind: DrawKind): number {
  const D = DRAW;
  switch (kind) {
    case 'barsX': case 'barsY': return D.axis + D.barStaggerCap + D.bar + D.label;
    case 'lines': return D.axis + D.line + Math.max(D.pop, D.label);
    case 'dumbbell': return D.axis + D.dumbbellPop + D.connector + D.dumbbellPop + D.label;
    case 'box': return D.axis + D.box + D.whisker + D.outlier;
    case 'sweep': return D.axis + D.sweepSpread + D.sweepBar;
    case 'matrix': return D.cellCap;
  }
}

/** Page-local params that pick or show something without changing what a chart plots: no replay when they change. */
const NO_REPLAY_PARAMS = ['qid', 'checks', 'export', 'view'];

/** What a chart's draw depends on besides live data: the page and its filters. A change replays the draw (faster). */
export function drawKey(pathname: string, search: string): string {
  const p = new URLSearchParams(search);
  for (const k of NO_REPLAY_PARAMS) p.delete(k);
  p.sort();
  return `${pathname}?${p.toString()}`;
}

/**
 * The page section a path belongs to: the route fade (motion.css .route-enter) runs only when this changes, so a
 * change of module (/modules/M1 → /modules/M2), of filters or of ?checks=1 never fades the whole page.
 * Each session page is its own section ("session:<runId>"): opening another session is a new page.
 */
export function routeSection(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'sessions' && parts[1]) return `session:${parts[1]}`;
  return parts[0] ?? 'overview';
}

/**
 * Cells to flash after a live update: the value changed since the last snapshot of the same table and filters, and
 * the cell hasn't flashed in the last `gapMs`. `last` (cell → time of its last flash) is updated in place.
 * Cells that are new (a new row) never flash.
 */
export function cellsToFlash(
  prev: ReadonlyMap<string, string>, next: ReadonlyMap<string, string>, last: Map<string, number>, nowMs: number, gapMs: number = MOTION.flashGapMs,
): string[] {
  const out: string[] = [];
  for (const [key, value] of next) {
    const was = prev.get(key);
    if (was === undefined || was === value) continue;
    const at = last.get(key);
    if (at !== undefined && nowMs - at < gapMs) continue;
    last.set(key, nowMs);
    out.push(key);
  }
  return out;
}
