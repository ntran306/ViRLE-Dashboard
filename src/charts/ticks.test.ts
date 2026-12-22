import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../test/fixtures.ts';
import { countAxis, maxOf } from './ticks.ts';

describe('countAxis', () => {
  it('small counts: every whole number, never a fraction', () => {
    expect(countAxis(1).ticks).toEqual([0, 1]);
    expect(countAxis(2).ticks).toEqual([0, 1, 2]);
    expect(countAxis(5).ticks).toEqual([0, 1, 2, 3, 4, 5]);
    expect(countAxis(6).ticks).toEqual([0, 2, 4, 6]);
  });
  it('no data: the axis still has a range', () => {
    expect(countAxis(0)).toMatchObject({ domain: [0, 1], ticks: [0, 1] });
    expect(countAxis(-Infinity)).toMatchObject({ domain: [0, 1], ticks: [0, 1] });
  });
  it('every count to 3000: 2 to 6 whole-number ticks from 0, evenly spaced, the last at or above the count', () => {
    for (let max = 0; max <= 3000; max++) {
      const { ticks, domain, tickFormat } = countAxis(max);
      expect(ticks.every(Number.isInteger), `max ${max}`).toBe(true);
      expect(ticks.length, `max ${max}`).toBeGreaterThanOrEqual(2);
      expect(ticks.length, `max ${max}`).toBeLessThanOrEqual(6);
      expect(ticks[0]).toBe(0);
      expect(new Set(ticks.slice(1).map((t, i) => t - ticks[i])).size).toBe(1);
      expect(domain).toEqual([0, ticks[ticks.length - 1]]);
      expect(domain[1]).toBeGreaterThanOrEqual(max);
      expect(ticks.map(tickFormat).join()).not.toContain('.');
    }
  });
  it('maxOf: the largest count, 0 for no rows', () => {
    expect(maxOf([{ n: 2 }, { n: 7 }], (r) => r.n)).toBe(7);
    expect(maxOf([], () => 1)).toBe(0);
  });
});

it('every chart axis labelled as a count uses countAxis', () => {
  const files = ['src/charts', 'src/components', 'src/viewer'].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith('.tsx')).map((f) => join(ROOT, d, f)));
  const axes = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /^\s+[xy]: \{.*label: '(sessions|count|warnings)/.test(l)));
  expect(axes.length).toBe(10);
  for (const l of axes) expect(l).toContain('...countAxis(');
});
