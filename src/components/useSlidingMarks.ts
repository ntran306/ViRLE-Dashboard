// The two marks of a row of choices (top tabs, module / question / tutor switchers, chart toolbars):
//   active  sits on the element marked [data-active] and slides to the new one when `key` changes
//   hover   follows a mouse or pen over the [data-choice] elements, and keyboard focus; never touch
// | Mark now | Event                          | What happens                                                  |
// |----------|--------------------------------|---------------------------------------------------------------|
// | hidden   | gets a place                   | placed there without sliding, fades in                        |
// | shown    | gets another place             | slides (an interrupted slide carries on from where it is)     |
// | shown    | nothing to mark / pointer left | fades out                                                     |
// Marks move by transform and size only; durations are in the CSS of each row, off under reduced motion (motion.css).
import { useLayoutEffect, type RefObject } from 'react';

function hide(m: HTMLElement): void { delete m.dataset.on; delete m.dataset.slide; }

function put(m: HTMLElement, at: HTMLElement): void {
  const wasOn = m.dataset.on !== undefined;
  if (!wasOn) delete m.dataset.slide;
  m.style.width = `${at.offsetWidth}px`;
  m.style.height = `${at.offsetHeight}px`;
  m.style.transform = `translate(${at.offsetLeft}px, ${at.offsetTop}px)`;
  if (wasOn) return;
  void m.offsetWidth; // the place is taken before sliding is switched on
  m.dataset.on = '';
  m.dataset.slide = '';
}

export function useSlidingMarks(row: RefObject<HTMLElement | null>, active: RefObject<HTMLElement | null>, hover: RefObject<HTMLElement | null>, key: string): void {
  useLayoutEffect(() => {
    const el = row.current, m = active.current;
    if (!el || !m) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>('[data-active]');
      if (on) put(m, on); else hide(m);
    };
    place();
    // A resize or a late font moves the choices: follow at once, without sliding.
    let first = true; // observe() reports once at the start: nothing has moved yet
    const ro = new ResizeObserver(() => { if (first) { first = false; return; } hide(m); place(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [row, active, key]);

  useLayoutEffect(() => {
    const el = row.current, m = hover.current;
    if (!el || !m) return;
    const choice = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-choice]') : null);
    const over = (e: PointerEvent) => { const c = choice(e); if (c && e.pointerType !== 'touch') put(m, c); };
    const focus = (e: FocusEvent) => { const c = choice(e); if (c?.matches(':focus-visible')) put(m, c); };
    const out = () => hide(m);
    el.addEventListener('pointerover', over);
    el.addEventListener('pointerleave', out);
    el.addEventListener('focusin', focus);
    el.addEventListener('focusout', out);
    window.addEventListener('resize', out); // the choices moved away from under it
    return () => {
      window.removeEventListener('resize', out);
      el.removeEventListener('pointerover', over);
      el.removeEventListener('pointerleave', out);
      el.removeEventListener('focusin', focus);
      el.removeEventListener('focusout', out);
    };
  }, [row, hover]);
}
