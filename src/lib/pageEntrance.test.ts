import { describe, expect, it } from 'vitest';
import { DRAW } from './motionTiming.ts';
import { firstEntrance, nextEntrance } from './pageEntrance.ts';

describe('page entrance', () => {
  const start = firstEntrance('overview', '/?');
  it('plays in full on the first load and on every page opened for the first time', () => {
    expect(start).toMatchObject({ speed: 1, fade: 'none' });
    expect(nextEntrance(start, 'live', '/live?', true)).toMatchObject({ speed: 1, fade: 'enter' });
  });
  it('shows a page at once when coming back to it, also over pages without charts', () => {
    const back = nextEntrance(nextEntrance(start, 'live', '/live?', true), 'overview', '/?', true);
    expect(back).toMatchObject({ speed: 0, fade: 'return' });
  });
  it('plays again when the filters changed in the meantime', () => {
    const live = nextEntrance(start, 'live', '/live?', true);
    expect(nextEntrance(live, 'overview', '/?env=device', true).speed).toBe(1);
  });
  it('replays faster for another module or filter on the same page, seen or not, and keeps the page fade', () => {
    const m1 = nextEntrance(start, 'modules', '/modules/M1?', true);
    const m2 = nextEntrance(m1, 'modules', '/modules/M2?', true);
    expect(m2).toMatchObject({ speed: DRAW.replay, fade: 'enter' });
    expect(nextEntrance(m2, 'modules', '/modules/M1?', true).speed).toBe(DRAW.replay);
  });
  it('never fades on Back, and changes nothing when the view is the same', () => {
    const live = nextEntrance(start, 'live', '/live?', true);
    expect(nextEntrance(live, 'overview', '/?', false).fade).toBe('none');
    expect(nextEntrance(live, 'live', '/live?', true)).toBe(live);
  });
});
