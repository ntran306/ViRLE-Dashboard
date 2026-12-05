// Tooltip for the plain SVG/HTML charts (V6, V21, V22). Plot charts use Plot's own tip mark.
// Text is rendered as a React text node (never innerHTML): labels come from the data. The tip is fixed to the viewport,
// so it closes on any scroll and on a change of page or module, not only on pointerleave: it never stays behind.
import { useCallback, useEffect, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router';

interface Tip { x: number; y: number; text: string }

export interface TipHandlers {
  onPointerMove: (e: PointerEvent<Element>) => void;
  onPointerLeave: () => void;
  onFocus: (e: FocusEvent<Element>) => void;
  onBlur: () => void;
}

export function useHoverTip(): { bind: (text: string) => TipHandlers; node: ReactNode } {
  const [tip, setTip] = useState<Tip | null>(null);
  // Another page, module or filter: the tip closes (state adjusted during render, not in an effect).
  const { pathname, search } = useLocation();
  const here = `${pathname}${search}`;
  const [at, setAt] = useState(here);
  if (at !== here) { setAt(here); setTip(null); }
  const open = tip !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setTip(null);
    window.addEventListener('scroll', close, { capture: true, passive: true });
    window.addEventListener('blur', close);
    return () => { window.removeEventListener('scroll', close, { capture: true }); window.removeEventListener('blur', close); };
  }, [open]);
  const bind = useCallback((text: string): TipHandlers => ({
    onPointerMove: (e) => setTip({ x: e.clientX, y: e.clientY, text }),
    onPointerLeave: () => setTip(null),
    onFocus: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      setTip({ x: r.left + r.width / 2, y: r.bottom, text });
    },
    onBlur: () => setTip(null),
  }), []);
  const node = tip ? (
    <div
      role="tooltip"
      className="hover-tip"
      style={{ left: Math.min(tip.x + 12, window.innerWidth - 300), top: tip.y + 14 }}
    >
      {tip.text}
    </div>
  ) : null;
  return { bind, node };
}
