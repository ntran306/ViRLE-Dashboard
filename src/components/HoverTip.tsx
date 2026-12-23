// Hover and focus handlers for the charts not drawn by Plot (V6, V21, V22, V27, the session path): they open the same
// card as the Plot charts (lib/hoverCard.ts). A small mark carries the card above its middle; a wide row keeps the card
// above the row and follows the pointer along it; a tall shape (a band of the path view) follows the pointer.
import { useCallback, useEffect, useRef, type FocusEvent, type PointerEvent } from 'react';
import { useLocation } from 'react-router';
import { hideCard, showCard } from '../lib/hoverCard.ts';
import type { Box } from '../lib/tipText.ts';

export interface TipHandlers {
  onPointerMove: (e: PointerEvent<Element>) => void;
  onPointerLeave: () => void;
  onFocus: (e: FocusEvent<Element>) => void;
  onBlur: () => void;
}

const SMALL_W = 140, SMALL_H = 80;

function anchorAt(el: Element, x: number, y: number): Box {
  const r = el.getBoundingClientRect();
  const tall = r.height > SMALL_H;
  return {
    left: r.width <= SMALL_W ? r.left : x, right: r.width <= SMALL_W ? r.right : x,
    top: tall ? y - 6 : r.top, bottom: tall ? y + 6 : r.bottom,
  };
}

export function useHoverTip(): { bind: (text: string) => TipHandlers } {
  const owner = useRef({});
  // Another page, module or filter, or the chart going away: its card closes.
  const { pathname, search } = useLocation();
  useEffect(() => { const by = owner.current; return () => hideCard(by); }, [pathname, search]);
  const bind = useCallback((text: string): TipHandlers => {
    const close = () => hideCard(owner.current);
    return {
      onPointerMove: (e) => showCard(owner.current, anchorAt(e.currentTarget, e.clientX, e.clientY), text),
      onPointerLeave: close,
      onFocus: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        showCard(owner.current, anchorAt(e.currentTarget, r.left + r.width / 2, r.top + r.height / 2), text);
      },
      onBlur: close,
    };
  }, []);
  return { bind };
}
