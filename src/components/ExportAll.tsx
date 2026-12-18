// "Export all" on the Overview: one .zip with every chart on the page as PNG + CSV, the tables as CSV, and a
// README.txt (filters, data time, counts, file list). Charts and tables join through ExportScope while mounted.
// fflate is loaded only when the button is used, so it costs the first paint nothing.
import { FileArchive } from 'lucide-react';
import { useContext, useState, type ReactNode } from 'react';
import { BOM, saveBlob } from '../export/download.ts';
import { ExportRegistryContext, orderedEntries, type ExportRegistry } from '../export/registry.ts';
import { svgToPng } from '../export/snapshot.ts';
import { useExportMeta } from '../export/useExportMeta.ts';
import { useLabels } from '../labels/LabelsContext.ts';
import { csvRows, exportReadme, toCsv, withVersion, CSV_COLUMNS } from '../model/index.ts';
import { useAnalysis } from '../state/AnalysisContext.ts';
import { APP_VERSION, RULES_VERSION } from '../version.ts';
import dl from './Download.module.css';
import { SavedIcon } from './DownloadMenu.tsx';
import { Icon } from './Icon.tsx';
import { useSavedFlag } from './useTableMotion.ts';

export function ExportScope({ children }: { children: ReactNode }) {
  const [registry] = useState<ExportRegistry>(() => new Map());
  return <ExportRegistryContext.Provider value={registry}>{children}</ExportRegistryContext.Provider>;
}

/** Must sit inside ExportScope. */
export function ExportAllButton({ pageTitle }: { pageTitle: string }) {
  const registry = useContext(ExportRegistryContext);
  const meta = useExportMeta();
  const a = useAnalysis();
  const lab = useLabels();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, markSaved] = useSavedFlag();

  const run = async () => {
    if (!registry) return;
    setError(null);
    setBusy('Preparing…');
    try {
      const { zipSync, strToU8 } = await import('fflate');
      const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
      const listed: { name: string; title: string }[] = [];
      const entries = orderedEntries(registry);
      let i = 0;
      for (const [id, e] of entries) {
        setBusy(`Preparing ${++i} of ${entries.length}…`);
        if (e.image) {
          const png = meta.fileName(id, 'png');
          // PNG is already compressed: store it as is.
          files[png] = [new Uint8Array(await (await svgToPng(e.image())).arrayBuffer()), { level: 0 }];
          listed.push({ name: png, title: `${e.title} (image)` });
        }
        const csv = meta.fileName(id, 'csv');
        files[csv] = strToU8(BOM + e.csv());
        listed.push({ name: csv, title: `${e.title} (data)` });
      }
      // Custom labels (PLAN §14) of the sessions in view; left out quietly when labels can't be read.
      if (lab.visible) {
        const name = meta.fileName('session-labels', 'csv');
        const rows = csvRows(a.sessions, a.study, { labels: lab.data })['session_labels.csv'];
        files[name] = strToU8(BOM + toCsv(...withVersion(CSV_COLUMNS['session_labels.csv'], rows, APP_VERSION)));
        listed.push({ name, title: 'Session labels (one row per custom label set on a session in view)' });
      }
      const now = Date.now();
      files['README.txt'] = strToU8(exportReadme({
        page: pageTitle, filters: meta.filters, datasetMs: meta.datasetMs, exportedMs: now, source: meta.source,
        counts: { shown: a.sessions.length, study: a.studyCount, dev: a.devCount }, files: listed,
        dashboardVersion: APP_VERSION, rulesVersion: RULES_VERSION, ...(meta.labelCaption ? { labelFilter: meta.labelCaption } : {}),
      }));
      saveBlob(meta.fileName('all', 'zip'), new Blob([zipSync(files, { level: 6 }).slice()], { type: 'application/zip' }));
      markSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <span className={dl.menu} data-export-skip>
      <button type="button" className={dl.exportAll} onClick={() => void run()} disabled={busy !== null}
        title="Every chart on this page as PNG + CSV, the tables as CSV, and a README, in one .zip">
        {saved ? <SavedIcon /> : <Icon icon={FileArchive} />}{busy ?? (saved ? 'Saved' : 'Export all')}
      </button>
      {error ? <span className={dl.error} role="alert">{error}</span> : null}
    </span>
  );
}
