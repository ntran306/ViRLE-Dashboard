// A list container whose [data-row] children fade in like table rows (first render, filter changes) and whose
// [data-bar] fills grow on first show. For row lists that aren't a DataTable (the expandable question lists).
import { useRef, type ReactNode } from 'react';
import { useFilterKey, useRowsIn } from './useTableMotion.ts';

export function RowsIn({ className, children }: { className?: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useRowsIn(root, '[data-row]', useFilterKey(), { bars: true });
  return <div ref={root} className={className}>{children}</div>;
}
