import { describe, expect, it } from 'vitest';
import { barDelay, cellDelay, cellsToFlash, DRAW, drawEnd, drawKey, MOTION, routeSection, sweepDelay, type DrawKind } from './motionTiming.ts';

describe('chart draw-in timings', () => {
  it('finishes every kind of chart within the 800 ms budget', () => {
    for (const k of ['barsX', 'barsY', 'lines', 'dumbbell', 'box', 'sweep', 'matrix'] as DrawKind[]) {
      expect(drawEnd(k), k).toBeLessThanOrEqual(DRAW.budget);
    }
  });
  it('staggers bars 20 ms apart, capped', () => {
    expect(barDelay(0)).toBe(0);
    expect(barDelay(3)).toBe(60);
    expect(barDelay(500)).toBe(DRAW.barStaggerCap);
  });
  it('staggers matrix cells by row and column, all in within 500 ms', () => {
    expect(cellDelay(1, 2)).toBe(45);
    expect(cellDelay(200, 4) + DRAW.cell).toBe(DRAW.cellCap);
  });
  it('sweeps timeline bars in within 600 ms', () => {
    expect(sweepDelay(0)).toBe(0);
    expect(sweepDelay(2) + DRAW.sweepBar).toBeLessThanOrEqual(600);
  });
  it('replays on another page, module or filter, not on picking a question', () => {
    expect(drawKey('/questions', 'qm=M1&qid=a')).toBe(drawKey('/questions', 'qm=M1&qid=b'));
    expect(drawKey('/questions', 'qm=M1')).not.toBe(drawKey('/questions', 'qm=M2'));
    expect(drawKey('/', 'dev=1&from=2026-01-01')).toBe(drawKey('/', 'from=2026-01-01&dev=1'));
    expect(drawKey('/modules/M1', '')).not.toBe(drawKey('/modules/M2', ''));
  });
});

const m = (o: Record<string, string>) => new Map(Object.entries(o));

describe('routeSection', () => {
  it('is the same for a change of module, filters or query', () => {
    expect(routeSection('/modules/M1')).toBe(routeSection('/modules/M2'));
    expect(routeSection('/')).toBe('overview');
    expect(routeSection('/questions')).toBe('questions');
  });
  it('tells the sessions list from a session page, and one session from another', () => {
    expect(routeSection('/sessions')).toBe('sessions');
    expect(routeSection('/sessions/run_a')).toBe('session:run_a');
    expect(routeSection('/sessions/run_a')).not.toBe(routeSection('/sessions/run_b'));
  });
});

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
