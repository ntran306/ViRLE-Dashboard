// When a chart draws itself (lib/chartDraw.ts):
//   first appearance   once per chart per page visit, when ≥ 25 % of it (or a quarter of the window) is in view
//   another module / other filters   replays at 0.6 × the durations (DRAW.replay)
//   live data, a resize, picking a question   no replay: the chart is redrawn at its final state
//   never              under prefers-reduced-motion, in exports (snapshot.ts finishes running draws first)
// Input is never blocked: tips and click-through work during a draw, and pointing at the chart finishes it at once.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router';
import { reducedMotion } from '../lib/motion.ts';
import { DRAW, drawKey, routeSection } from '../lib/motionTiming.ts';

/** The page visit charts draw in: a new one starts whenever the page section changes (Layout's route fade). */
let visit = { section: '', key: '' };

/**
 * Speed of a chart's first draw: full on the page as it was entered; a replay (0.6) when the chart only mounted
 * because of an in-page change (another module, other filters).
 */
function firstDrawSpeed(pathname: string, key: string): number {
  const section = routeSection(pathname);
  if (visit.section !== section) visit = { section, key };
  return visit.key === key ? 1 : DRAW.replay;
}

export interface DrawControl {
  /** The draw key of the current page: changes with the page, its module and its filters, not with live data. */
  key: string;
  /** Speed for a chart drawing for the first time on this page. */
  firstSpeed(): number;
  /** Replaces any draw with the one `build` makes at `speed`; it plays when the chart is in view. */
  arm(build: (speed: number) => Animation[], speed: number): void;
  /** Speed of a draw armed but not played yet (still below the fold), else null. */
  pendingSpeed(): number | null;
}

export function useDrawIn(host: RefObject<Element | null>): DrawControl {
  const { pathname, search } = useLocation();
  const key = useMemo(() => drawKey(pathname, search), [pathname, search]);
  const anims = useRef<Animation[]>([]);
  const pending = useRef<number | null>(null);
  const inView = useRef(false);

  const play = useCallback(() => {
    if (pending.current === null || !inView.current) return;
    pending.current = null;
    for (const a of anims.current) if (a.playState === 'paused') a.play();
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (typeof IntersectionObserver !== 'function') { inView.current = true; play(); return; }
    // ≥ 25 % of the chart, or a quarter of the window for charts taller than the window.
    const io = new IntersectionObserver(([e]) => {
      inView.current = e.isIntersecting && (e.intersectionRatio >= 0.25 || e.intersectionRect.height >= 0.25 * window.innerHeight);
      play();
    }, { threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.25] });
    io.observe(el);
    // Pointing at a chart mid-draw finishes it, so what's under the pointer is where it will stay.
    const finish = () => { pending.current = null; for (const a of anims.current) a.finish(); };
    el.addEventListener('pointerenter', finish);
    // No cancel here: a remounted chart (StrictMode) keeps its armed draw; an unmounted one takes its marks with it.
    return () => { io.disconnect(); el.removeEventListener('pointerenter', finish); };
  }, [host, play]);

  const arm = useCallback((build: (speed: number) => Animation[], speed: number) => {
    for (const a of anims.current) a.cancel();
    anims.current = [];
    pending.current = null;
    if (reducedMotion()) return;
    anims.current = build(speed);
    for (const a of anims.current) a.pause();
    pending.current = speed;
    play();
  }, [play]);

  return useMemo(() => ({
    key,
    firstSpeed: () => firstDrawSpeed(pathname, key),
    arm,
    pendingSpeed: () => pending.current,
  }), [key, pathname, arm]);
}

/**
 * For charts React renders itself (V6 matrix, V21 timeline): `plan` draws `host` on its first show (once `ready`) and
 * replays, faster, when the draw key changes. React keeps the marks' elements across live updates, so a draw in
 * progress carries on and new data never replays it.
 */
export function useKeyedDraw<E extends Element>(host: RefObject<E | null>, plan: (el: E, speed: number) => Animation[], ready = true): void {
  const d = useDrawIn(host);
  const drawn = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!ready || !el || drawn.current === d.key) return;
    const speed = drawn.current === null ? d.firstSpeed() : DRAW.replay;
    drawn.current = d.key;
    d.arm((s) => plan(el, s), speed);
  });
}
