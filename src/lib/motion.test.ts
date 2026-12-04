import { describe, expect, it } from 'vitest';
import { cellsToFlash, MOTION } from './motionTiming.ts';

const m = (o: Record<string, string>) => new Map(Object.entries(o));

describe('cellsToFlash', () => {
  it('flashes only cells whose value changed', () => {
    const last = new Map<string, number>();
    expect(cellsToFlash(m({ a: '1', b: '2' }), m({ a: '1', b: '3' }), last, 0)).toEqual(['b']);
    expect(last.get('b')).toBe(0);
  });

  it('never flashes new cells (a new row)', () => {
    expect(cellsToFlash(m({ a: '1' }), m({ a: '1', c: '9' }), new Map(), 0)).toEqual([]);
  });

  it('flashes a cell at most once every 2 s', () => {
    const last = new Map<string, number>();
    expect(cellsToFlash(m({ a: '1' }), m({ a: '2' }), last, 1000)).toEqual(['a']);
    expect(cellsToFlash(m({ a: '2' }), m({ a: '3' }), last, 2999)).toEqual([]);
    expect(cellsToFlash(m({ a: '3' }), m({ a: '4' }), last, 3000)).toEqual(['a']);
  });

  it('keeps the stagger within the 450 ms budget', () => {
    expect((MOTION.rowStaggerCount - 1) * MOTION.rowStaggerMs + MOTION.rowInMs).toBeLessThanOrEqual(450);
  });
});
