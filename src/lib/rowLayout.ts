// Sizes of a horizontal chart with a name per row: pure, tested in Node. The marks: charts/rows.ts.

/** Below this card width (px) the names go above the bars. */
export const NARROW = 480;
/** Height of a row (px) with its name above: 12 px text, a 22 px bar and 12 px of space. */
export const STACKED_ROW = 48;
/** Class of the names above the bars, and how far (px) they sit from the row's middle. */
export const ROW_NAMES = 'row-names';
export const ROW_NAME_DY = -19;

/** Band-scale padding giving bars ≤ 24 px for a band of `step` px. */
export const bandPadding = (step: number): number => Math.max(0.2, 1 - 22 / step);

export function rowLayout(width: number, rows: number, o: { step: number; left: number; padding?: number }): { narrow: boolean; height: number; marginLeft: number; padding: number } {
  return width < NARROW
    ? { narrow: true, height: rows * STACKED_ROW, marginLeft: 10, padding: bandPadding(STACKED_ROW) }
    : { narrow: false, height: rows * o.step, marginLeft: o.left, padding: o.padding ?? bandPadding(o.step) };
}
