import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NARROW, rowLayout, STACKED_ROW } from './rowLayout.ts';

describe('names of the rows', () => {
  it('stand beside the bars when there is room', () => {
    expect(rowLayout(NARROW, 3, { step: 30, left: 200 })).toMatchObject({ narrow: false, height: 90, marginLeft: 200 });
  });
  it('move above their bar in a narrow card, which leaves the bars at least 180 px on a phone', () => {
    const r = rowLayout(343, 3, { step: 30, left: 200 });
    expect(r).toMatchObject({ narrow: true, height: 3 * STACKED_ROW });
    expect(343 - r.marginLeft - 135).toBeGreaterThanOrEqual(180); // 135 = the widest right margin in use
  });
  it('no chart keeps a wide left margin of its own', () => {
    const src = resolve(import.meta.dirname, '..');
    for (const f of (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'))) {
      for (const [, px] of readFileSync(resolve(src, f), 'utf8').matchAll(/marginLeft: (?:Math\.\w+\()?(\d+)/g)) expect(Number(px), f).toBeLessThan(100);
    }
  });
});
