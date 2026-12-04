// Charts and tables on a page announce themselves here, so "Export all" can collect them (PNG + CSV each).
import { createContext, useContext, useEffect, useRef } from 'react';
import type { Snapshot } from './snapshot.ts';

export interface ExportEntry {
  title: string;
  /** For page order. */
  element: Element | null;
  /** The chart as an image, or null for tables and charts without data. */
  image: (() => Snapshot) | null;
  csv: () => string;
}

export type ExportRegistry = Map<string, () => ExportEntry>;

export const ExportRegistryContext = createContext<ExportRegistry | null>(null);

/** Registers `id` while mounted; `entry` is read at export time, so it always sees the latest data. */
export function useRegisterExport(id: string, entry: () => ExportEntry): void {
  const registry = useContext(ExportRegistryContext);
  const latest = useRef(entry);
  useEffect(() => { latest.current = entry; });
  useEffect(() => {
    if (!registry) return;
    const get = () => latest.current();
    registry.set(id, get);
    return () => { if (registry.get(id) === get) registry.delete(id); };
  }, [registry, id]);
}

/** Entries in page order (top to bottom). */
export function orderedEntries(registry: ExportRegistry): [string, ExportEntry][] {
  const list = [...registry].map(([id, get]) => [id, get()] as [string, ExportEntry]);
  return list.sort(([, a], [, b]) => {
    if (!a.element || !b.element) return 0;
    return a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}
