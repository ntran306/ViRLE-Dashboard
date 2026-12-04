// What every export of the current page shares: page name, filters, caption, data time and the file-name builder.
import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router';
import { useData } from '../data/useData.ts';
import { exportCaption, exportFileName, exportPageName, exportStamp, type ExportExt } from '../model/index.ts';
import { useFilters, type ViewFilters } from '../state/url.ts';

export interface ExportMeta {
  page: string;
  filters: ViewFilters;
  /** When the data was last updated (live) or loaded. */
  datasetMs: number;
  source: string;
  caption: string;
  stamp: string;
  fileName: (chartId: string, ext: ExportExt) => string;
}

export function useExportMeta(): ExportMeta {
  const { pathname } = useLocation();
  const [filters] = useFilters();
  const data = useData();
  const datasetMs = data.live?.lastUpdateMs ?? (data.phase === 'ready' ? data.dataset.loadedAtMs : 0);
  const page = exportPageName(pathname);
  const fileName = useCallback(
    (chartId: string, ext: ExportExt) => exportFileName({ page, chartId, dateMs: Date.now(), dev: filters.dev, ext }),
    [page, filters.dev],
  );
  return useMemo(() => ({
    page, filters, datasetMs, source: data.source ?? 'unknown source', caption: exportCaption(filters), stamp: exportStamp(datasetMs), fileName,
  }), [page, filters, datasetMs, data.source, fileName]);
}
