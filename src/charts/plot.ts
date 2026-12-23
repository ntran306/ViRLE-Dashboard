// Shared Observable Plot settings (PLAN.md §5a.1, dataviz mark specs): themed via CSS variables, thin marks,
// recessive axes, a tooltip on every mark.
import * as Plot from '@observablehq/plot';
import type { ModuleId } from '../model/index.ts';
import type { PlotElement } from '../components/PlotFigure.tsx';

export { Plot };
export { tipKey } from '../lib/tipText.ts';

export const modColor = (m: ModuleId): string => `var(--mod-${m})`;
export const SMALL_N = 'var(--small-n)';

/** Plot.plot with the dashboard defaults. */
export function plot(options: Plot.PlotOptions): PlotElement {
  return Plot.plot({
    style: { background: 'transparent', fontSize: '12px', color: 'var(--text-2)', overflow: 'visible' },
    ...options,
  }) as PlotElement;
}

/** Tip options. Plot only finds the mark and keeps its `title` lines, unwrapped; the shared hover card shows them
 *  (components/PlotFigure.tsx). How to write the lines: lib/tipText.ts. */
export const TIP = { lineWidth: Infinity, maxRadius: 40 } as const;

/** Fixed 0–100 % accuracy scale with a faint rule at 50 % (§5a.1). */
export const PCT_DOMAIN: [number, number] = [0, 100];
export const pctTicks = [0, 25, 50, 75, 100];
export const fifty = (dir: 'x' | 'y') =>
  dir === 'x' ? Plot.ruleX([50], { stroke: 'var(--axis)', strokeOpacity: 0.8 }) : Plot.ruleY([50], { stroke: 'var(--axis)', strokeOpacity: 0.8 });

/** Ticks formatted as "50 %". */
export const pctFormat = (d: number): string => `${d} %`;

/** Band-scale padding giving bars ≤ 24 px for a band of `step` px. */
export const bandPadding = (step: number): number => Math.max(0.2, 1 - 22 / step);
