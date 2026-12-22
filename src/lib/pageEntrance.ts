// How a page comes in: rows and charts play their entrance the first time a view (page + module + filters) is opened;
// coming back to it later shows it at once with a short fade. Pure: Layout keeps the state, the hooks read the speed.
//
// | From the last render          | speed                      | fade                                      |
// |-------------------------------|----------------------------|-------------------------------------------|
// | first load                    | 1                          | none                                      |
// | another section, view is new  | 1                          | 'enter' after an in-app click, else none  |
// | another section, seen before  | 0 (no entrance)            | 'return' after an in-app click, else none |
// | same section, another view    | DRAW.replay                | unchanged (the page itself stays)         |
// | same view                     | unchanged                  | unchanged                                 |
import { DRAW } from './motionTiming.ts';

export interface PageEntrance {
  section: string;
  view: string;
  /** Speed of an entrance starting now: 1 = full, DRAW.replay = after an in-page change, 0 = none. */
  speed: number;
  fade: 'none' | 'enter' | 'return';
  seen: readonly string[];
}

export const firstEntrance = (section: string, view: string): PageEntrance => ({ section, view, speed: 1, fade: 'none', seen: [view] });

export function nextEntrance(prev: PageEntrance, section: string, view: string, clicked: boolean): PageEntrance {
  if (prev.section === section && prev.view === view) return prev;
  const again = prev.seen.includes(view);
  const seen = again ? prev.seen : [...prev.seen, view];
  if (prev.section === section) return { ...prev, view, speed: DRAW.replay, seen };
  return { section, view, speed: again ? 0 : 1, fade: !clicked ? 'none' : again ? 'return' : 'enter', seen };
}
