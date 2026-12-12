// PLAN.md §8 M1: normalize + all aggregates on synthetic-200.json < 150 ms in Node.
// Each pass normalizes from the raw object again (what the app does on every Firebase snapshot). The budget
// is checked on the best of 3 passes so a cold JIT on a slow CI runner doesn't make the test flaky; all
// three timings are logged.
// `npm test` runs this file on its own after the rest of the suite: with ~30 test files in parallel the CPU
// contention alone pushed it over the budget (about 160 ms in the full run, about 53 ms alone, 2026-12-11).
import { describe, expect, it } from 'vitest';
import { loadFixture } from '../test/fixtures.ts';
import { aggregateAll } from './aggregate.ts';
import { defaultConfig as config } from './config.ts';
import { normalize } from './normalize.ts';

const BUDGET_MS = 150;

describe('performance on synthetic-200.json', () => {
  const raw = loadFixture('synthetic-200');   // JSON.parse is outside the timed part (Firebase hands us parsed objects)
  const now = Date.UTC(2026, 11, 2, 12);

  it(`normalize + aggregateAll < ${BUDGET_MS} ms`, () => {
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const ds = normalize(raw, config, now);
      const all = aggregateAll(ds.sessions, config);
      times.push(performance.now() - t0);
      expect(ds.sessions).toHaveLength(200);
      expect(all.overview.sessions).toBe(200);
    }
    console.log(`normalize + aggregateAll, 200 sessions: ${times.map((t) => t.toFixed(1)).join(' / ')} ms (first is cold)`);
    expect(Math.min(...times)).toBeLessThan(BUDGET_MS);
  });

  it('synthetic data is clean: no warnings but status mismatches', () => {
    // The generator writes run statuses the way the headset does (editor jumps say completed; a quit in the last scene
    // after every module is done says quit_early), so W_STATUS_MISMATCH (B4) is expected there; nothing else is.
    expect(normalize(raw, config, now).warnings.filter((w) => w.code !== 'W_STATUS_MISMATCH')).toEqual([]);
  });
});
