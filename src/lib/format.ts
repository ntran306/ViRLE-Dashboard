// Display formatting (PLAN.md §5a.1: minutes with 1 decimal, local time, % with no decimals).

const dateTime = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const clockSec = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const fmtDateTime = (ms: number | undefined): string => (ms === undefined ? '–' : dateTime.format(ms));
export const fmtDate = (ms: number): string => dateOnly.format(ms);
export const fmtClock = (ms: number | undefined): string => (ms === undefined ? '–' : clock.format(ms));
export const fmtClockSec = (ms: number): string => clockSec.format(ms);

export const fmtPct = (p: number | null | undefined): string => (p === null || p === undefined ? '–' : `${Math.round(p)} %`);
export const fmtPts = (p: number | null | undefined): string =>
  p === null || p === undefined ? '–' : `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(Math.round(p))} pts`;
export const fmtMin = (min: number | null | undefined): string => (min === null || min === undefined ? '–' : `${min.toFixed(1)} min`);
export const fmtSecAsMin = (sec: number | null | undefined): string => (sec === null || sec === undefined ? '–' : fmtMin(sec / 60));
export const fmtGain = (g: number | null | undefined): string => (g === null || g === undefined ? '–' : g.toFixed(2));
export const fmtInt = (n: number): string => n.toLocaleString();

export function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

/** Shortens long labels for axes; the full text stays in the tooltip and table. */
export const clip = (s: string, max = 48): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** "pre" → "Pre-test", "in_module" → "In-module", "post" → "Post-test" (phase tag, options and captions). */
const PHASE_NAMES: Record<string, string> = { pre: 'Pre-test', in_module: 'In-module', post: 'Post-test' };
export const phaseTag = (p: string): string => PHASE_NAMES[p] ?? p.replace(/_/g, '-').replace(/^./, (c) => c.toUpperCase());

/** Parses a local "YYYY-MM-DD" to a Date at local midnight. */
export function dayToDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}
