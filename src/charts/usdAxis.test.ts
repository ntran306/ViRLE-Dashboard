import { describe, expect, it } from 'vitest';
import { usdAxis } from './ticks.ts';

const labels = (max: number, steps?: number) => { const a = usdAxis(max, steps); return a.ticks.map(a.tickFormat); };

describe('usdAxis', () => {
  it.each<[number, number | undefined, string[]]>([
    [0.159, undefined, ['$0', '$0.05', '$0.10', '$0.15', '$0.20']],
    [0.0017, undefined, ['$0', '$0.0005', '$0.0010', '$0.0015', '$0.0020']],
    [0.049, 2, ['$0', '$0.05']],
    [0.05, undefined, ['$0', '$0.01', '$0.02', '$0.03', '$0.04', '$0.05']],
    [0.28, 3, ['$0', '$0.10', '$0.20', '$0.30']],
    [3.2, undefined, ['$0', '$1', '$2', '$3', '$4']],
    [1200, undefined, ['$0', '$500', '$1,000', '$1,500']],
  ])('up to %s in at most %s steps', (max, steps, expected) => { expect(labels(max, steps)).toEqual(expected); });

  it('always covers the largest amount in at most 5 steps, and still draws an axis for nothing', () => {
    for (let i = 0; i < 400; i++) {
      const max = 1.7 ** (i / 10 - 20), a = usdAxis(max);
      expect(a.domain[1]).toBeGreaterThanOrEqual(max * (1 - 1e-6));
      expect(a.ticks.length).toBeLessThanOrEqual(6);
      expect(new Set(a.ticks.map(a.tickFormat)).size).toBe(a.ticks.length);
    }
    for (const max of [0, -1, NaN, Infinity]) expect(labels(max)[0]).toBe('$0');
  });
});
