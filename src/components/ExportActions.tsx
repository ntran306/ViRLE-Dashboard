// The Overview's Export menu: Export all, Analysis export, Freeze dataset, Publish summary for viewers, Summary PDF.
// Each action lives in its own file as a hook giving its menu item. Those that open something give that too: it is
// rendered next to the menu, because a dialog inside a closed <details> can't be shown. Freeze and Publish are
// missing while signed out or while the database refuses to read their node.
import { Fragment, useState, type ReactNode } from 'react';
import { ExportRegistryContext, type ExportRegistry } from '../export/registry.ts';
import { useAnalysisExport, useFreezeDataset } from './AnalysisExport.tsx';
import { DownloadMenu, type DownloadItem } from './DownloadMenu.tsx';
import { usePublishSummary } from './PublishSummary.tsx';
import { useExportAll } from './useExportAll.ts';
import { useSummaryPdf } from './useSummaryPdf.tsx';

export interface DialogAction { item: DownloadItem; dialog: ReactNode }

/** Collects the charts and tables below it for Export all. */
export function ExportScope({ children }: { children: ReactNode }) {
  const [registry] = useState<ExportRegistry>(() => new Map());
  return <ExportRegistryContext.Provider value={registry}>{children}</ExportRegistryContext.Provider>;
}

/** Must sit inside ExportScope. */
export function ExportActions({ pageTitle }: { pageTitle: string }) {
  const all = useExportAll(pageTitle);
  const analysis = useAnalysisExport();
  const freeze = useFreezeDataset();
  const publish = usePublishSummary();
  const pdf = useSummaryPdf();
  const opening = [freeze, publish, pdf].filter((x) => x !== null);
  return (
    <>
      <DownloadMenu text="Export" what="Export, freeze or publish what the dashboard shows" items={[all, analysis, ...opening.map((x) => x.item)]} />
      {opening.map((x) => <Fragment key={x.item.key}>{x.dialog}</Fragment>)}
    </>
  );
}
