import { describe, expect, it } from 'vitest';
import { isMissingChunk, RELOAD_GAP_MS, shouldReload } from './staleChunk.ts';

const missing = new TypeError('Failed to fetch dynamically imported module: https://x.test/assets/SurveysPage-abc.js');

describe('a page file from an older build', () => {
  it('is recognised in every browser, and nothing else is', () => {
    expect(isMissingChunk(missing)).toBe(true);
    expect(isMissingChunk(new TypeError('error loading dynamically imported module: https://x.test/a.js'))).toBe(true);
    expect(isMissingChunk(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isMissingChunk(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true);
    expect(isMissingChunk(new TypeError("Cannot read properties of undefined (reading 'n')"))).toBe(false);
    expect(isMissingChunk('Failed to fetch dynamically imported module')).toBe(false);
  });
  it('reloads once, not in a loop, and never while offline', () => {
    expect(shouldReload(missing, 1_000, null, true)).toBe(true);
    expect(shouldReload(missing, 1_000 + RELOAD_GAP_MS, 1_000, true)).toBe(false);
    expect(shouldReload(missing, 1_001 + RELOAD_GAP_MS, 1_000, true)).toBe(true);
    expect(shouldReload(missing, 1_000, null, false)).toBe(false);
    expect(shouldReload(new Error('other'), 1_000, null, true)).toBe(false);
  });
});
