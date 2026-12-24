// Horizontal charts with a name per row. With room, the names stand left of the bars; in a narrow card (a phone, or
// half a tablet) they move above their bar, so the bar keeps the width. Sizes: lib/rowLayout.ts.
import { ROW_NAME_DY, ROW_NAMES, rowLayout } from '../lib/rowLayout.ts';
import { Plot } from './plot.ts';

export { NARROW } from '../lib/rowLayout.ts';

/** Under the bars (px): the numbers, then the axis title clear of them. */
export const AXIS_ROOM = 42;

export interface RowOptions {
  /** The rows' keys, top to bottom. */
  domain: string[];
  /** Row height and left margin (px) when the names stand beside the bars. */
  step: number; left: number;
  /** The name shown; the key itself by default. */
  name?: (key: string) => string;
  padding?: number;
}

/** The y axis, the height of all rows together (the chart adds its x axis), and the names as marks when they go above. */
export function rowAxis(width: number, { domain, name = (k) => k, ...o }: RowOptions) {
  const { narrow, height, marginLeft, padding } = rowLayout(width, domain.length, o);
  const y = { domain, label: null, padding };
  return {
    height, marginLeft, marginBottom: AXIS_ROOM,
    y: narrow ? { ...y, axis: null } : { ...y, tickFormat: name },
    // Last in `marks`: their halo clears the gridlines and the baseline behind them.
    names: narrow ? [Plot.text(domain, {
      y: (k: string) => k, text: name, frameAnchor: 'left', dx: -marginLeft, dy: ROW_NAME_DY, textAnchor: 'start',
      fill: 'var(--text-2)', stroke: 'var(--surface)', strokeWidth: 5, paintOrder: 'stroke', lineWidth: Math.floor((width - 4) / 12), textOverflow: 'ellipsis', className: ROW_NAMES,
    })] : [],
  };
}
