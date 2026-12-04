// The PNG / SVG / CSV downloads of one chart, and its entry for "Export all". Used by ChartCard and the KPI strip.
import type { RefObject } from 'react';
import type { DownloadItem } from '../components/DownloadMenu.tsx';
import { csvBlob, saveBlob } from './download.ts';
import { useRegisterExport } from './registry.ts';
import { snapshotSvg, svgToPng, type Snapshot } from './snapshot.ts';
import { useExportMeta } from './useExportMeta.ts';

export interface ChartExport {
  id: string;
  title: string;
  /** Second caption line: chart-specific notes and n (the data time is added). */
  note: string;
  /** False when the chart has no data: every item is disabled. */
  hasData: boolean;
  /** Drawn top to bottom: legend, chart. */
  parts: readonly RefObject<HTMLElement | null>[];
  frame: RefObject<HTMLElement | null>;
  csv: () => string;
}

const NO_DATA = 'No data to download for the current filters';
export const SVG_PROLOG = '<?xml version="1.0" encoding="UTF-8"?>\n';

export function useChartExport(c: ChartExport): DownloadItem[] {
  const meta = useExportMeta();
  const snapshot = (): Snapshot => snapshotSvg({
    title: c.title,
    lines: [meta.caption, [c.note, meta.stamp].filter(Boolean).join(' · ')],
    parts: c.parts.map((p) => p.current),
  });
  useRegisterExport(c.id, () => ({ title: c.title, element: c.frame.current, image: c.hasData ? snapshot : null, csv: c.csv }));
  const disabled = c.hasData ? undefined : NO_DATA;
  return [
    { key: 'png', label: 'PNG image', hint: '2×, for slides', disabled, run: async () => saveBlob(meta.fileName(c.id, 'png'), await svgToPng(snapshot())) },
    { key: 'svg', label: 'SVG image', hint: 'scalable', disabled, run: () => saveBlob(meta.fileName(c.id, 'svg'), new Blob([SVG_PROLOG, snapshot().svg], { type: 'image/svg+xml;charset=utf-8' })) },
    { key: 'csv', label: 'CSV data', hint: 'the table rows', disabled, run: () => saveBlob(meta.fileName(c.id, 'csv'), csvBlob(c.csv())) },
  ];
}
