// Tooltip for the plain SVG/HTML charts (V6, V21, V22). Plot charts use Plot's own tip mark.
// Text is rendered as a React text node (never innerHTML): labels come from the data.
import { useCallback, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react';

interface Tip { x: number; y: number; text: string }

export interface TipHandlers {
  onPointerMove: (e: PointerEvent<Element>) => void;
  onPointerLeave: () => void;
  onFocus: (e: FocusEvent<Element>) => void;
  onBlur: () => void;
}

export function useHoverTip(): { bind: (text: string) => TipHandlers; node: ReactNode } {
  const [tip, setTip] = useState<Tip | null>(null);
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
