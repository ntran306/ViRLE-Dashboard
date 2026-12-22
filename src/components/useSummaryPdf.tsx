// The Export menu's "Summary PDF": mounts the one-page sheet (SummaryPrint.tsx), prints it, and takes it away again.
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DialogAction } from './ExportActions.tsx';
import { SummaryPrint } from './SummaryPrint.tsx';

export function useSummaryPdf(): DialogAction {
  const [printedAt, setPrintedAt] = useState<number | null>(null);
  useEffect(() => {
    if (printedAt === null) return;
    const done = () => setPrintedAt(null);
    window.addEventListener('afterprint', done);
    // Two frames: the sheet is in the DOM and laid out before the print dialog snapshots it.
    let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => window.print()); });
    return () => { cancelAnimationFrame(id); window.removeEventListener('afterprint', done); };
  }, [printedAt]);
  return {
    item: {
      key: 'pdf', label: 'Summary PDF', hint: 'print', icon: Printer, opens: true, run: () => setPrintedAt(Date.now()),
      title: 'Print a one-page summary (choose “Save as PDF” in the print dialog)',
    },
    dialog: printedAt !== null ? <SummaryPrint printedAt={printedAt} /> : null,
  };
}
