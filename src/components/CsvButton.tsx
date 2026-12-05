// CSV download of a plain table (the rows as shown): the table's own toolbar, one download icon at its right, the
// same icon button as a chart's Download menu (the page-wide files are the separate "Raw data" button in the page
// header). Also joins the page's "Export all" while mounted.
import { useRef } from 'react';
import { csvBlob, saveBlob } from '../export/download.ts';
import { useRegisterExport } from '../export/registry.ts';
import { useExportMeta } from '../export/useExportMeta.ts';
import dl from './Download.module.css';
import { DownloadIcon, SavedIcon } from './DownloadMenu.tsx';
import { useSavedFlag } from './useTableMotion.ts';

export function CsvButton({ id, title, csv, rows }: { id: string; title: string; csv: () => string; rows: number }) {
  const meta = useExportMeta();
  const self = useRef<HTMLDivElement>(null);
  const [saved, markSaved] = useSavedFlag();
  useRegisterExport(id, () => ({ title, element: self.current, image: null, csv }));
  return (
    <div ref={self} className={dl.tableTools}>
      <button
        type="button" className={dl.icon} disabled={rows === 0}
        title={rows === 0 ? 'No rows to download for the current filters' : saved ? 'Saved' : `Download these ${rows.toLocaleString()} rows as CSV`}
        aria-label={`Download ${title} as CSV`}
        onClick={() => { saveBlob(meta.fileName(id, 'csv'), csvBlob(csv())); markSaved(); }} data-saved={saved || undefined}
      >
        {saved ? <SavedIcon /> : <DownloadIcon />}
        <span className={dl.live} aria-live="polite">{saved ? 'Saved' : ''}</span>
      </button>
    </div>
  );
}
