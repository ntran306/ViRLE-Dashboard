// What every export of the current page shares: page name, filters, caption, data time and the file-name builder.
import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router';
import { useData } from '../data/useData.ts';
import { useLabelFilterCaption } from '../labels/useLabelFilterCaption.ts';
import { exportCaption, exportFileName, exportPageName, exportStamp, type ExportExt } from '../model/index.ts';
import { useFilters, type ViewFilters } from '../state/url.ts';
import { APP_VERSION } from '../version.ts';

export interface ExportMeta {
  page: string;
  filters: ViewFilters;
  /** When the data was last updated (live) or loaded. */
  datasetMs: number;
  source: string;
  /** The filters, custom-label filter included (PLAN §14: PNG captions list active label filters). */
  caption: string;
  /** "Labels: any of Pilot" when a label filter is applied, else "". */
  labelCaption: string;
  /** "Data as of <time> · Dashboard <version>": the last caption line of every PNG / SVG (C5). */
  stamp: string;
  fileName: (chartId: string, ext: ExportExt) => string;
}

export function useExportMeta(): ExportMeta {
  const { pathname } = useLocation();
  const [filters] = useFilters();
  const data = useData();
  const datasetMs = data.live?.lastUpdateMs ?? (data.phase === 'ready' ? data.dataset.loadedAtMs : 0);
  const page = exportPageName(pathname);
  const labelCaption = useLabelFilterCaption();
  const fileName = useCallback(
    (chartId: string, ext: ExportExt) => exportFileName({ page, chartId, dateMs: Date.now(), dev: filters.dev, ext }),
    [page, filters.dev],
  );
  return useMemo(() => ({
    page, filters, datasetMs, source: data.source ?? 'unknown source', caption: [exportCaption(filters), labelCaption].filter(Boolean).join(' · '),
    labelCaption, stamp: `${exportStamp(datasetMs)} · Dashboard ${APP_VERSION}`, fileName,
  }), [page, filters, datasetMs, data.source, fileName, labelCaption]);
}
