// After a deploy, a tab that was already open still asks for the previous build's page files, which no longer exist.
// Pure helpers behind components/PageError.tsx: recognise that error, and reload once instead of in a loop.

/** Wording by browser: Chrome / Edge, Firefox, Safari; then Vite's own for a missing stylesheet. */
const MISSING = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

export const isMissingChunk = (error: unknown): boolean => error instanceof Error && MISSING.test(error.message);

/** One automatic reload per minute: when the file is still missing right after a reload, the page says so instead. */
export const RELOAD_GAP_MS = 60_000;

export function shouldReload(error: unknown, nowMs: number, lastReloadMs: number | null, online: boolean): boolean {
  return online && isMissingChunk(error) && (lastReloadMs === null || nowMs - lastReloadMs > RELOAD_GAP_MS);
}
