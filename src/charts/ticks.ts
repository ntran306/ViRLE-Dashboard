// The axis of a count (sessions, people, warnings): whole numbers only. Plot's own ticks go 0, 0.2, 0.4 … when the
// largest count is small, and hiding those labels still left their grid lines. Pure: no React, no Plot.

export interface CountAxis { domain: [number, number]; ticks: number[]; tickFormat: (d: number) => string }

/** Aim for at most this many steps between 0 and the top. Tunable. */
const STEPS = 5;

/** Spread into a Plot x or y scale: 0 up to the first tick at or above `max` (at least 1), in steps of 1, 2 or 5 × 10ⁿ. */
export function countAxis(max: number): CountAxis {
  const top = Math.max(1, Number.isFinite(max) ? Math.ceil(max) : 1);
  const power = 10 ** Math.floor(Math.log10(Math.max(1, top / STEPS)));
  const step = [1, 2, 5, 10].map((m) => m * power).find((v) => top / v <= STEPS) ?? 10 * power;
  const n = Math.ceil(top / step);
  return { domain: [0, n * step], ticks: Array.from({ length: n + 1 }, (_, i) => i * step), tickFormat: (d) => d.toLocaleString('en-US') };
}

/** The axis of a small amount of money: $0 up to the first tick at or above `max`, in steps of 1, 2 or 5 × 10ⁿ; every
 *  label has the same number of decimals. */
export function usdAxis(max: number, steps = STEPS): CountAxis {
  const top = Number.isFinite(max) && max > 0 ? max : 0.01;
  const power = Math.floor(Math.log10(top / steps));
  const [m, up] = ([[1, 0], [2, 0], [5, 0], [1, 1]] as const).find(([k, u]) => top / (k * 10 ** (power + u)) <= steps + 1e-9) ?? [1, 1];
  const step = m * 10 ** (power + up), digits = Math.max(0, -(power + up)), decimals = digits === 1 ? 2 : digits;
  const n = Math.ceil(top / step - 1e-9);
  const at = (i: number) => Number((i * step).toFixed(decimals));
  const label = (d: number) => (d === 0 ? '$0' : '$' + d.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  return { domain: [0, at(n)], ticks: Array.from({ length: n + 1 }, (_, i) => at(i)), tickFormat: label };
}

/** The largest count of `rows`, for countAxis. */
export const maxOf = <T>(rows: readonly T[], count: (r: T) => number): number => rows.reduce((m, r) => Math.max(m, count(r)), 0);
