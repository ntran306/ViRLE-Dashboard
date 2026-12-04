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
  pressMs: 80,
  savedMs: 1200,
} as const;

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
